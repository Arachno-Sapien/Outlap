// The road cars are heavy and fast, and most players have only keys.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boxOf, Run } from "../src/run.ts";
import type { Point } from "../src/track.ts";
import { KARI } from "../src/tracks.ts";
import { driveAlong, ROAD_CARS, withGearbox } from "./drive.ts";

for (const car of ROAD_CARS) {
  test(`${car.name}: a steering key held at speed never spins it`, () => {
    for (const speed of [20, 30, 45, 60]) {
      for (const pedals of [
        { throttle: 1 },
        { throttle: 1, nitro: true },
        // Lifting off and braking both take load off the rear tyres.
        {},
        { brake: 1 },
      ]) {
        const drive = withGearbox(car);
        while (drive.state.speed < speed) drive.step({ throttle: 1 });
        for (let i = 0; i < 240 * 4 && drive.state.speed > 4; i++) {
          drive.step({ ...pedals, steer: 1 });
          const angle = Math.abs(drive.sideslip);
          const what = `${JSON.stringify(pedals)} at ${speed} m/s`;
          assert.ok(angle < 0.35, `${what}: ${angle.toFixed(2)} rad sideways`);
        }
      }
    }
  });
}

test("the road cars get round Kari without leaving the road", () => {
  const middle = KARI.middle as Point[];
  const line = [...middle.slice(-4), ...middle, ...middle.slice(0, 40)];
  for (const car of ROAD_CARS) {
    const run = new Run(KARI, boxOf(car));
    const slide = driveAlong(line, run, 9, car);
    console.log(`${car.name} at Kari: ${run.result?.toFixed(1)} s, with care`);
    assert.equal(run.offCourse, 0, car.name);
    assert.ok(slide < 0.3, `${car.name}: ${slide} rad sideways`);
  }
});
