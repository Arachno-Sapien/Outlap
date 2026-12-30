// Tests for the engines on offer.
import assert from "node:assert/strict";
import { test } from "node:test";
import kartCvSpec from "../../cars/kart-cv.json" with { type: "json" };
import kartEvSpec from "../../cars/kart-ev.json" with { type: "json" };
import cvSpec from "../../cars/reference-cv.json" with { type: "json" };
import { readState } from "../src/car-state.ts";
import {
  ENGINES,
  engineIn,
  KART_ENGINES,
  KART_MOTORS,
  MOTORS,
  motorIn,
  powerOf,
  USUAL_ENGINE,
  withEngine,
  withMotor,
} from "../src/engines.ts";
import type { CarSpec } from "../src/spec.ts";
import { checkSpec, Sim } from "../src/wasm/outlap_wasm.js";
import { spec as ev } from "./drive.ts";

const cv = cvSpec as unknown as CarSpec;
const kartCv = kartCvSpec as unknown as CarSpec;
const kartEv = kartEvSpec as unknown as CarSpec;

test("every engine is allowed by the event rules and by the physics", () => {
  for (const engine of ENGINES) {
    assert.ok(engine.size <= 710, `${engine.name} is over 710 cc`);
    // A 20 mm restrictor lets through enough air for about this much.
    const power = powerOf(engine);
    assert.ok(power > 25e3 && power < 66e3, `${engine.name}: ${power} W`);
    const car = withEngine(cv, engine, cv);
    assert.equal(checkSpec(JSON.stringify(car)), undefined, engine.name);
    assert.equal(engineIn(car), engine);
  }
});

test("the usual engine is the one in the reference car", () => {
  assert.equal(engineIn(cv)?.id, USUAL_ENGINE);
  const usual = ENGINES.find(({ id }) => id === USUAL_ENGINE);
  assert.ok(usual);
  assert.deepEqual(withEngine(cv, usual, cv), cv);
});

test("changing engine and back again leaves the car as it was", () => {
  const mine = { ...cv, chassis: { ...cv.chassis, mass: 283 } };
  let car = mine;
  for (const engine of [...ENGINES, ...ENGINES.toReversed()]) {
    car = withEngine(car, engine, cv);
  }
  const usual = ENGINES.find(({ id }) => id === USUAL_ENGINE);
  assert.ok(usual);
  assert.deepEqual(withEngine(car, usual, cv), mine);
  // The same goes for a trip through the electric motor.
  const [motor] = MOTORS;
  assert.ok(motor);
  const electric = withMotor(withEngine(mine, usual, cv), motor, ev);
  assert.equal(electric.powertrain.type, "ev");
  assert.equal(electric.chassis.mass, 283);
  assert.equal(checkSpec(JSON.stringify(electric)), undefined);
});

/** Seconds over 75 m, changing up when the next gear pulls harder. */
function sprint(car: CarSpec): number {
  const sim = new Sim(JSON.stringify(car));
  const { gear_ratios = [1], torque_curve = [] } = car.powertrain;
  const last = torque_curve.at(-1)?.[0] ?? 1000;
  const final = car.powertrain.final_drive ?? 1;
  let [gear, throttle, time] = [1, 0.5, 0];
  for (;;) {
    const state = readState(sim.state(), 0);
    if (state.x > 75.3) return time;
    const wheel = state.wheels[2];
    const engine = (wheel?.speed ?? 0) * (gear_ratios[gear - 1] ?? 1) * final;
    if (engine > 0.93 * last && gear < gear_ratios.length) gear += 1;
    // Feet that keep the rear tyres near their best grip.
    throttle += ((wheel?.slipRatio ?? 0) > 0.13 ? -8 : 5) / 240;
    throttle = Math.min(Math.max(throttle, 0.15), 1);
    sim.step(throttle, 0, 0, gear, false);
    if (state.x > 0.3) time += 1 / 240;
    assert.ok(time < 15, "should get there");
  }
}

