// Runs the physics in fixed steps and draws in between them.
import type { Action, Bindings } from "./bindings.ts";
import { type CarState, readState } from "./car-state.ts";
import { type Controls, Hands, isBoosting } from "./controls.ts";
import { FixedSteps, STEPS_PER_SECOND } from "./fixed-steps.ts";
import { Gearbox } from "./gearbox.ts";
import { Input } from "./input.ts";
import type { Minimap } from "./minimap.ts";
import type { Dash, Panel } from "./panel.ts";
import { boxOf, Run } from "./run.ts";
import type { RunPanel } from "./run-panel.ts";
import type { Pose, TrackScene } from "./scene.ts";
import { knockOf, levelsOf, type mountSound, voiceOf } from "./sound.ts";
import type { CarSpec } from "./spec.ts";
import type { Readout } from "./steering-wheel.ts";
import { fenced, type Track } from "./track.ts";
import { peakSlip, Sim } from "./wasm/outlap_wasm.js";
import type { WheelSetup } from "./wheel.ts";

/**
 * How far the body leans in a 1 g corner or under 1 g of braking, rad. The
 * physics has no springs, so this is only for show. About double a real car.
 */
const LEAN_PER_G = 0.035;

/** The car at one physics step. */
interface Moment {
  state: CarState;
  controls: Controls;
  steer: number;
  /** How far each wheel has turned, rad. */
  spin: number[];
}

/** Everything on the page that follows the car. */
export interface Shown {
  telemetry: Panel;
  dash: Dash;
  run: RunPanel;
  map: Minimap;
  sound: Pick<ReturnType<typeof mountSound>, "play" | "knock" | "cone">;
  /** Called every frame with the speed in m/s and the length of the frame. */
  onFrame(speed: number, seconds: number): void;
  /**
   * Called instead of driving on the pages before the race. Returns false if
   * there is nothing to show.
   */
  onShow(seconds: number): boolean;
  /** Called when a gamepad asks for the driver's view, or to leave it. */
  onView(): void;
  /**
   * Called to change between automatic and manual gears, when a gamepad asks for
   * it or because the player has changed gear. Answer by setting `isAutomatic`.
   */
  onGearbox(): void;
}

export class Game {
  readonly #scene: TrackScene;
  readonly #shown: Shown;
  readonly #input: Input;
  readonly #isPaused: () => boolean;
  readonly #steps = new FixedSteps();
  #spec: CarSpec;
  #sim: Sim;
  #hands: Hands;
  #gearbox: Gearbox;
  #run: Run;
  #before: Moment;
  #now: Moment;
  #lastFrame = 0;
  /** Time of the lap before this one, s, if it counted. */
  #lastLap: number | undefined;

  constructor(
    spec: CarSpec,
    track: Track,
    scene: TrackScene,
    shown: Shown,
    bindings: Bindings,
    isPaused: () => boolean,
  ) {
    this.#scene = scene;
    this.#shown = shown;
    this.#isPaused = isPaused;
    this.#input = new Input(
      {
        reset: () => this.reset(),
        shift: (by) => this.shift(by),
        view: () => shown.onView(),
        gearbox: () => shown.onGearbox(),
      },
      bindings,
      isPaused,
    );
    this.#spec = spec;
    this.#sim = new Sim(JSON.stringify(spec));
    this.#hands = new Hands(spec, peakSlip());
    this.#gearbox = new Gearbox(spec, peakSlip());
    this.#now = this.#before = this.#standing();
    const lot = fenced(track);
    this.#run = new Run(lot, boxOf(spec));
    this.#putUpWalls();
    shown.run.start(this.#run, spec.name);
    shown.map.setTrack(lot);
    scene.setTrack(lot);
    scene.setCar(spec);
    requestAnimationFrame((time) => {
      this.#lastFrame = time;
      this.#frame(time);
    });
  }

  /** Swaps the car, back on the start. */
  setCar(spec: CarSpec) {
    this.#spec = spec;
    this.#scene.setCar(spec);
    this.reset();
  }

  /** Goes to another track. */
  setTrack(track: Track) {
    const lot = fenced(track);
    this.#scene.setTrack(lot);
    this.#shown.map.setTrack(lot);
    this.reset(lot);
  }

  /** Puts the car back on the start, standing still, with every cone upright. */
  reset(track = this.#run.track) {
    this.#sim.free();
    this.#sim = new Sim(JSON.stringify(this.#spec));
    this.#hands = new Hands(this.#spec, peakSlip());
    this.#gearbox = new Gearbox(this.#spec, peakSlip(), this.isAutomatic);
    this.#now = this.#before = this.#standing();
    this.#run = new Run(track, boxOf(this.#spec));
    this.#lastLap = undefined;
    this.#putUpWalls();
    this.#shown.run.start(this.#run, this.#spec.name);
    this.#scene.standCones();
    this.#scene.snapCamera(0);
  }

  /**
   * Changes gear by one, up or down, if there is another. Whoever does that wants
   * to go on doing it, so it leaves the automatic.
   */
  shift(by: 1 | -1) {
    if (!this.#gearbox.hasGears) return;
    if (this.isAutomatic) this.#shown.onGearbox();
    this.#gearbox.shift(by);
  }

  /** Whether the car changes gear by itself. */
  get isAutomatic(): boolean {
    return this.#gearbox.isAutomatic;
  }

  set isAutomatic(isAutomatic: boolean) {
    this.#gearbox.isAutomatic = isAutomatic;
  }

  /** What is held with a finger on the screen, for the page to fill in. */
  get touched(): Set<Action> {
    return this.#input.touched;
  }

  /** Drives with this steering wheel whenever it is plugged in. */
  setWheel(wheel: WheelSetup | undefined) {
    this.#input.wheel = wheel;
  }

  /** Lets go of every key, because the page won't see them being released. */
  letGo() {
    this.#input.letGo();
  }

  #startNextLap() {
    const lap = this.#run;
    // Takes in the time before moving on.
    this.#shown.run.show();
    this.#lastLap = lap.result;
    this.#run = lap.nextLap();
    this.#shown.run.start(this.#run, this.#spec.name, lap);
  }

