// Chooses the gear, by itself or as the player says, and in a car that can
// reverse it also decides which pedal drives.
//
// This runs once per physics step, before `Hands`. It only says which gear it
// would like, and the physics does the changing.
import type { CarState } from "./car-state.ts";
import type { Demand } from "./controls.ts";
import { STEPS_PER_SECOND } from "./fixed-steps.ts";
import type { CarSpec } from "./spec.ts";

/**
 * Least time between two gear changes, s. Each cuts the drive for 0.1 s, and then
 * the wheels need a moment to take it up again.
 */
const BETWEEN = 0.15;
/** Goes up at this share of the rev limit at the latest. */
const NEAR_LIMIT = 0.98;
/**
 * Wheelspin makes an engine rev without the car being any faster. So it doesn't go
 * up while the driven wheels turn this much past the slip that grips best.
 */
const MOST_SPIN = 1.25;
/**
 * Goes down below this share of the speed that it goes up at. The gap is wider
 * than the wheelspin that is allowed above, or it could go up because of the
 * wheels and straight down again because of the car.
 */
const GAP = 0.85;
/** On the throttle, a lower gear must push this much harder to be worth it. */
const WORTH_IT = 1.1;
/** A pedal or trigger that hardly moves doesn't mean anything. */
const PRESSED = 0.1;
/** Slower than this counts as standing still, m/s. */
const STOPPED = 0.3;
/** The physics only goes in or out of reverse below this speed, m/s. */
const REVERSE_SPEED = 1;
/** How long the brake is held after stopping before it means reverse, s. */
const PAUSE = 0.3;

/** Reverse is -1 in the physics, and an R on every gear lever. */
export const gearName = (gear: number) => (gear < 0 ? "R" : String(gear));

const inSteps = (seconds: number) => Math.round(seconds * STEPS_PER_SECOND);

export class Gearbox {
  isAutomatic: boolean;
  /** Every gear there is, from the lowest. Reverse is -1. */
  readonly #gears: number[];
  readonly #radius: number;
  readonly #mostSpin: number;
  /** Turns of the engine for each turn of the wheels, from first gear. */
  readonly #ratios: number[];
  readonly #curve: number[][];
  /** Axle speed at which each gear hands over to the next one, rad/s. */
  readonly #up: number[];
  /** The gear that is wanted. */
  #gear = 1;
  /** Steps until the next change is allowed. */
  #wait = 0;
  /** Steps for which the brake still only means stop. */
  #pause = inSteps(PAUSE);

  constructor(spec: CarSpec, peakSlip: number, isAutomatic = true) {
    this.isAutomatic = isAutomatic;
    const { powertrain, tyres } = spec;
    const { gear_ratios = [1], final_drive = 1, reverse_ratio } = powertrain;
    this.#curve = powertrain.torque_curve ?? [];
    this.#ratios = gear_ratios.map((ratio) => ratio * final_drive);
    const forwards = gear_ratios.map((_, i) => i + 1);
    this.#gears = reverse_ratio ? [-1, ...forwards] : forwards;
    this.#radius = tyres.radius;
    this.#mostSpin = 1 + MOST_SPIN * peakSlip;
    this.#up = forwards.slice(1).map((next) => this.#handOver(next - 1));
  }

  /** Whether there is anything to change to. */
  get hasGears(): boolean {
    return this.#gears.length > 1;
  }

  /** Goes up or down by one, if there is another. Only lasts in manual. */
  shift(by: 1 | -1) {
    const next = this.#gears[this.#gears.indexOf(this.#gear) + by];
    this.#gear = next ?? this.#gear;
  }

