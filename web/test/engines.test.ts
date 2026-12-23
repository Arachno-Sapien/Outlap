// Tests for the engines on offer.
import assert from "node:assert/strict";
import { test } from "node:test";
import cvSpec from "../../cars/reference-cv.json" with { type: "json" };
import { readState } from "../src/car-state.ts";
import {
  ENGINES,
  engineIn,
  powerOf,
  USUAL_ENGINE,
  withEngine,
  withMotor,
} from "../src/engines.ts";
import type { CarSpec } from "../src/spec.ts";
import { checkSpec, Sim } from "../src/wasm/outlap_wasm.js";
import { spec as ev } from "./drive.ts";

const cv = cvSpec as unknown as CarSpec;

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
  const electric = withMotor(withEngine(mine, usual, cv), ev);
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
    sim.step(throttle, 0, 0, gear);
    if (state.x > 0.3) time += 1 / 240;
    assert.ok(time < 9, "should get there");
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
