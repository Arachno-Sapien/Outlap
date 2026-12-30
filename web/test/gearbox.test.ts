// Tests for the automatic gearbox, reverse and the manual one.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Action } from "../src/bindings.ts";
import type { Demand } from "../src/controls.ts";
import { STEPS_PER_SECOND } from "../src/fixed-steps.ts";
import { gearName } from "../src/gearbox.ts";
import { demandFromKeys } from "../src/input.ts";
import type { CarSpec } from "../src/spec.ts";
import { Fingers } from "../src/touch.ts";
import { peakSlip } from "../src/wasm/outlap_wasm.js";
import {
  Drive,
  formulaCv,
  KARTS,
  ROAD_CARS,
  spec,
  withGearbox,
} from "./drive.ts";

const [kartEv, kartCv] = KARTS as [CarSpec, CarSpec];
const [tarn] = ROAD_CARS as [CarSpec];
const WITH_GEARS = [formulaCv, kartCv, ...ROAD_CARS];
const WITHOUT_REVERSE = [spec, formulaCv, kartEv, kartCv];
const HANDS = [{ keyboard: true }, { keyboard: false }];
/** Long enough for the physics to change gear, s. */
const SOON = 0.1;

const axleSpeed = ({ state }: Drive) =>
  ((state.wheels[2]?.speed ?? 0) + (state.wheels[3]?.speed ?? 0)) / 2;

/** Speed of the engine as a share of its limit, with the wheels at this speed. */
function revs(car: CarSpec, gear: number, axle: number) {
  const { gear_ratios = [], final_drive = 1, torque_curve } = car.powertrain;
  const limit = torque_curve?.at(-1)?.[0] ?? 0;
  return (axle * (gear_ratios[gear - 1] ?? 0) * final_drive) / limit;
}

/** Notes every gear change, and fails if it goes back and forth. */
class Changes {
  readonly gears: number[] = [];
  readonly #leftAt = new Map<number, number>();
  #time = 0;

  see(gear: number, what: string) {
    this.#time += 1 / STEPS_PER_SECOND;
    const before = this.gears.at(-1);
    if (gear === before) return;
    if (before !== undefined) this.#leftAt.set(before, this.#time);
    const away = this.#time - (this.#leftAt.get(gear) ?? -10);
    assert.ok(
      away > 0.5,
      `${what}: back in ${gear} after ${away.toFixed(2)} s`,
    );
    this.gears.push(gear);
  }
}

test("the automatic goes up through every gear, once each", () => {
  for (const car of WITH_GEARS) {
    for (const hands of HANDS) {
      const drive = withGearbox(car);
      const changes = new Changes();
      for (let i = 0; i < 30 * STEPS_PER_SECOND; i++) {
        const { gear } = drive.state;
        const [spin, road] = [axleSpeed(drive), drive.state.forward];
        drive.step({ ...hands, throttle: 1 });
        changes.see(drive.state.gear, car.name);
        if (drive.state.gear === gear) continue;
        // Not because of wheels that spin on the spot.
        const past = (spin * car.tyres.radius) / road - 1;
        assert.ok(past < 1.3 * peakSlip(), `${car.name}: ${past} slip`);
      }
      assert.deepEqual(changes.gears, [1, 2, 3, 4, 5, 6], car.name);
    }
  }
});

test("the automatic is about as quick as the best fixed point to change at", () => {
  const LENGTH = 400;
  const run = (drive: Drive, demand: Partial<Demand>, each = () => {}) => {
    let steps = 0;
    for (; drive.state.x < LENGTH; steps++) {
      each();
      drive.step(demand);
      assert.ok(steps < 60 * STEPS_PER_SECOND, "should get there");
    }
    return steps / STEPS_PER_SECOND;
  };
  for (const car of WITH_GEARS) {
    for (const hands of HANDS) {
      const demand = { ...hands, throttle: 1 };
      let best = Number.POSITIVE_INFINITY;
      for (const share of [0.85, 0.9, 0.93, 0.96, 0.99]) {
        const drive = new Drive(car);
        let wait = 0;
        const time = run(drive, demand, () => {
          wait--;
          const isDue = revs(car, drive.gear, axleSpeed(drive)) > share;
          if (!isDue || wait > 0 || drive.gear === 6) return;
          drive.gear++;
          wait = 0.15 * STEPS_PER_SECOND;
        });
        best = Math.min(best, time);
      }
      const time = run(withGearbox(car), demand);
      console.log(`${car.name}: ${time.toFixed(2)} s, best ${best.toFixed(2)}`);
      assert.ok(time < 1.02 * best, `${car.name}: ${time} s, best ${best} s`);
    }
  }
});

