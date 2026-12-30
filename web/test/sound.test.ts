// Tests for what the car should sound like. Whether it sounds good can only be
// judged by ear, so these check that the right things are heard at the right time.
import assert from "node:assert/strict";
import { test } from "node:test";
import kartCvSpec from "../../cars/kart-cv.json" with { type: "json" };
import kartEvSpec from "../../cars/kart-ev.json" with { type: "json" };
import cvSpec from "../../cars/reference-cv.json" with { type: "json" };
import { type CarState, readState } from "../src/car-state.ts";
import type { Demand } from "../src/controls.ts";
import { knockOf, levelsOf, voiceOf } from "../src/sound.ts";
import type { CarSpec } from "../src/spec.ts";
import { peakSlip, Sim } from "../src/wasm/outlap_wasm.js";
import { box, Drive, ROAD_CARS, spec } from "./drive.ts";

const cv = cvSpec as CarSpec;
const listen = (drive: Drive, grass = 0) =>
  levelsOf(drive.state, drive.controls, spec, peakSlip(), grass);

test("a parked electric car makes no sound at all", () => {
  const { load: _, ...levels } = listen(new Drive());
  for (const [name, level] of Object.entries(levels)) {
    assert.equal(level, 0, name);
  }
});

test("the motor's pitch follows the wheels, through the gears", () => {
  const drive = new Drive();
  drive.hold({ throttle: 1 }, 2);
  const [, , left, right] = drive.state.wheels;
  const axle = ((left?.speed ?? 0) + (right?.speed ?? 0)) / 2;
  const { turns } = listen(drive);
  assert.ok(Math.abs(turns - (axle * 3.9) / (2 * Math.PI)) < 1e-9);
  assert.ok(turns > 30 && turns < 110, `${turns} turns a second`);
});

test("an engine idles at a standstill, and drops when it changes up", () => {
  const still = { ...new Drive().state, gear: 1 };
  const at = (car: CarState, throttle: number) =>
    levelsOf(car, { throttle }, cv, peakSlip()).turns;
  assert.ok(at(still, 0) > 15 && at(still, 0) < 35, `${at(still, 0)} idling`);
  assert.ok(at(still, 1) > at(still, 0), "revs up for the start");
  const drive = new Drive();
  drive.hold({ throttle: 1 }, 2);
  assert.ok(
    at({ ...drive.state, gear: 3 }, 1) < at({ ...drive.state, gear: 2 }, 1),
  );
});

test("tyres are silent on the straight and howl in a slide", () => {
  const drive = new Drive();
  drive.hold({ throttle: 0.2, keyboard: false }, 2);
  assert.ok(listen(drive).squeal < 0.02, "cruising");
  drive.hold({ throttle: 1 }, 1);
  const slide: Partial<Demand> = { steer: 1, throttle: 1, keyboard: false };
  let loudest = 0;
  for (let i = 0; i < 300; i++) {
    drive.step(slide);
    loudest = Math.max(loudest, listen(drive).squeal);
  }
  assert.ok(loudest > 0.6, `${loudest} in a slide`);
  assert.equal(listen(drive, 4).squeal, 0, "grass doesn't squeal");
  assert.ok(listen(drive, 4).grass > 0 && listen(drive, 0).grass === 0);
});

test("wind takes over at speed", () => {
  const drive = new Drive();
  drive.hold({ throttle: 1 }, 1);
  const slow = listen(drive).wind;
  drive.hold({ throttle: 1 }, 5);
  assert.ok(listen(drive).wind > 6 * slow);
});

test("every level stays in range, whatever the car is doing", () => {
  const drive = new Drive();
  for (let i = 0; i < 4000; i++) {
    drive.step({
      throttle: i % 700 < 400 ? 1 : 0,
      brake: i % 900 > 700 ? 1 : 0,
      steer: Math.sin(i / 90),
      keyboard: i % 2000 < 1000,
    });
    const { turns, ...levels } = listen(drive, i % 5);
    assert.ok(Number.isFinite(turns) && turns >= 0);
    for (const [name, level] of Object.entries(levels)) {
      assert.ok(level >= 0 && level <= 1, `${name} is ${level}`);
    }
  }
});