  /** Tells the physics where the barriers are. */
  #putUpWalls() {
    const { front, back, side } = boxOf(this.#spec);
    const { barriers = [], tyres = [] } = this.#run.track;
    const walls = [...barriers, ...tyres].flatMap((line) =>
      line.slice(1).flatMap((to, i) => {
        const from = line[i] ?? to;
        // The physics measures from the centre of gravity, not from the nose.
        return [from.x + front, from.y, to.x + front, to.y];
      }),
    );
    this.#sim.setWalls(front, back, side, new Float64Array(walls));
  }

  /** Where the car is now, measured from where its nose starts. */
  #readState(): CarState {
    return readState(this.#sim.state(), boxOf(this.#spec).front);
  }

  #standing(): Moment {
    return {
      state: this.#readState(),
      controls: { throttle: 0, brake: 0, steer: 0, nitro: false },
      steer: 0,
      spin: [0, 0, 0, 0],
    };
  }

  #frame(time: number) {
    const seconds = Math.max(0, time - this.#lastFrame) / 1000;
    this.#lastFrame = time;
    if (this.#shown.onShow(seconds)) {
      // The car is parked, and the page before the race is showing it.
    } else if (!this.#isPaused()) {
      const demand = this.#input.read();
      const steps = this.#steps.advance(seconds);
      for (let i = 0; i < steps; i++) {
        const { state, spin } = this.#now;
        const wanted = this.#gearbox.move(demand, state);
        const controls = this.#hands.move(wanted.demand, state);
        const { throttle, brake, steer, nitro } = controls;
        this.#sim.step(throttle, brake, steer, wanted.gear, nitro);
        const next = this.#readState();
        for (const cone of this.#run.step(state, next)) {
          this.#scene.knockCone(cone, next);
          this.#shown.sound.cone();
        }
        const knock = knockOf(state, next);
        if (knock > 0) this.#shown.sound.knock(knock);
        this.#sim.setOnGrass(this.#run.wheelsOnGrass);
        if (this.#run.isLapOver) this.#startNextLap();
        this.#before = this.#now;
        this.#now = {
          state: next,
          controls,
          steer: steer * this.#spec.steering.max_angle,
          spin: spin.map(
            (angle, i) =>
              angle + (next.wheels[i]?.speed ?? 0) / STEPS_PER_SECOND,
          ),
        };
      }
      this.#scene.draw(this.#pose(), seconds);
      const { state, controls } = this.#now;
      this.#shown.telemetry.show(state, seconds);
      this.#shown.dash.show(state, controls, this.isAutomatic);
      this.#shown.run.show();
      this.#shown.map.show(state);
      const grass = this.#run.wheelsOnGrass;
      const levels = levelsOf(state, controls, this.#spec, peakSlip(), grass);
      this.#shown.sound.play(levels, voiceOf(this.#spec));
      this.#scene.readOut(this.#readout(levels.turns), seconds);
      this.#shown.onFrame(state.speed, seconds);
    }
    requestAnimationFrame((time) => this.#frame(time));
  }

  /** What the screen on the steering wheel shows, at `turns` a second. */
  #readout(turns: number): Readout {
    const { state, controls } = this.#now;
    const curve = this.#spec.powertrain.torque_curve ?? [];
    const fastest = (curve.at(-1)?.[0] ?? 1000) / (2 * Math.PI);
    return {
      gear: state.gear,
      speed: state.speed,
      rpm: turns * 60,
      revs: turns / fastest,
      clock: this.#run.clock,
      last: this.#lastLap,
      nitro: this.#spec.nitro && state.nitro,
      throttle: controls.throttle,
      brake: controls.brake,
      tyres: state.wheels.map(
        ({ slipRatio, slipAngle }) =>
          Math.hypot(slipRatio, Math.tan(slipAngle)) / peakSlip(),
      ),
    };
  }

  /** The car between the last two steps, so motion is smooth on any screen. */
  #pose(): Pose {
    const [a, b] = [this.#before, this.#now];
    const mix = (from: number, to: number) =>
      from + (to - from) * this.#steps.fraction;
    const { mass, cg_height } = this.#spec.chassis;
    // A kart has no springs to lean on, only the give in its frame.
    const soft = this.#spec.class === "kart" ? 0.35 : 1;
    const lean = (soft * LEAN_PER_G) / (mass * 9.81 * cg_height);
    return {
      x: mix(a.state.x, b.state.x),
      y: mix(a.state.y, b.state.y),
      heading: mix(a.state.heading, b.state.heading),
      roll: lean * mix(a.state.rollMoment, b.state.rollMoment),
      pitch: lean * mix(a.state.pitchMoment, b.state.pitchMoment),
      steer: mix(a.steer, b.steer),
      spin: b.spin.map((angle, i) => mix(a.spin[i] ?? angle, angle)),
      speed: b.state.speed,
      slide: b.state.wheels.map(
        ({ slipRatio, slipAngle }) =>
          Math.hypot(slipRatio, Math.tan(slipAngle)) / peakSlip(),
      ),
      onGrass: this.#run.wheelsOnGrass,
      isBoosting: isBoosting(this.#spec, b.controls, b.state),
      isBraking: b.controls.brake > 0.02,
    };
  }
}
