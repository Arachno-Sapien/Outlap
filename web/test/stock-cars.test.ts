// Tests for the cars that come with the game, and for telling which of them a
// set-up was made for.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  engineIn,
  engineLike,
  enginesFor,
  motorIn,
  motorsFor,
  powerOf,
  ROAD_ENGINES,
  withEngine,
} from "../src/engines.ts";
import { withPath } from "../src/fields.ts";
import { isLook } from "../src/look.ts";
import type { Store } from "../src/saved-list.ts";
import { Setups } from "../src/setups.ts";
import type { CarSpec } from "../src/spec.ts";
import {
  FIRST_CAR,
  STOCK_CARS,
  type StockCar,
  stockFor,
  usualFor,
} from "../src/stock-cars.ts";
import { checkSpec } from "../src/wasm/outlap_wasm.js";
import { ROAD_CARS, spec } from "./drive.ts";

const isValid = (value: unknown) =>
  checkSpec(JSON.stringify(value) ?? "null") === undefined;
const carOf = (id: string): StockCar => {
  const car = STOCK_CARS.find((other) => other.id === id);
  assert.ok(car, id);
  return car;
};
/** Everything a stock car can come with. */
const specsOf = ({ kinds, usual }: StockCar) =>
  kinds.map((kind) => usual[kind]);
const ROAD = ["tarn", "bulwark", "perigee"].map(carOf);

test("every one of the game's cars can be driven, with an engine or motor that is known", () => {
  assert.equal(STOCK_CARS.length, 6);
  assert.equal(new Set(STOCK_CARS.map(({ id }) => id)).size, 6);
  for (const car of STOCK_CARS) {
    assert.ok(isLook(car.look), car.name);
    for (const usual of specsOf(car)) {
      assert.ok(isValid(usual), usual.name);
      const drive = engineIn(usual) ?? motorIn(usual);
      assert.ok(drive, `what is in the ${usual.name}?`);
    }
  }
});

test("the road cars come as they are in their files, and only with an engine", () => {
  assert.deepEqual(
    ROAD.map(({ usual }) => usual.cv),
    ROAD_CARS,
  );
  for (const { name, kinds, usual } of ROAD) {
    assert.deepEqual(kinds, ["cv"]);
    assert.equal(usual.cv.name, name);
    // Whatever asks for the electric one gets a road car all the same.
    assert.equal(usual.ev, usual.cv);
    assert.deepEqual(motorsFor(usual.cv), []);
    // Its gears and final drive too, so that it can be put back.
    const engine = engineIn(usual.cv);
    assert.ok(engine);
    const { gear_ratios, final_drive } = usual.cv.powertrain;
    assert.deepEqual(engine.gear_ratios, gear_ratios);
    assert.equal(engine.final_drive, final_drive);
  }
  assert.equal(usualFor("road").cv.class, "road");
  assert.equal(usualFor("road").ev.class, "road");
});

test("any engine goes in any road car, keeps its reverse and nitro, and comes out again", () => {
  assert.ok(ROAD_ENGINES.length >= 3);
  for (const { usual } of ROAD) {
    const mine = withPath(usual.cv, "powertrain.reverse_ratio", 3.4);
    const [first, other] = [engineIn(mine), withPath(mine, "nitro.boost", 0.6)];
    assert.ok(first);
    for (const car of [mine, other]) {
      let changed = car;
      for (const engine of ROAD_ENGINES) {
        changed = withEngine(changed, engine, usual.cv);
        assert.ok(isValid(changed), `${engine.name} in the ${car.name}`);
        assert.equal(engineIn(changed), engine);
        assert.equal(changed.powertrain.reverse_ratio, 3.4);
        assert.deepEqual(changed.nitro, car.nitro);
        const heavier = changed.chassis.mass - car.chassis.mass;
        assert.equal(heavier, engine.mass - first.mass);
      }
      const back = withEngine(changed, first, usual.cv);
      assert.equal(JSON.stringify(back), JSON.stringify(car));
    }
    // Without them it doesn't get them from an engine either.
    const plain = withPath(
      withPath(usual.cv, "powertrain.reverse_ratio", undefined),
      "nitro",
      undefined,
    );
    for (const engine of ROAD_ENGINES) {
      const changed = withEngine(plain, engine, usual.cv);
      assert.ok(isValid(changed));
      assert.ok(!("nitro" in changed));
      assert.ok(!("reverse_ratio" in changed.powertrain));
    }
  }
});

test("the engines for road cars are as strong and heavy as such engines are", () => {
  for (const { name, size, mass, torque_curve } of ROAD_ENGINES) {
    const power = powerOf({ torque_curve });
    assert.ok(power > 200e3 && power < 500e3, `${name}: ${power} W`);
    // From a small turbocharged four to a big V8, with what is bolted to them.
    assert.ok(mass >= 130 && mass <= 270, `${name}: ${mass} kg`);
    assert.ok(size >= 1800 && size <= 7000, `${name}: ${size} cc`);
  }
  assert.equal(
    new Set(ROAD_ENGINES.map(({ torque_curve }) => powerOf({ torque_curve })))
      .size,
    ROAD_ENGINES.length,
  );
});