test("only barriers knock, however hard the car is driven", () => {
  const drive = new Drive();
  for (let i = 0; i < 4000; i++) {
    const before = drive.state;
    drive.step({
      throttle: i % 700 < 450 ? 1 : 0,
      brake: i % 700 > 550 ? 1 : 0,
      steer: i % 500 < 250 ? 1 : -1,
      keyboard: false,
    });
    assert.equal(knockOf(before, drive.state), 0);
  }

  const sim = new Sim(JSON.stringify(spec));
  const walls = new Float64Array([30, -20, 30, 20]);
  sim.setWalls(box.front, box.back, box.side, walls);
  let [last, hardest] = [readState(sim.state(), box.front), 0];
  for (let i = 0; i < 1200; i++) {
    sim.step(1, 0, 0, 1, false);
    const now = readState(sim.state(), box.front);
    hardest = Math.max(hardest, knockOf(last, now));
    last = now;
  }
  assert.ok(hardest > 0.8, `${hardest} into a wall at speed`);
});

test("karts have voices of their own", () => {
  const karts = [kartEvSpec, kartCvSpec] as CarSpec[];
  const voices = [spec, cv, ...karts].map(voiceOf);
  assert.deepEqual(voices, ["ev", "cv", "kart-ev", "kart-cv"]);
});

test("a two-stroke climbs from the line and comes on the pipe near its best", () => {
  const kart = kartCvSpec as CarSpec;
  const sim = new Sim(JSON.stringify(kart));
  const at = (throttle: number) =>
    levelsOf(readState(sim.state(), 0), { throttle }, kart, peakSlip());
  const idle = at(0);
  assert.ok(idle.turns > 40 && idle.turns < 60, `${idle.turns} idling`);
  assert.equal(idle.band, 0, "off the pipe");
  let last = at(1).turns;
  // The first gear, up to where it has to change.
  for (let i = 0; i < 1200; i++) {
    sim.step(0.8, 0, 0, 1, false);
    const { turns, band } = at(1);
    assert.ok(turns > last - 0.6, "never falls back in the same gear");
    last = turns;
    if (turns * 60 > 12_000) assert.equal(band, 1, "on the pipe");
  }
  // The limiter is at 13,500 rpm.
  assert.ok(last * 60 > 13_000 && last * 60 < 14_000, `${last * 60} rpm`);
});

const listenTo = (car: CarSpec, drive: Drive, grass = 0) =>
  levelsOf(drive.state, drive.controls, car, peakSlip(), grass);

test("road cars sound like road cars, unless someone made theirs electric", () => {
  assert.deepEqual(ROAD_CARS.map(voiceOf), ["road", "road", "road"]);
  const electric = { ...spec, class: "road" } as CarSpec;
  assert.equal(voiceOf(electric), "ev");
});

test("the engine of a road car climbs from idle to its limit in every gear", () => {
  for (const car of ROAD_CARS) {
    const drive = new Drive(car);
    const at = (throttle: number) =>
      levelsOf(drive.state, { throttle }, car, peakSlip()).turns * 60;
    assert.ok(at(0) > 700 && at(0) < 1200, `${at(0)} rpm idling`);
    assert.ok(at(1) > 2 * at(0), "revs up for the start");
    const limit =
      ((car.powertrain.torque_curve?.at(-1)?.[0] ?? 0) * 60) / 6.283;
    drive.hold({ throttle: 1 }, 1);
    let last = at(1);
    drive.hold({ throttle: 1 }, 8);
    assert.ok(at(1) > last, "climbs");
    assert.ok(at(1) > 0.97 * limit && at(1) < 1.03 * limit, `${at(1)} rpm`);
    last = at(1);
    drive.gear = 2;
    drive.hold({ throttle: 1 }, 0.3);
    assert.ok(at(1) < 0.9 * last, "drops when it changes up");
  }
});

