// What the car sounds like. There are no recordings: every sound is worked out
// from what the physics is doing, and made from plain tones and noise.
import type { CarState } from "./car-state.ts";
import { type Controls, isBoosting } from "./controls.ts";
import { make } from "./make.ts";
import type { Store } from "./saved-list.ts";
import type { CarSpec } from "./spec.ts";

/** What drives a car, as far as it can be heard. */
export type Voice = "ev" | "cv" | "kart-ev" | "kart-cv" | "road";

export function voiceOf({ class: kind, powertrain }: CarSpec): Voice {
  if (kind === "kart") return `kart-${powertrain.type}`;
  return kind === "road" && powertrain.type === "cv" ? "road" : powertrain.type;
}

/** How loud each sound is, 0 to 1, and how high the motor turns. */
export interface Levels {
  /** Motor or engine speed, turns a second. */
  turns: number;
  /** How hard it is working. */
  load: number;
  /** How far a two-stroke is into the narrow range where its pipe helps it. */
  band: number;
  squeal: number;
  /** Tyres rolling on tarmac, and wind past the helmet. */
  roll: number;
  wind: number;
  grass: number;
  /** 1 while nitro flows into the engine. */
  nitro: number;
}

const clamp = (value: number, low = 0, high = 1) =>
  Math.min(Math.max(value, low), high);

/** Engine speed when it is left alone, and as the clutch bites, rad/s. */
const IDLE = 150;
const BITE = 420;
/** Two-strokes won't tick over slowly, and are held near full song to start. */
const KART_IDLE = 300;
/** Big engines tick over at about 900 rpm, and pull well from 3,000. */
const ROAD_IDLE = 95;
const ROAD_BITE = 310;

export function levelsOf(
  car: CarState,
  { throttle, nitro = false }: Pick<Controls, "throttle"> & Partial<Controls>,
  spec: CarSpec,
  peakSlip: number,
  wheelsOnGrass = 0,
): Levels {
  const { type, gear_ratios, reverse_ratio, final_drive, gear_ratio } =
    spec.powertrain;
  const { torque_curve } = spec.powertrain;
  const [, , rearLeft, rearRight] = car.wheels;
  const axle = Math.abs((rearLeft?.speed ?? 0) + (rearRight?.speed ?? 0)) / 2;
  const isEngine = type === "cv";
  const inGear = car.gear < 0 ? reverse_ratio : gear_ratios?.[car.gear - 1];
  const ratio = isEngine
    ? (inGear ?? 1) * (final_drive ?? 1)
    : (gear_ratio ?? 1);
  const voice = voiceOf(spec);
  const isTwoStroke = voice === "kart-cv";
  const isRoad = voice === "road";
  const [idle, bite] = isTwoStroke
    ? [KART_IDLE, 0.62 * (torque_curve?.[0]?.[0] ?? KART_IDLE)]
    : isRoad
      ? [ROAD_IDLE, ROAD_BITE]
      : [IDLE, BITE];
  // An engine can't turn slower than idle, so the clutch slips to begin with.
  const least = isEngine ? idle + throttle * (bite - idle) : 0;
  // The clutch of a kart grabs more and more, so its engine climbs all the way
  // and doesn't sit on one note until the wheels have caught up. A road car has
  // such a long first gear that it would sit there for a second.
  const speed =
    isTwoStroke || isRoad
      ? Math.cbrt((axle * ratio) ** 3 + least ** 3)
      : Math.max(axle * ratio, least);
  const turns = speed / (2 * Math.PI);
  // The pipe is as long as it takes for its echo to arrive just in time at the
  // speed where the engine gives the most power. Well below that it does nothing.
  const [best = 1] = (torque_curve ?? []).reduce(
    (most, point) =>
      (point[0] ?? 0) * (point[1] ?? 0) > (most[0] ?? 0) * (most[1] ?? 0)
        ? point
        : most,
    [1, 0],
  );
  const band = isTwoStroke
    ? clamp(((2 * Math.PI * turns) / best - 0.7) / 0.18)
    : 0;

  const onTarmac = 1 - wheelsOnGrass / 4;
  // What a tyre carries when it is well pressed down, N. A road car is so heavy
  // that all of its tyres would count as that all the time.
  const firm =
    spec.class === "road" ? (1.5 * 9.81 * spec.chassis.mass) / 4 : 1100;
  const squeal = car.wheels.reduce((sum, wheel) => {
    const slip = Math.hypot(wheel.slipRatio, Math.tan(wheel.slipAngle));
    // Tyres start to sing just before they grip best, and howl past it.
    const sliding = clamp((slip / peakSlip - 0.75) / 0.9);
    // Rubber only makes a noise if it is pressed down and moves over the road.
    const pressed = clamp(wheel.load / firm, 0, 1.4);
    const speed = Math.max(
      car.speed,
      Math.abs(wheel.speed) * spec.tyres.radius,
    );
    return sum + sliding * pressed * clamp((slip * speed) / 1.2);
  }, 0);

  return {
    turns,
    load: throttle,
    band,
    squeal: clamp((squeal / 2.4) * onTarmac),
    roll: clamp(car.speed / 35) * onTarmac,
    // The noise of wind grows with the square of the speed.
    wind: clamp((car.speed / 42) ** 2),
    grass: clamp(car.speed / 12) * (wheelsOnGrass / 4),
    nitro: isBoosting(spec, { throttle, nitro }, car) ? 1 : 0,
  };
}