test("it goes down as the car brakes, and never revs the engine too high", () => {
  for (const car of WITH_GEARS) {
    for (const hands of HANDS) {
      const drive = withGearbox(car);
      drive.hold({ ...hands, throttle: 1 }, 25);
      assert.equal(drive.state.gear, 6);
      const changes = new Changes();
      while (drive.state.speed > 0.3) {
        const before = drive.state.gear;
        // As a driver would at speed, without any help on a gamepad.
        drive.step({ ...hands, brake: hands.keyboard ? 1 : 0.6 });
        const { gear, speed } = drive.state;
        changes.see(gear, car.name);
        if (gear === before) continue;
        const share = revs(car, gear, speed / car.tyres.radius);
        assert.ok(share < 0.9, `${car.name}: ${share} of the limit in ${gear}`);
      }
      assert.deepEqual(changes.gears, [6, 5, 4, 3, 2, 1], car.name);
    }
  }
});

test("locked wheels and slides don't bring it down to a gear that is too low", () => {
  for (const car of WITH_GEARS) {
    const drive = withGearbox(car);
    drive.hold({ throttle: 1 }, 12);
    for (let i = 0; i < 3 * STEPS_PER_SECOND; i++) {
      drive.step({ brake: 1, steer: i % 200 < 100 ? 1 : -1, keyboard: false });
      const { gear, speed } = drive.state;
      if (gear < 0) break;
      const share = revs(car, gear, speed / car.tyres.radius);
      assert.ok(share < 1, `${car.name}: ${share} of the limit in ${gear}`);
    }
  }
});

test("it doesn't hunt at any steady speed, nor in a corner", () => {
  for (const car of WITH_GEARS) {
    for (let speed = 8; speed < 34; speed += 1) {
      const drive = withGearbox(car);
      while (drive.state.speed < speed) drive.step({ throttle: 1 });
      const changes = new Changes();
      for (let i = 0; i < 4 * STEPS_PER_SECOND; i++) {
        drive.step({ throttle: drive.state.speed < speed ? 1 : 0 });
        changes.see(drive.state.gear, `${car.name} at ${speed} m/s`);
      }
      assert.ok(changes.gears.length <= 2, `${car.name}: ${changes.gears}`);
    }
    for (const seconds of [1.5, 3, 5]) {
      const drive = withGearbox(car);
      drive.hold({ throttle: 1 }, seconds);
      const changes = new Changes();
      for (let i = 0; i < 6 * STEPS_PER_SECOND; i++) {
        drive.step({ throttle: 1, steer: 1 });
        changes.see(drive.state.gear, `${car.name} in a corner`);
      }
    }
  }
});

test("changing gear in a corner doesn't bring the tail round", () => {
  for (const car of WITH_GEARS) {
    const drive = withGearbox(car);
    drive.hold({ throttle: 1 }, 1.5);
    for (let i = 0; i < 6 * STEPS_PER_SECOND; i++) {
      drive.step({ throttle: 1, steer: 1 });
      const slide = Math.abs(drive.sideslip);
      assert.ok(slide < 0.25, `${car.name}: ${slide} rad sideways`);
    }
    assert.ok(drive.state.gear > 1, `${car.name} should have changed gear`);
  }
});

test("a car with one gear stays in it, and has nothing to change", () => {
  for (const car of [spec, kartEv]) {
    const drive = withGearbox(car);
    assert.equal(drive.gearbox.hasGears, false);
    drive.gearbox.shift(1);
    for (const demand of [{ throttle: 1 }, { brake: 1 }]) {
      for (let i = 0; i < 4 * STEPS_PER_SECOND; i++) {
        drive.step(demand);
        assert.equal(drive.gear, 1);
      }
    }
  }
});