test("each engine makes a car that is quick, but none is the same", () => {
  const times = ENGINES.map((engine) => sprint(withEngine(cv, engine, cv)));
  console.log(
    `75 m: ${ENGINES.map(({ name }, i) => `${name} ${times[i]?.toFixed(2)} s`).join(", ")}`,
  );
  for (const time of times) assert.ok(time > 3.6 && time < 5.6, `${time} s`);
  assert.equal(
    new Set(times.map((time) => time.toFixed(2))).size,
    times.length,
  );
});

/** km/h after a long straight, changing up at the end of each gear. */
function topSpeed(car: CarSpec): number {
  const sim = new Sim(JSON.stringify(car));
  const {
    gear_ratios = [1],
    torque_curve = [],
    final_drive = 1,
  } = car.powertrain;
  const last = torque_curve.at(-1)?.[0] ?? 1000;
  let gear = 1;
  for (let i = 0; i < 240 * 90; i++) {
    const wheel = readState(sim.state(), 0).wheels[2];
    const engine =
      (wheel?.speed ?? 0) * (gear_ratios[gear - 1] ?? 1) * final_drive;
    if (engine > 0.95 * last && gear < gear_ratios.length) gear += 1;
    sim.step(1, 0, 0, gear, false);
  }
  return readState(sim.state(), 0).speed * 3.6;
}

test("a kart goes faster with every size up, and as fast as they are known to", () => {
  // For the engines: 10 hp minis, 100 cc karts without gears, 125 cc karts at
  // 160 to 180 km/h, and superkarts at 225 to 250. A twin 2.4 kW kart is sold as
  // doing 37 to 40.
  const wanted: Record<string, [least: number, most: number]> = {
    "60 cc single": [75, 95],
    "100 cc single": [115, 140],
    "125 cc single": [160, 190],
    "250 cc twin": [225, 250],
    "Twin 2.4 kW motors": [36, 41],
    "10 kW motor": [90, 110],
    "20 kW motor": [115, 135],
  };
  const karts: [string, CarSpec][] = [
    ...KART_ENGINES.map((engine): [string, CarSpec] => [
      engine.name,
      withEngine(kartCv, engine, kartCv),
    ]),
    ...KART_MOTORS.map((motor): [string, CarSpec] => [
      motor.name,
      withMotor(kartEv, motor, kartEv),
    ]),
  ];
  const seen: string[] = [];
  let [slowest, before] = [Number.POSITIVE_INFINITY, ""];
  for (const [name, kart] of karts) {
    assert.equal(checkSpec(JSON.stringify(kart)), undefined, name);
    const [time, top] = [sprint(kart), topSpeed(kart)];
    seen.push(`${name} ${time.toFixed(2)} s, ${top.toFixed(0)} km/h`);
    const [least, most] = wanted[name] ?? [0, 0];
    assert.ok(top >= least && top <= most, `${name}: ${top.toFixed(0)} km/h`);
    // Each list goes from small to big.
    if (kart.powertrain.type === before) assert.ok(time < slowest, name);
    [slowest, before] = [time, kart.powertrain.type];
  }
  console.log(`karts over 75 m, and flat out: ${seen.join("; ")}`);
});

test("the karts come with what the lists say is usual", () => {
  assert.equal(engineIn(kartCv)?.id, "kart-twin-250");
  assert.equal(motorIn(kartEv)?.id, "kart-motor-10");
  assert.equal(motorIn(ev)?.id, "motor-80");
  const [first] = KART_ENGINES;
  const usual = KART_ENGINES.at(-1);
  assert.ok(first && usual);
  const small = withEngine(kartCv, first, kartCv);
  assert.equal(small.chassis.mass, 218 - 45 + 12);
  assert.deepEqual(withEngine(small, usual, kartCv), kartCv);
  // A kart's engine isn't taken for a car's, or the other way round.
  assert.equal(engineIn({ ...kartCv, class: "formula" }), undefined);
});