/**
 * How hard the car hit something in this step, 0 to 1. Tyres can change its speed
 * by under 0.1 m/s in a step, so anything much more than that is a barrier.
 */
export function knockOf(before: CarState, now: CarState): number {
  const velocity = ({ heading, forward, left }: CarState) => [
    Math.cos(heading) * forward - Math.sin(heading) * left,
    Math.sin(heading) * forward + Math.cos(heading) * left,
  ];
  const [[ax = 0, ay = 0], [bx = 0, by = 0]] = [
    velocity(before),
    velocity(now),
  ];
  const change = Math.hypot(bx - ax, by - ay);
  return change < 0.25 ? 0 : clamp(0.12 + change / 9);
}

/** Time for a sound to follow the car, s. Any quicker and it crackles. */
const FOLLOW = 0.03;
/** Without a new frame for this long, everything goes quiet, s. */
const PATIENCE = 0.35;

/** Tones that turn with the motor, as so many waves for each turn. */
const VOICES = {
  // Gear teeth and magnets: a whine well above the speed of the motor.
  ev: [
    { waves: 4, shape: "triangle", level: 0.3 },
    { waves: 9, shape: "sawtooth", level: 0.1 },
    { waves: 18.1, shape: "sine", level: 0.13 },
  ],
  // Four cylinders fire twice a turn. The slower tones are what makes it rough,
  // because no two cylinders are quite the same.
  cv: [
    { waves: 0.5, shape: "sawtooth", level: 0.2 },
    { waves: 1, shape: "sawtooth", level: 0.24 },
    { waves: 2, shape: "sawtooth", level: 0.42 },
    { waves: 4.02, shape: "square", level: 0.1 },
  ],
} as const;

/** What makes the engine of one road car sound unlike another. */
interface Exhaust {
  /**
   * How loud each cylinder is in the exhaust, in the order they fire, which they
   * all do once in two turns. Silence where it isn't their turn.
   */
  bangs: number[];
  /** How loud the whole engine is, to be level with the others. */
  loud: number;
  /** Where its pipes ring, Hz, idling and flat out. */
  ring: [idling: number, flat: number];
  ringing: number;
  /** How much gets through above its deep notes. */
  bright: number;
  /** How much it shakes when it is left alone. */
  shake: number;
  turbo: boolean;
}

/** One bang after another, evenly, and a turbo to blow through. */
const FOUR: Exhaust = {
  bangs: [1, 0.86, 1.05, 0.93],
  loud: 1.15,
  ring: [420, 1000],
  ringing: 1.1,
  bright: 13,
  shake: 0.25,
  turbo: true,
};
/**
 * Every quarter turn one of the eight fires, but never in turns between left and
 * right. From behind, the nearer pipe goes bang, and then waits for one, two or
 * three quarters. That is the burble.
 */