  /**
   * The gear for the next step, and what the player wants from the pedals: in
   * reverse the automatic swaps them, so that the brake drives backwards.
   */
  move(demand: Demand, car: CarState): { gear: number; demand: Demand } {
    if (this.isAutomatic) this.#choose(demand, car);
    // The physics would remember this and do it whenever the car slows down, long
    // after the player has forgotten about it.
    const turnsRound = this.#gear < 0 !== car.gear < 0;
    if (turnsRound && car.speed >= REVERSE_SPEED) {
      this.#gear = Math.sign(car.gear);
    }
    const { throttle, brake } = demand;
    const isSwapped = this.isAutomatic && car.gear < 0;
    return {
      gear: this.#gear,
      demand: isSwapped
        ? { ...demand, throttle: brake, brake: throttle }
        : demand,
    };
  }

  #choose(demand: Demand, car: CarState) {
    if (this.#wantsToTurnRound(demand, car)) {
      this.#gear = car.gear < 0 ? 1 : -1;
    } else if (car.gear < 0) {
      this.#gear = -1;
    } else if (this.#wait > 0) {
      this.#wait--;
    } else {
      this.#gear = this.#best(demand, car);
      if (this.#gear !== car.gear) this.#wait = inSteps(BETWEEN);
    }
  }

  /**
   * Whether the pedal that stops the car should now drive it the other way. After
   * a stop the brake has to be let go first, or held for a little longer.
   */
  #wantsToTurnRound({ throttle, brake }: Demand, car: CarState): boolean {
    const isBacking = car.gear < 0;
    const [stop, go] = isBacking ? [throttle, brake] : [brake, throttle];
    if (car.speed > STOPPED) {
      this.#pause = isBacking ? 0 : inSteps(PAUSE);
      return false;
    }
    if (stop <= PRESSED) {
      this.#pause = 0;
      return false;
    }
    if (this.#pause > 0) {
      this.#pause--;
      return false;
    }
    return go <= PRESSED && this.#gears[0] === -1;
  }

  /** The best gear for driving forwards. */
  #best({ throttle, brake }: Demand, car: CarState): number {
    const { gear } = car;
    const [, , left, right] = car.wheels;
    const axle = ((left?.speed ?? 0) + (right?.speed ?? 0)) / 2;
    const isBraking = brake > PRESSED;
    const up = this.#up[gear - 1] ?? Number.POSITIVE_INFINITY;
    const isSpinning = axle * this.#radius > this.#mostSpin * car.forward;
    if (axle >= up && !isSpinning && !isBraking) return gear + 1;

    // A locked wheel says nothing about how fast the engine will have to turn,
    // and neither does a slide. The car can come out of both at this speed.
    const speed = Math.max(axle, car.speed / this.#radius);
    let lower = gear;
    while (lower > 1 && speed < GAP * (this.#up[lower - 2] ?? 0)) lower--;
    const isWorthIt =
      isBraking ||
      throttle <= PRESSED ||
      this.#push(lower, speed) > WORTH_IT * this.#push(gear, speed);
    return isWorthIt ? lower : gear;
  }

  /** The highest axle speed at which this gear still beats the next one. */
  #handOver(gear: number): number {
    const limit = this.#curve.at(-1)?.[0] ?? 0;
    const latest = (NEAR_LIMIT * limit) / (this.#ratios[gear - 1] ?? 1);
    let speed = latest;
    while (speed > 0 && this.#push(gear + 1, speed) > this.#push(gear, speed)) {
      speed -= latest / 500;
    }
    return speed;
  }

  /**
   * Torque on the wheels at full throttle, N m, without the losses, which are the
   * same in every gear. Works like `axle_torque` in the physics.
   */
  #push(gear: number, axle: number): number {
    const ratio = this.#ratios[gear - 1] ?? 0;
    const [first = [0, 0], ...rest] = this.#curve;
    const engine = Math.max(axle * ratio, first[0] ?? 0);
    let [fromSpeed = 0, fromTorque = 0] = first;
    for (const [speed = 0, torque = 0] of rest) {
      if (engine <= speed) {
        const share = (engine - fromSpeed) / (speed - fromSpeed);
        return ratio * (fromTorque + (torque - fromTorque) * share);
      }
      [fromSpeed, fromTorque] = [speed, torque];
    }
    return 0;
  }
}