test("in reverse the note follows the reverse gear", () => {
  for (const car of ROAD_CARS) {
    const drive = new Drive(car);
    drive.gear = -1;
    drive.hold({ throttle: 1 }, 2);
    assert.equal(drive.state.gear, -1);
    assert.ok(drive.state.forward < -5, `${drive.state.forward} m/s`);
    const { reverse_ratio = 0, final_drive = 0 } = car.powertrain;
    const [, , left, right] = drive.state.wheels;
    const axle = Math.abs((left?.speed ?? 0) + (right?.speed ?? 0)) / 2;
    const wanted = (axle * reverse_ratio * final_drive) / (2 * Math.PI);
    const { turns } = listenTo(car, drive);
    assert.ok(turns > 40, `${turns} turns a second`);
    assert.ok(Math.abs(turns / wanted - 1) < 0.05, `${turns}, not ${wanted}`);
  }
});

test("nitro hisses only while it really flows", () => {
  const [car] = ROAD_CARS as [CarSpec];
  const drive = new Drive(car);
  const hiss = () => listenTo(car, drive).nitro;
  drive.step({ nitro: true });
  assert.equal(hiss(), 0, "off the throttle");
  drive.hold({ throttle: 1 }, 1);
  assert.equal(hiss(), 0, "without the button");
  drive.hold({ throttle: 1, nitro: true }, 1);
  assert.equal(hiss(), 1);
  drive.hold({ throttle: 1, nitro: true }, 5);
  assert.equal(drive.state.nitro, 0);
  assert.equal(hiss(), 0, "with an empty bottle");
  drive.hold({ throttle: 1 }, 3);
  drive.hold({ throttle: 1, nitro: true }, 0.1);
  assert.equal(hiss(), 1, "after it has filled up a little");

  const backwards = new Drive(car);
  backwards.gear = -1;
  backwards.hold({ throttle: 1, nitro: true }, 1);
  assert.equal(listenTo(car, backwards).nitro, 0, "in reverse");
  // The bottle of a car without nitro always counts as full.
  const plain = new Drive();
  plain.hold({ throttle: 1, nitro: true }, 1);
  assert.equal(plain.state.nitro, 1);
  assert.equal(listen(plain).nitro, 0, "in a car without");
});

test("a road car's levels stay in range, and it only squeals when it slides", () => {
  for (const car of ROAD_CARS) {
    const cruising = new Drive(car);
    cruising.hold({ throttle: 0.2, keyboard: false }, 3);
    assert.ok(listenTo(car, cruising).squeal < 0.02, "cruising");
    // As loud in a slide as any other car, and no louder on the way there.
    const slide = new Drive(car);
    slide.hold({ throttle: 1 }, 1.2);
    assert.ok(listenTo(car, slide).squeal < 0.5, "pulling away");
    let loudest = 0;
    for (let i = 0; i < 300; i++) {
      slide.step({ steer: 1, throttle: 1, keyboard: false });
      loudest = Math.max(loudest, listenTo(car, slide).squeal);
    }
    assert.ok(loudest > 0.6, `${loudest} in a slide`);

    const drive = new Drive(car);
    for (let i = 0; i < 6000; i++) {
      drive.gear = i % 3000 > 2600 ? -1 : 1 + (Math.floor(i / 200) % 6);
      const before = drive.state;
      drive.step({
        throttle: i % 700 < 400 ? 1 : 0,
        brake: i % 900 > 700 ? 1 : 0,
        steer: Math.sin(i / 90),
        nitro: i % 500 < 250,
        keyboard: i % 2000 < 1000,
      });
      assert.equal(knockOf(before, drive.state), 0, "nothing to hit");
      const { turns, ...levels } = listenTo(car, drive, i % 5);
      assert.ok(Number.isFinite(turns) && turns > 0);
      for (const [name, level] of Object.entries(levels)) {
        assert.ok(level >= 0 && level <= 1, `${name} is ${level}`);
      }
    }
  }
});