const EIGHT: Exhaust = {
  bangs: [1, 0.35, 0.4, 0.95, 0.35, 1.05, 0.9, 0.4],
  loud: 1,
  ring: [180, 480],
  ringing: 0.9,
  bright: 8,
  shake: 0.5,
  turbo: false,
};
/** Ten small bangs as even as they come, so close together that they sing. */
const TEN: Exhaust = {
  bangs: [1, 0.9, 1, 0.9, 1, 0.9, 1, 0.9, 1, 0.9],
  loud: 0.78,
  ring: [600, 1900],
  ringing: 1.6,
  bright: 15,
  shake: 0.12,
  turbo: false,
};
const exhaustOf = (cylinders: number) =>
  cylinders >= 10 ? TEN : cylinders >= 8 ? EIGHT : FOUR;

/** Time for a turbo to get up to speed and to run down, s. */
const TURBO_LAG = 0.35;

const mix = (from: number, to: number, share: number) =>
  from + (to - from) * share;

/** Time for a kart's cooling fans to follow what the motor does, s. */
const SPOOL = 0.55;

interface Tuned {
  cylinders: number;
  motors: number;
}
/** What is known about a motor or an engine. The rest is taken as usual. */
export type Tuning = { [Part in keyof Tuned]?: Tuned[Part] | undefined };

/** Moves a setting towards a value, over about this long. */
type Follow = (param: AudioParam, value: number, seconds?: number) => void;

/** One kind of motor or engine. */
interface MotorSound {
  out: GainNode;
  loudness(levels: Levels): number;
  /** Called every frame while it is the one that is heard. `at` is the time, s. */
  set(levels: Levels, tuning: Tuned, follow: Follow, at: number): void;
  /** Called while it isn't, if turning `out` down is not enough. */
  hush?(follow: Follow): void;
}

/** The sounds themselves, on a page or on tape for the tests. */
export class Sound {
  readonly #context: BaseAudioContext;
  readonly #master: GainNode;
  readonly #noise: AudioBuffer;
  readonly #motors: Record<Voice, MotorSound>;
  readonly #hiss: Record<
    "squeal" | "roll" | "wind" | "grass" | "nitro",
    GainNode
  >;
  readonly #squealTones: BiquadFilterNode[];
  #volume = 1;
  #cylinders = 4;
  #count = 1;
  #lastKnock = Number.NEGATIVE_INFINITY;

