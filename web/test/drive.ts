// A car with scripted hands, shared by the tests that drive.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type CarState, readState } from "../src/car-state.ts";
import { type Controls, type Demand, Hands } from "../src/controls.ts";
import { STEPS_PER_SECOND } from "../src/fixed-steps.ts";
import { Gearbox } from "../src/gearbox.ts";
import { boxOf, type Run } from "../src/run.ts";
import type { CarSpec } from "../src/spec.ts";
import type { Point } from "../src/track.ts";
import { initSync, peakSlip, Sim } from "../src/wasm/outlap_wasm.js";

const file = (relative: string) =>
  readFileSync(new URL(relative, import.meta.url));

initSync({ module: file("../src/wasm/outlap_wasm_bg.wasm") });
const read = (name: string): CarSpec =>
  JSON.parse(file(`../../cars/${name}.json`).toString());
export const spec = read("reference-ev");
export const formulaCv = read("reference-cv");
export const KARTS = [read("kart-ev"), read("kart-cv")];
/** The Tarn, the Bulwark GT and the Perigee. */
export const ROAD_CARS = [
  read("road-tarn"),
  read("road-bulwark"),
  read("road-perigee"),
];
export const box = boxOf(spec);

const NOTHING: Demand = {
  throttle: 0,
  brake: 0,
  steer: 0,
  nitro: false,
  keyboard: true,
};

/** A car and someone at the keyboard. */
export class Drive {
  readonly #sim: Sim;
  readonly #hands: Hands;
  readonly #front: number;
  state: CarState;
  controls: Controls = { throttle: 0, brake: 0, steer: 0, nitro: false };
  gear = 1;
  /** Chooses the gear if there is one, as in the game. */
  gearbox: Gearbox | undefined;

  constructor(car = spec) {
    this.#sim = new Sim(JSON.stringify(car));
    this.#hands = new Hands(car, peakSlip());
    this.#front = boxOf(car).front;
    this.state = readState(this.#sim.state(), this.#front);
  }

  step(asked: Partial<Demand>) {
    let demand: Demand = { ...NOTHING, ...asked };
    if (this.gearbox) {
      ({ gear: this.gear, demand } = this.gearbox.move(demand, this.state));
    }
    this.controls = this.#hands.move(demand, this.state);
    const { throttle, brake, steer, nitro } = this.controls;
    this.#sim.step(throttle, brake, steer, this.gear, nitro);
    this.state = readState(this.#sim.state(), this.#front);
  }

  hold(demand: Partial<Demand>, seconds: number) {
    for (let i = 0; i < seconds * STEPS_PER_SECOND; i++) this.step(demand);
  }

  /** Angle from where the car points to where it goes, in radians. */
  get sideslip(): number {
    return Math.atan2(this.state.left, this.state.forward);
  }
}

/** A car with the game's own gearbox. */
export function withGearbox(car: CarSpec, isAutomatic = true) {
  const gearbox = new Gearbox(car, peakSlip(), isAutomatic);
  return Object.assign(new Drive(car), { gearbox });
}

/**
 * Drives along a line like a person with a stick: looks ahead, and slows down
 * early enough for the bend that is coming.
 */
export function driveAlong(line: Point[], run: Run, grip: number, car = spec) {
  const drive = new Drive(car);
  const distance: number[] = [0];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1] as Point, line[i] as Point];
    distance.push((distance[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  // How fast each point can be taken, from how sharply the line turns there.
  const limit = line.map((_, i) => {
    const [a, b, c] = [line[i - 4], line[i], line[i + 4]];
    if (!a || !b || !c) return 30;
    const turn =
      Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    const angle = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
    const length = Math.hypot(c.x - a.x, c.y - a.y) / 2;
    return Math.min(30, Math.sqrt((grip * length) / Math.max(angle, 1e-3)));
  });
  // A kart's solid axle holds it straight until the inside wheel lifts, so its
  // driver has to turn in with a firm hand.
  const reach = car.class === "kart" ? 1.9 : 1;
  let at = 0;
  let sideways = 0;
  for (let step = 0; !run.hasFinished; step++) {
    // A small electric kart takes its time on a big circuit.
    assert.ok(step < 180 * STEPS_PER_SECOND, "should get round");
    const { x, y, heading, speed, yawRate } = drive.state;
    const off = (i: number) => {
      const point = line[i];
      return point ? Math.hypot(point.x - x, point.y - y) : Infinity;
    };
    while (off(at + 1) <= off(at)) at++;
    const target = line.findIndex(
      (_, i) => (distance[i] ?? 0) > (distance[at] ?? 0) + 2.5 + speed * 0.3,
    );
    const aim = line[target] ?? (line.at(-1) as Point);
    const [dx, dy] = [aim.x - x, aim.y - y];
    const course = heading + Math.atan2(drive.state.left, drive.state.forward);
    const across = dy * Math.cos(course) - dx * Math.sin(course);
    const wanted = (2 * across * speed) / (dx * dx + dy * dy);
    let slowest = 30;
    for (let i = at; i < line.length; i++) {
      const ahead = (distance[i] ?? 0) - (distance[at] ?? 0);
      slowest = Math.min(
        slowest,
        Math.sqrt((limit[i] ?? 30) ** 2 + 14 * ahead),
      );
    }
    const over = speed - slowest;
    const before = drive.state;
    drive.step({
      steer: Math.max(
        -1,
        Math.min(1, (wanted * 0.45 + (wanted - yawRate) * 0.4) * reach),
      ),
      throttle: Math.max(0, Math.min(0.6, -over * 0.5)),
      brake: Math.max(0, Math.min(0.8, over * 0.5)),
      keyboard: false,
    });
    run.step(before, drive.state);
    sideways = Math.max(sideways, Math.abs(drive.sideslip));
  }
  return sideways;
}

/** Random numbers from 0 to 1 that are the same every time. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    // Park and Miller's generator. Not a good one, but good enough here.
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}