test("an engine that was altered still counts as the one it was made from", () => {
  for (const { usual } of ROAD) {
    const car = usual.cv;
    const engine = engineIn(car);
    const curve = car.powertrain.torque_curve ?? [];
    const tuned = withPath(
      car,
      "powertrain.torque_curve",
      curve.map(([speed = 0, torque = 0]) => [speed, torque * 1.4]),
    );
    assert.equal(engineIn(tuned), undefined);
    assert.equal(engineLike(tuned), engine, `${car.name} with more torque`);
    // With other gears as well, its power has to say it.
    const swapped = withPath(
      withPath(tuned, "powertrain.torque_curve", [
        ...curve.slice(0, -1),
        [950, 200],
      ]),
      "powertrain.gear_ratios",
      [3, 2, 1],
    );
    assert.equal(engineLike(swapped), engine, `${car.name} with other gears`);
    // So the weight is right after changing it for another.
    for (const next of ROAD_ENGINES) {
      const { mass } = withEngine(tuned, next, car).chassis;
      assert.equal(mass, car.chassis.mass + next.mass - (engine?.mass ?? 0));
    }
  }
  assert.equal(engineLike(spec), undefined, "a motor is no engine");
  assert.ok(enginesFor(spec).every(({ size }) => size <= 710));
});

test("a set-up belongs to the car it is said to be for, whatever was changed", () => {
  for (const car of STOCK_CARS) {
    for (const usual of specsOf(car)) {
      assert.equal(stockFor(usual), car, "as it comes");
      let changed = withPath(usual, "name", "Somebody's own");
      changed = withPath(changed, "chassis.wheelbase", 2.1);
      changed = withPath(changed, "chassis.mass", 1100);
      changed = withPath(changed, "chassis.yaw_inertia", undefined);
      assert.ok(isValid(changed));
      assert.equal(stockFor(changed, car.id), car, "changed");
    }
  }
  // An engine from another road car doesn't make it that car.
  const [tarn, , perigee] = ROAD as [StockCar, StockCar, StockCar];
  const ten = engineIn(perigee.usual.cv);
  assert.ok(ten);
  const swapped = withEngine(tarn.usual.cv, ten, tarn.usual.cv);
  assert.equal(stockFor(swapped, "tarn"), tarn);
  assert.equal(stockFor(swapped), tarn);
});

test("a car of another class, or one that doesn't exist, is never the answer", () => {
  const [kartEv, kartCv] = [carOf("electric-kart"), carOf("superkart")];
  const [tarn] = ROAD as [StockCar];
  assert.equal(stockFor(tarn.usual.cv, "one"), tarn);
  assert.equal(stockFor(tarn.usual.cv, "superkart"), tarn);
  assert.equal(stockFor(spec, "perigee"), FIRST_CAR);
  assert.equal(stockFor(kartEv.usual.ev, "superkart"), kartEv);
  assert.equal(stockFor(kartCv.usual.cv, "electric-kart"), kartCv);
  for (const nonsense of ["", "nothing", "__proto__", "Tarn"]) {
    for (const car of STOCK_CARS) {
      for (const usual of specsOf(car)) {
        assert.equal(stockFor(usual, nonsense), car, nonsense);
      }
    }
  }
  // Nobody is offered a motor for a road car, but someone could write one.
  const { nitro: _, ...bare } = tarn.usual.cv;
  const electric = { ...bare, powertrain: spec.powertrain } as CarSpec;
  assert.ok(isValid(electric));
  assert.equal(stockFor(electric, "perigee").id, "perigee");
  assert.equal(stockFor(electric), tarn);
});

test("a saved set-up remembers which car it was made for", () => {
  const texts = new Map<string, string>();
  const store: Store = {
    getItem: (key) => texts.get(key) ?? null,
    setItem: (key, text) => texts.set(key, text),
  };
  const [tarn] = ROAD as [StockCar];
  const mine = withPath(tarn.usual.cv, "name", "Wet");
  // Saved by a version that only had one car for each kind of set-up.
  const old = withPath(spec, "name", "Old");
  texts.set("outlap.setups", JSON.stringify({ saved: [old] }));

  const setups = new Setups(store, spec, isValid);
  assert.equal(setups.carOf("Old"), undefined);
  setups.save(mine);
  setups.setCarOf("Wet", "tarn");
  setups.save(withPath(mine, "name", "__proto__"));
  setups.setCarOf("__proto__", "perigee");

  const later = new Setups(store, spec, isValid);
  assert.deepEqual(
    later.saved.map(({ name }) => name),
    ["Old", "Wet", "__proto__"],
  );
  assert.equal(later.carOf("Wet"), "tarn");
  assert.equal(later.carOf("__proto__"), "perigee");
  assert.equal(later.carOf("Old"), undefined);
  // Saved again in a player's own car, it isn't for one of ours any more.
  later.setCarOf("Wet", undefined);
  assert.equal(setups.carOf("Wet"), undefined);
  for (const junk of ["{", "7", '[["Wet"]]', '[["Wet",3]]', '{"Wet":"one"}']) {
    texts.set("outlap.setup-cars", junk);
    assert.equal(later.carOf("Wet"), undefined, junk);
  }

  let told: unknown[] = [];
  setups.onChange = (...all) => {
    told = all;
  };
  setups.setCurrent(mine, "tarn");
  assert.deepEqual(told, [mine, "tarn"]);
  assert.equal(setups.current, mine);
});