  constructor(context: BaseAudioContext) {
    this.#context = context;
    this.#master = context.createGain();
    this.#master.gain.value = 0;
    // Keeps many sounds at once from clipping.
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    // The limiter turns quiet parts up and lets sharp knocks through, so what
    // comes out is turned down and its last peaks are rounded off.
    const level = context.createGain();
    level.gain.value = 0.6;
    const round = context.createWaveShaper();
    round.curve = Float32Array.from(
      { length: 1025 },
      (_, i) => Math.tanh((i / 512 - 1) * 1.6) * 0.95,
    );
    this.#master
      .connect(limiter)
      .connect(level)
      .connect(round)
      .connect(context.destination);

    this.#noise = context.createBuffer(
      1,
      context.sampleRate * 2,
      context.sampleRate,
    );
    const samples = this.#noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    this.#motors = {
      ev: this.#carMotor("ev"),
      cv: this.#carMotor("cv"),
      "kart-ev": this.#kartMotor(),
      "kart-cv": this.#twoStroke(),
      road: this.#roadEngine(),
    };
    this.#squealTones = [880, 1310].map((hz) =>
      this.#filter("bandpass", hz, 9),
    );
    this.#hiss = {
      squeal: this.#hissing(...this.#squealTones),
      roll: this.#hissing(this.#filter("lowpass", 240)),
      wind: this.#hissing(this.#filter("bandpass", 520, 0.5)),
      grass: this.#hissing(
        this.#filter("lowpass", 130),
        this.#filter("bandpass", 1900, 0.7),
      ),
      // Gas from a bottle, through a small nozzle.
      nitro: this.#hissing(
        this.#filter("bandpass", 3400, 1.2),
        this.#filter("bandpass", 6800, 0.9),
      ),
    };
  }

  /**
   * How many cylinders or motors there are. A single thumps and a four sings,
   * because it fires four times as often.
   */
  tune({ cylinders = 4, motors = 1 }: Tuning) {
    [this.#cylinders, this.#count] = [cylinders, motors];
  }

  set volume(volume: number) {
    this.#volume = volume;
  }

  /** Call every frame. Goes quiet by itself if that stops. */
  play(levels: Levels, voice: Voice, at = this.#context.currentTime) {
    const { gain } = this.#master;
    gain.cancelScheduledValues(at);
    gain.setTargetAtTime(this.#volume, at, 0.05);
    gain.setTargetAtTime(0, at + PATIENCE, 0.08);

    const follow: Follow = (param, value, seconds = FOLLOW) =>
      param.setTargetAtTime(value, at, seconds);
    const tuning = { cylinders: this.#cylinders, motors: this.#count };
    for (const [name, motor] of Object.entries(this.#motors)) {
      const isOn = name === voice;
      follow(motor.out.gain, isOn ? motor.loudness(levels) : 0);
      if (isOn) motor.set(levels, tuning, follow, at);
      else motor.hush?.(follow);
    }
    follow(this.#hiss.squeal.gain, 3 * levels.squeal ** 1.3);
    this.#squealTones.forEach((filter, index) => {
      follow(
        filter.frequency,
        ([880, 1310][index] as number) * (0.88 + 0.22 * levels.squeal),
      );
    });
    follow(this.#hiss.roll.gain, 0.5 * levels.roll);
    follow(this.#hiss.wind.gain, 0.42 * levels.wind);
    follow(this.#hiss.grass.gain, 0.7 * levels.grass);
    follow(this.#hiss.nitro.gain, 0.17 * levels.nitro);
  }

  /** A thump against a barrier, 0 to 1. */
  knock(strength: number, at = this.#context.currentTime) {
    // Scraping along a wall is many small hits, and one sound is enough.
    if (at - this.#lastKnock < 0.12) return;
    this.#lastKnock = at;
    const boom = this.#context.createOscillator();
    boom.frequency.setValueAtTime(95, at);
    boom.frequency.exponentialRampToValueAtTime(38, at + 0.25);
    this.#strike(boom, 1.1 * strength, 0.28, at);
    this.#strike(this.#hissingFrom("lowpass", 900), 0.9 * strength, 0.16, at);
  }

  /** The hollow tock of a plastic cone. */
  cone(at = this.#context.currentTime) {
    const tock = this.#context.createOscillator();
    tock.type = "triangle";
    tock.frequency.setValueAtTime(330, at);
    tock.frequency.exponentialRampToValueAtTime(170, at + 0.07);
    this.#strike(tock, 0.5, 0.09, at);
    this.#strike(this.#hissingFrom("bandpass", 1500), 0.4, 0.05, at);
  }

  /** Plays something once, loud at first and then dying away. */
  #strike(
    source: OscillatorNode | { source: AudioBufferSourceNode; end: AudioNode },
    loud: number,
    seconds: number,
    at: number,
  ) {
    const [start, end] =
      "end" in source ? [source.source, source.end] : [source, source];
    const gain = this.#context.createGain();
    gain.gain.setValueAtTime(loud, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + seconds);
    end.connect(gain).connect(this.#master);
    start.start(at);
    start.stop(at + seconds);
  }

  /** The motor or the four-stroke engine of a formula car. */
  #carMotor(type: keyof typeof VOICES): MotorSound {
    const filter = this.#filter("lowpass", 800, 0.8);
    const out = this.#silent();
    // Bends the waves a little, which blends the tones into one motor.
    const shaper = this.#bender(type === "cv" ? 2.4 : 1.3);
    const tones = VOICES[type].map(({ waves, shape, level }) => {
      const tone = this.#tone(shape, level, shaper);
      return { tone: tone.source, waves };
    });
    shaper.connect(filter).connect(out).connect(this.#master);
    return {
      out,
      loudness: ({ turns, load }) => {
        // A motor that does nothing is silent. An engine is never quite.
        const least = type === "cv" ? 0.2 : 0.1 * clamp(turns / 20);
        return least + (0.9 - least) * load * clamp(turns / 8 + 0.3);
      },
      set({ turns, load }, { cylinders }, follow) {
        const beat = type === "cv" ? cylinders / 4 : 1;
        for (const { tone, waves } of tones) {
          follow(tone.frequency, Math.max(turns * waves * beat, 1));
        }
        // Working hard lets more of the bright part through.
        const bright = type === "cv" ? 350 + turns * 7 : 900 + turns * 16;
        follow(filter.frequency, bright * (0.6 + 1.2 * load));
      },
    };
  }

  /**
   * A two-stroke fires on every turn, not every other one, so it sounds twice as
   * busy. The rest is its exhaust: a fat pipe that rings at notes of its own,
   * whatever the engine does, and bursts into a rasp once the engine turns fast
   * enough for it to work. Off the throttle there is too little fuel to light
   * every time, and it stumbles along on every second or third stroke.
   */
  #twoStroke(): MotorSound {
    const out = this.#silent();
    const shaper = this.#bender(3.2);
    const pulses = this.#tone(this.#pulse(), 1.15, shaper);
    // One turn of a twin is two bangs that are never quite the same.
    const uneven = this.#tone("sawtooth", 0.05, shaper);
    const missed = this.#tone(this.#pulse(), 0, shaper);
    const third = this.#tone(this.#pulse(), 0, shaper);

    // Stumbling is a gate that noise opens and shuts.
    const gate = this.#context.createGain();
    const stumble = this.#hissThrough(this.#filter("lowpass", 26, 0.6));
    stumble.connect(gate.gain);
    shaper.connect(gate);

    const body = this.#filter("lowpass", 600, 0.7);
    const bodyLevel = this.#context.createGain();
    gate.connect(body).connect(bodyLevel).connect(out);
    /** The notes of the pipe: its belly, its cones and the thin end. */
    const notes = [
      { hz: 470, q: 3.5, off: 0.6, on: 0.4 },
      { hz: 1280, q: 4, off: 0.55, on: 2.3 },
      { hz: 2650, q: 5, off: 0.6, on: 2.2 },
      // Thin metal, which gives the ring in ring-ding.
      { hz: 4100, q: 18, off: 1.6, on: 1.1 },
    ].map(({ hz, q, off, on }) => {
      const level = this.#context.createGain();
      const filter = this.#filter("bandpass", hz, q);
      gate.connect(filter).connect(level).connect(out);
      return { filter, level, hz, off, on };
    });
    out.connect(this.#master);
    return {
      out,
      loudness: ({ load, band }) =>
        0.42 + 0.2 * band + 0.72 * load + 0.1 * load * band,
      set({ turns, load, band }, { cylinders }, follow) {
        const bangs = turns * cylinders;
        follow(pulses.source.frequency, bangs);
        follow(uneven.source.frequency, cylinders > 1 ? turns : turns / 2);
        follow(missed.source.frequency, bangs / 2);
        follow(third.source.frequency, bangs / 3);
        const lazy = (1 - load) * (1 - 0.3 * band);
        follow(pulses.level.gain, 1.15 - 0.6 * lazy);
        follow(missed.level.gain, 0.8 * lazy);
        follow(third.level.gain, 0.4 * lazy);
        follow(gate.gain, 1 - 0.35 * lazy);
        follow(stumble.gain, 5 * lazy);
        follow(body.frequency, 380 + 2.2 * bangs * (0.5 + load));
        // A single has gaps between its bangs, which take some of its loudness.
        const alone = cylinders > 1 ? 1 : 1.3;
        follow(bodyLevel.gain, alone * (0.8 - 0.4 * band * load));
        // A small engine has a short pipe, and short pipes ring higher.
        const short = cylinders > 1 ? 1 : 1.16;
        for (const { filter, level, hz, off, on } of notes) {
          follow(filter.frequency, hz * short * (1 + 0.05 * band));
          follow(level.gain, alone * mix(off, on, band * load));
        }
      },
    };
  }

  /**
   * A kart's electric motor. Up close it is a buzz from its magnets, a chirp from
   * the electronics that switch the current as it pulls away, and two cooling fans
   * that take a while to spin up and down.
   */
  #kartMotor(): MotorSound {
    const out = this.#silent();
    const shaper = this.#bender(1.8);
    const thin = this.#filter("highpass", 190);
    const bright = this.#filter("lowpass", 1500, 0.9);
    const buzz = [
      { waves: 5, shape: "sawtooth", level: 0.26 },
      { waves: 10, shape: "square", level: 0.1 },
      { waves: 30, shape: "sine", level: 0.12 },
    ] as const;
    /** The second motor, if there is one, a touch out of step with the first. */
    const motors = [1, 1.017].map((step) =>
      buzz.map(({ waves, shape, level }) => ({
        ...this.#tone(shape, level, shaper),
        waves: waves * step,
        usual: level,
      })),
    );
    shaper.connect(thin).connect(bright).connect(out);
    // A plain tone. Anything with overtones is heard as two notes at once.
    const chirp = this.#tone("sine", 0, out);

    const draught = this.#filter("bandpass", 600, 0.9);
    const rush = this.#hissThrough(draught);
    const blades = this.#tone(
      "sawtooth",
      0,
      this.#filter("bandpass", 900, 1.2),
    );
    const fans = this.#context.createGain();
    rush.connect(fans);
    blades.end.connect(fans);
    // Heard even off the throttle, while they run down.
    fans.connect(this.#master);
    fans.gain.value = 0;
    out.connect(this.#master);

    return {
      out,
      loudness: ({ turns, load }) => clamp(turns / 1.5) * (0.12 + 0.68 * load),
      hush: (follow) => follow(fans.gain, 0),
      set({ turns, load }, { motors: count }, follow) {
        motors.forEach((tones, index) => {
          for (const { source, level, waves, usual } of tones) {
            follow(source.frequency, Math.max(turns * waves, 1));
            const share = index < count ? 1 / count ** 0.5 : 0;
            // The whine takes over from the chirp, so there is one high note.
            const isWhine = waves > 20;
            const early = isWhine ? clamp((turns - 24) / 24) : 1;
            follow(level.gain, usual * share * early);
          }
        });
        follow(bright.frequency, 700 + turns * 26 * (0.5 + load));
        // The switching climbs in steps, and is lost in the buzz further up.
        const step = Math.min(Math.floor(turns / 9), 4);
        const fading = clamp(1.5 - turns / 32) * clamp(turns / 0.6);
        follow(chirp.source.frequency, 420 + 130 * step + 5 * turns, 0.02);
        follow(chirp.level.gain, 0.15 * load * fading);
        // The fans follow the work done, slowly.
        const spin = load * clamp(turns / 12);
        follow(fans.gain, 0.05 * clamp(turns / 3) + 0.5 * spin, SPOOL);
        follow(draught.frequency, 480 + 1100 * spin, SPOOL);
        follow(rush.gain, 0.9);
        follow(blades.source.frequency, 210 + 1050 * spin, SPOOL);
        follow(
          blades.filter?.frequency ?? draught.frequency,
          500 + 1400 * spin,
          SPOOL,
        );
        follow(blades.level.gain, 0.3 * spin + 0.02, SPOOL);
      },
    };
  }

  /**
   * The engine of a road car. It is one wave that is as long as two turns, with a
   * bang in it for every cylinder. Where the bangs are and how loud each one is
   * makes it burble or sing, and the rest is what pipes do to that.
   */
  #roadEngine(): MotorSound {
    const out = this.#silent();
    const level = this.#context.createGain();
    level.connect(out).connect(this.#master);
    const shaper = this.#bender(3.4);
    const bangs = this.#tone("sine", 1, shaper);

    // Left alone, no bang is quite like the one before. Noise turns the engine up
    // and down, slowly enough to be heard as shaking.
    const gate = this.#context.createGain();
    const shaking = this.#hissThrough(this.#filter("lowpass", 9, 0.7));
    shaking.connect(gate.gain);
    shaper.connect(gate);
    const body = this.#filter("lowpass", 300, 0.8);
    const pipe = this.#filter("bandpass", 600, 2);
    const ringing = this.#context.createGain();
    gate.connect(body).connect(level);
    gate.connect(pipe).connect(ringing).connect(level);
    // The air it draws in.
    const intake = this.#filter("bandpass", 700, 0.8);
    const air = this.#hissThrough(intake);
    air.connect(level);

    const whistle = this.#tone("sine", 0, this.#master);
    let exhaust: Exhaust | undefined;
    /** How fast the turbo turns, 0 to 1, and when that was. */
    let [spool, before] = [0, 0];
    let isOpen = false;
    return {
      out,
      loudness: ({ load }) => 0.38 + 0.57 * load,
      hush: (follow) => {
        spool = 0;
        follow(whistle.level.gain, 0);
      },
      set: ({ turns, load, nitro }, { cylinders }, follow, at) => {
        const now = exhaustOf(cylinders);
        if (now !== exhaust) {
          exhaust = now;
          bangs.source.setPeriodicWave(this.#firing(now.bangs));
        }
        const { loud, ring, bright } = now;
        follow(level.gain, loud);
        follow(bangs.source.frequency, turns / 2);
        // Flat out at about 8,000 rpm.
        const revs = clamp(turns / 135);
        const open = 0.35 + 0.65 * load + 0.25 * nitro;
        follow(body.frequency, 260 + bright * turns * open);
        follow(pipe.frequency, mix(...ring, revs));
        follow(ringing.gain, now.ringing * open);
        follow(shaking.gain, 4 * now.shake * (1 - load) * (1 - 0.7 * revs));
        follow(intake.frequency, 500 + 1300 * revs);
        follow(air.gain, 0.5 * load * revs);

        const passed = clamp(at - before, 0, 0.1);
        before = at;
        const wanted = now.turbo ? load * clamp(turns / 60) : 0;
        spool += (wanted - spool) * (1 - Math.exp(-passed / TURBO_LAG));
        follow(whistle.source.frequency, 1800 + 3900 * spool);
        follow(whistle.level.gain, 0.05 * spool ** 2 * load);
        // The throttle shuts, and the air that was on its way in has to go
        // somewhere. It starts late enough to be heard after the engine.
        if (isOpen && load < 0.3 && spool > 0.3) {
          const sigh = this.#hissingFrom("bandpass", 1500);
          this.#strike(sigh, 1.4 * spool, 0.6, at + 0.05);
          spool *= 0.4;
        }
        isOpen = load > 0.3;
      },
    };
  }

  #silent(): GainNode {
    const gain = this.#context.createGain();
    gain.gain.value = 0;
    return gain;
  }

  /** Rounds waves off, more for a bigger `drive`, which adds higher notes. */
  #bender(drive: number): WaveShaperNode {
    const shaper = this.#context.createWaveShaper();
    shaper.curve = Float32Array.from({ length: 257 }, (_, i) =>
      Math.tanh((i / 128 - 1) * drive),
    );
    return shaper;
  }

  /** One short bang after another. */
  #pulse(): PeriodicWave {
    const notes = 128;
    const real = Float32Array.from({ length: notes }, (_, n) =>
      n === 0 ? 0 : n ** -0.7,
    );
    return this.#context.createPeriodicWave(real, new Float32Array(notes));
  }

  /** Bangs one after another, each as loud as it says, and all over again. */
  #firing(bangs: number[]): PeriodicWave {
    const notes = 256;
    const [real, imag] = [new Float32Array(notes), new Float32Array(notes)];
    // Each bang is a short pulse, which has a bit of every note in it. Bangs at
    // even times cancel out all the notes that don't fit between them.
    for (let n = 1; n < notes; n++) {
      bangs.forEach((loud, i) => {
        const angle = (2 * Math.PI * n * i) / bangs.length;
        const share = loud * n ** -0.7;
        real[n] = (real[n] ?? 0) + share * Math.cos(angle);
        imag[n] = (imag[n] ?? 0) + share * Math.sin(angle);
      });
    }
    return this.#context.createPeriodicWave(real, imag);
  }

  /** An endless tone, on its way into `into`. */
  #tone(
    shape: OscillatorType | PeriodicWave,
    loud: number,
    into: AudioNode,
  ): {
    source: OscillatorNode;
    level: GainNode;
    end: AudioNode;
    filter: BiquadFilterNode | undefined;
  } {
    const source = this.#context.createOscillator();
    if (shape instanceof PeriodicWave) source.setPeriodicWave(shape);
    else source.type = shape as OscillatorType;
    source.frequency.value = 1;
    const level = this.#context.createGain();
    level.gain.value = loud;
    source.connect(level).connect(into);
    source.start();
    const filter = into instanceof BiquadFilterNode ? into : undefined;
    return { source, level, end: into, filter };
  }

  /** Endless noise through this filter, for something to be done with. */
  #hissThrough(filter: BiquadFilterNode): GainNode {
    const out = this.#silent();
    const source = this.#context.createBufferSource();
    source.buffer = this.#noise;
    source.loop = true;
    source.connect(filter).connect(out);
    source.start();
    return out;
  }

  #filter(type: BiquadFilterType, hz: number, q = 1): BiquadFilterNode {
    const filter = this.#context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    return filter;
  }

  /** Endless noise through these filters, silent until it is turned up. */
  #hissing(...filters: BiquadFilterNode[]): GainNode {
    const out = this.#context.createGain();
    out.gain.value = 0;
    const source = this.#context.createBufferSource();
    source.buffer = this.#noise;
    source.loop = true;
    for (const filter of filters) source.connect(filter).connect(out);
    source.start();
    out.connect(this.#master);
    return out;
  }

  #hissingFrom(type: BiquadFilterType, hz: number) {
    const source = this.#context.createBufferSource();
    source.buffer = this.#noise;
    const end = this.#filter(type, hz);
    source.connect(end);
    return { source, end };
  }
}