test("the pedals alone go into reverse and back", () => {
  for (const car of ROAD_CARS) {
    for (const hands of HANDS) {
      const drive = withGearbox(car);
      drive.hold({ ...hands, throttle: 1 }, 1);
      let stopped = 0;
      while (drive.state.gear > 0) {
        drive.step({ ...hands, brake: 1 });
        assert.ok(drive.state.forward > -0.05, "stops before it goes back");
        if (drive.state.speed < 0.3) stopped += 1 / STEPS_PER_SECOND;
        assert.ok(stopped < 0.5, "should go into reverse");
      }
      assert.ok(stopped > 0.25, `${stopped} s of standing still`);
      drive.hold({ ...hands, brake: 1 }, 1.5);
      assert.ok(drive.state.forward < -4, `${drive.state.forward} m/s`);
      // The physics gets the pedals the right way round for the gear.
      assert.ok(drive.controls.throttle > 0.3 && drive.controls.brake < 0.1);

      let time = 0;
      while (drive.state.gear < 0) {
        const { forward } = drive.state;
        drive.step({ ...hands, throttle: 1 });
        time += 1 / STEPS_PER_SECOND;
        // The key takes a moment to come off the pedal.
        if (time > 0.3) assert.ok(drive.state.forward >= forward - 1e-3);
        assert.ok(time < 3, "should stop");
      }
      drive.hold({ ...hands, throttle: 1 }, 1);
      assert.equal(drive.state.gear, 1);
      assert.ok(drive.state.forward > 4, `${drive.state.forward} m/s`);
      assert.ok(Math.abs(drive.state.heading) < 1e-6);
    }
  }
});

test("a normal stop doesn't go backwards, but pressing again does", () => {
  for (const hands of HANDS) {
    const drive = withGearbox(tarn);
    drive.hold({ ...hands, throttle: 1 }, 1.5);
    while (drive.state.speed > 0.1) drive.step({ ...hands, brake: 1 });
    // Nobody lets go at once.
    drive.hold({ ...hands, brake: 1 }, 0.15);
    const { x } = drive.state;
    for (let i = 0; i < 2 * STEPS_PER_SECOND; i++) {
      drive.step(hands);
      assert.equal(drive.state.gear, 1);
    }
    assert.ok(Math.abs(drive.state.x - x) < 0.02, "stays where it is");
    drive.hold({ ...hands, brake: 1 }, SOON);
    assert.equal(drive.state.gear, -1);
  }
});

test("a brake that is still held as the race starts again only holds the car", () => {
  const drive = withGearbox(tarn);
  drive.hold({ brake: 1 }, SOON);
  assert.equal(drive.state.gear, 1);
  // Both pedals at once mean neither.
  drive.hold({ brake: 1, throttle: 1 }, 1);
  assert.equal(drive.state.gear, 1);
});

test("a car without reverse just stays stopped on the brake", () => {
  for (const car of WITHOUT_REVERSE) {
    for (const isAutomatic of [true, false]) {
      const drive = withGearbox(car, isAutomatic);
      drive.hold({ throttle: 1 }, 1);
      for (let i = 0; i < 6 * STEPS_PER_SECOND; i++) {
        if (i % 60 === 0) drive.gearbox.shift(-1);
        // Held, and then pressed again.
        drive.step({ brake: i > 960 && i < 1080 ? 0 : 1 });
        assert.ok(drive.gear > 0 && drive.state.gear > 0, car.name);
      }
      assert.ok(drive.state.speed < 0.01 && drive.state.x > 0, car.name);
    }
  }
});

test("in manual the player changes gear, and nothing else does", () => {
  const drive = withGearbox(tarn, false);
  drive.hold({ throttle: 1 }, 5);
  assert.equal(drive.state.gear, 1, "at the limit, and still in first");
  drive.gearbox.shift(1);
  drive.gearbox.shift(1);
  drive.hold({ throttle: 1 }, SOON);
  assert.equal(drive.state.gear, 3);
  for (let i = 0; i < 9; i++) drive.gearbox.shift(1);
  drive.step({});
  assert.equal(drive.gear, 6, "there is no seventh");
});

