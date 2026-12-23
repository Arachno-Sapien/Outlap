// What the car sounds like. There are no recordings: every sound is worked out
// from what the physics is doing, and made from plain tones and noise.
import type { CarState } from "./car-state.ts";
import type { Controls } from "./controls.ts";
import { make } from "./make.ts";
import type { Store } from "./saved-list.ts";
import type { CarSpec } from "./spec.ts";

/** How loud each sound is, 0 to 1, and how high the motor turns. */
export interface Levels {
  /** Motor or engine speed, turns a second. */
  turns: number;
  /** How hard it is working. */
  load: number;
  squeal: number;
  /** Tyres rolling on tarmac, and wind past the helmet. */
  roll: number;
  wind: number;
  grass: number;
}

const clamp = (value: number, low = 0, high = 1) =>
  Math.min(Math.max(value, low), high);

/** Engine speed when it is left alone, and as the clutch bites, rad/s. */
const IDLE = 150;
const BITE = 420;

export function levelsOf(
  car: CarState,
  { throttle }: Pick<Controls, "throttle">,
  spec: CarSpec,
  peakSlip: number,
  wheelsOnGrass = 0,
): Levels {
  const { type, gear_ratios, final_drive, gear_ratio } = spec.powertrain;
  const [, , rearLeft, rearRight] = car.wheels;
  const axle = Math.abs((rearLeft?.speed ?? 0) + (rearRight?.speed ?? 0)) / 2;
  const isEngine = type === "cv";
  const ratio = isEngine
    ? (gear_ratios?.[car.gear - 1] ?? 1) * (final_drive ?? 1)
    : (gear_ratio ?? 1);
  // An engine can't turn slower than idle, so the clutch slips to begin with.
  const least = isEngine ? IDLE + throttle * (BITE - IDLE) : 0;
  const turns = Math.max(axle * ratio, least) / (2 * Math.PI);

  const onTarmac = 1 - wheelsOnGrass / 4;
  const squeal = car.wheels.reduce((sum, wheel) => {
    const slip = Math.hypot(wheel.slipRatio, Math.tan(wheel.slipAngle));
    // Tyres start to sing just before they grip best, and howl past it.
    const sliding = clamp((slip / peakSlip - 0.75) / 0.9);
    // Rubber only makes a noise if it is pressed down and moves over the road.
    const pressed = clamp(wheel.load / 1100, 0, 1.4);
    const speed = Math.max(
      car.speed,
      Math.abs(wheel.speed) * spec.tyres.radius,
    );
    return sum + sliding * pressed * clamp((slip * speed) / 1.2);
  }, 0);

  return {
    turns,
    load: throttle,
    squeal: clamp((squeal / 2.4) * onTarmac),
    roll: clamp(car.speed / 35) * onTarmac,
    // The noise of wind grows with the square of the speed.
    wind: clamp((car.speed / 42) ** 2),
    grass: clamp(car.speed / 12) * (wheelsOnGrass / 4),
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

/** The sounds themselves, on a page or on tape for the tests. */
export class Sound {
  readonly #context: BaseAudioContext;
  readonly #master: GainNode;
  readonly #noise: AudioBuffer;
  readonly #motors: Record<"ev" | "cv", ReturnType<Sound["makeMotor"]>>;
  readonly #hiss: Record<"squeal" | "roll" | "wind" | "grass", GainNode>;
  readonly #squealTones: BiquadFilterNode[];
  #volume = 1;
  #beat = 1;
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

    this.#motors = { ev: this.makeMotor("ev"), cv: this.makeMotor("cv") };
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
    };
  }

  /** A single thumps and a four sings, because it fires four times as often. */
  set cylinders(count: number) {
    this.#beat = count / 4;
  }

  set volume(volume: number) {
    this.#volume = volume;
  }

  /** Call every frame. Goes quiet by itself if that stops. */
  play(levels: Levels, type: "ev" | "cv", at = this.#context.currentTime) {
    const { gain } = this.#master;
    gain.cancelScheduledValues(at);
    gain.setTargetAtTime(this.#volume, at, 0.05);
    gain.setTargetAtTime(0, at + PATIENCE, 0.08);

    const follow = (param: AudioParam, value: number) =>
      param.setTargetAtTime(value, at, FOLLOW);
    for (const [name, motor] of Object.entries(this.#motors)) {
      const isOn = name === type;
      const { turns, load } = levels;
      // A motor that does nothing is silent. An engine is never quite.
      const least = name === "cv" ? 0.2 : 0.1 * clamp(turns / 20);
      follow(
        motor.out.gain,
        isOn ? least + (0.9 - least) * load * clamp(turns / 8 + 0.3) : 0,
      );
      if (!isOn) continue;
      for (const { tone, waves } of motor.tones) {
        follow(
          tone.frequency,
          Math.max(turns * waves * (name === "cv" ? this.#beat : 1), 1),
        );
      }
      // Working hard lets more of the bright part through.
      const bright = name === "cv" ? 350 + turns * 7 : 900 + turns * 16;
      follow(motor.filter.frequency, bright * (0.6 + 1.2 * load));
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

  private makeMotor(type: keyof typeof VOICES) {
    const context = this.#context;
    const filter = this.#filter("lowpass", 800, 0.8);
    const out = context.createGain();
    out.gain.value = 0;
    // Bends the waves a little, which blends the tones into one motor.
    const shaper = context.createWaveShaper();
    shaper.curve = Float32Array.from({ length: 257 }, (_, i) =>
      Math.tanh((i / 128 - 1) * (type === "cv" ? 2.4 : 1.3)),
    );
    const tones = VOICES[type].map(({ waves, shape, level }) => {
      const tone = context.createOscillator();
      tone.type = shape;
      tone.frequency.value = 1;
      const gain = context.createGain();
      gain.gain.value = level;
      tone.connect(gain).connect(shaper);
      tone.start();
      return { tone, waves };
    });
    shaper.connect(filter).connect(out).connect(this.#master);
    return { tones, filter, out };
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
  let cylinders = 4;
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
        sound.cylinders = cylinders;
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
    setCylinders(count: number) {
      cylinders = count;
      if (sound) sound.cylinders = count;
    },
    play: (levels: Levels, type: "ev" | "cv") => sound?.play(levels, type),
    knock: (strength: number) => sound?.knock(strength),
    cone: () => sound?.cone(),
  };
}