const KEY = "outlap.sound";
const USUAL = 0.6;

/** Sound for the page, with a slider for how loud it is. M turns it off. */
export function mountSound(store: Store) {
  let sound: Sound | undefined;
  let context: AudioContext | undefined;
  let volume = USUAL;
  let tuning: Tuning = {};
  try {
    const stored = Number.parseFloat(store.getItem(KEY) ?? "");
    if (stored >= 0 && stored <= 1) volume = stored;
  } catch {
    // Storage is blocked, so it starts at the usual volume.
  }
  /** What M goes back to. */
  let before = volume || USUAL;

  const slider = make("input", {
    id: "sound",
    type: "range",
    min: "0",
    max: "1",
    step: "0.05",
    value: String(volume),
  });
  const set = (to: number) => {
    volume = to;
    slider.value = String(to);
    if (sound) sound.volume = to;
    try {
      store.setItem(KEY, String(to));
    } catch {
      // The browser won't store it, so it lasts until the page closes.
    }
  };
  slider.addEventListener("input", () => set(Number(slider.value)));
  // Or the arrow keys would go on changing it instead of driving.
  slider.addEventListener("pointerup", () => slider.blur());

  // Browsers only allow sound once the player has pressed something.
  const wake = () => {
    if (!context) {
      try {
        context = new AudioContext();
        sound = new Sound(context);
        sound.volume = volume;
        sound.tune(tuning);
      } catch (error) {
        console.warn("No sound, because the browser can't make any.", error);
        stopWaiting();
        return;
      }
    }
    if (context.state === "running") stopWaiting();
    else void context.resume();
  };
  const stopWaiting = () => {
    removeEventListener("keydown", wake);
    removeEventListener("pointerdown", wake);
  };
  addEventListener("keydown", wake);
  addEventListener("pointerdown", wake);

  return {
    element: make(
      "div",
      { className: "graphics" },
      make("label", { htmlFor: "sound", textContent: "Sound" }),
      slider,
    ),
    toggle() {
      if (volume > 0) before = volume;
      set(volume > 0 ? 0 : before);
    },
    tune(next: Tuning) {
      tuning = next;
      sound?.tune(next);
    },
    play: (levels: Levels, voice: Voice) => sound?.play(levels, voice),
    knock: (strength: number) => sound?.knock(strength),
    cone: () => sound?.cone(),
  };
}