test("in manual, reverse is below first once the car has nearly stopped", () => {
  const drive = withGearbox(tarn, false);
  drive.hold({ throttle: 1 }, 2);
  drive.gearbox.shift(-1);
  drive.hold({ brake: 1 }, 4);
  assert.ok(drive.state.speed < 0.01);
  assert.equal(drive.state.gear, 1, "too fast then, and forgotten by now");

  drive.gearbox.shift(-1);
  drive.hold({}, SOON);
  assert.equal(drive.state.gear, -1);
  drive.gearbox.shift(-1);
  drive.hold({ throttle: 1 }, 2);
  assert.ok(drive.state.forward < -4, "the throttle drives backwards");
  assert.equal(drive.controls.brake, 0);
  drive.gearbox.shift(1);
  drive.hold({ brake: 1 }, 4);
  assert.ok(drive.state.speed < 0.01, "the brake is still the brake");
  assert.equal(drive.state.gear, -1, "too fast for first as well");
  drive.gearbox.shift(1);
  drive.hold({ throttle: 1 }, 1);
  assert.equal(drive.state.gear, 1);
  assert.ok(drive.state.forward > 2);
});

test("it can turn round in reverse, and steers the way it says", () => {
  for (const car of ROAD_CARS) {
    for (const hands of HANDS) {
      for (const steer of [1, -1]) {
        for (const kmh of [5, 15, 25]) {
          const drive = withGearbox(car);
          const go = (steer: number) => {
            const isSlow = drive.state.speed * 3.6 < kmh;
            drive.step({ ...hands, steer, brake: isSlow ? 1 : 0 });
          };
          drive.step({});
          while (drive.state.speed * 3.6 < kmh) go(0);
          const what = `${car.name} at ${kmh} km/h`;
          let [least, most, time] = [Infinity, 0, 0];
          while (Math.abs(drive.state.heading) < Math.PI) {
            go(steer);
            time += 1 / STEPS_PER_SECOND;
            assert.ok(time < 14, `${what}: should get round`);
            assert.ok(Math.abs(drive.state.yawRate) < 2, `${what}: spins`);
            if (time < 1) continue;
            least = Math.min(least, Math.abs(drive.controls.steer));
            most = Math.max(most, Math.abs(drive.controls.steer));
          }
          assert.ok(most - least < 0.1, `${what}: steers ${least} to ${most}`);
          // Left lock takes the nose to the right when the car goes backwards.
          assert.equal(Math.sign(drive.controls.steer), steer);
          assert.equal(Math.sign(drive.state.heading), -steer);
          const { speed, yawRate } = drive.state;
          const radius = speed / Math.abs(yawRate);
          assert.ok(radius < 11, `${what}: ${radius.toFixed(1)} m`);
        }
      }
    }
  }
});

test("braking hard in reverse doesn't spin the car, even while steering", () => {
  for (const car of ROAD_CARS) {
    for (const hands of HANDS) {
      for (const seconds of [1, 3, 8]) {
        for (const steer of [0, 1, -1]) {
          const drive = withGearbox(car);
          drive.step({});
          drive.hold({ ...hands, brake: 1 }, seconds);
          drive.hold({ ...hands, steer: 1 }, 0.5);
          while (drive.state.gear < 0) {
            drive.step({ ...hands, throttle: 1, steer });
            const { speed, left } = drive.state;
            const slide = speed > 7 ? Math.abs(left / speed) : 0;
            assert.ok(slide < 0.3, `${car.name}: ${slide} sideways`);
          }
        }
      }
    }
  }
});

test("nitro on the screen reaches the physics, and only on the throttle", () => {
  const held = new Set<Action>();
  const fingers = new Fingers(held);
  const drive = withGearbox(tarn);
  fingers.put(1, "nitro");
  drive.hold(demandFromKeys(held), 0.5);
  assert.equal(drive.state.nitro, 1);
  fingers.put(2, "throttle");
  drive.hold(demandFromKeys(held), 0.5);
  assert.ok(drive.state.nitro < 0.95, `${drive.state.nitro} left`);
});

test("reverse is an R on the dash", () => {
  assert.deepEqual([-1, 1, 6].map(gearName), ["R", "1", "6"]);
});
