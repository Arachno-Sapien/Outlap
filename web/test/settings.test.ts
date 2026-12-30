import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Draft } from "../src/draft.ts";
import { FIELDS, readPath, withPath } from "../src/fields.ts";
import type { Store } from "../src/saved-list.ts";
import { Setups } from "../src/setups.ts";
import type { CarSpec, SpecError } from "../src/spec.ts";
import { checkSpec, initSync } from "../src/wasm/outlap_wasm.js";

const file = (relative: string) =>
  readFileSync(new URL(relative, import.meta.url));

initSync({ module: file("../src/wasm/outlap_wasm_bg.wasm") });

const load = (name: string): CarSpec =>
  JSON.parse(file(`../../cars/${name}.json`).toString());
const ev = load("reference-ev");
const cv = load("reference-cv");

const isValid = (spec: unknown) => checkSpec(JSON.stringify(spec)) == null;
const check = (spec: CarSpec): SpecError | undefined => {
  const error = checkSpec(JSON.stringify(spec));
  return error === undefined ? undefined : JSON.parse(error);
};
const draftOf = (spec: CarSpec) => new Draft(spec, { ev, cv }, check);

function field(path: string) {
  const found = FIELDS.find((field) => field.path === path);
  assert.ok(found, `no field for ${path}`);
  return found;
}

/** Paths of every value in a spec: "chassis.mass", "powertrain.type" and so on. */
function paths(value: object, prefix = ""): string[] {
  return Object.entries(value).flatMap(([key, inner]) =>
    typeof inner === "object" && !Array.isArray(inner)
      ? paths(inner, `${prefix}${key}.`)
      : [prefix + key],
  );
}

function memoryStore(): Store & { texts: Map<string, string> } {
  const texts = new Map<string, string>();
  return {
    texts,
    getItem: (key) => texts.get(key) ?? null,
    setItem: (key, text) => texts.set(key, text),
  };
}

test("the page loads the settings", () => {
  // Without this line everything still builds, into a page that does nothing.
  assert.match(file("../index.html").toString(), /src="\/src\/main\.ts"/);
});

test("every value in both reference cars can be adjusted", () => {
  const adjustable = new Set(FIELDS.map((field) => field.path));
  const missing = [...paths(ev), ...paths(cv)].filter(
    (path) => !adjustable.has(path) && path !== "version",
  );
  assert.deepEqual(missing, []);
  assert.ok(
    adjustable.has("chassis.yaw_inertia"),
    "optional, so not in either",
  );
});

test("showing a value and reading it back gives a car that is still valid", () => {
  for (const car of [ev, cv]) {
    let copy = car;
    for (const { path, format, parse } of FIELDS) {
      const value = readPath(car, path);
      if (value !== undefined)
        copy = withPath(copy, path, parse(format(value)));
    }
    assert.equal(checkSpec(JSON.stringify(copy)), undefined);
  }
});

test("values are shown in familiar units and stored in SI", () => {
  assert.equal(field("chassis.front_weight").format(0.45), "45");
  assert.equal(field("chassis.front_weight").parse("45"), 0.45);
  assert.equal(field("powertrain.power_limit").format(80000), "80");
  assert.equal(field("steering.max_angle").format(0.5), "28.65");
  const radians = field("steering.max_angle").parse("30") as number;
  assert.ok(Math.abs(radians - Math.PI / 6) < 1e-12);
});

test("torque curves are typed as lines of rpm and torque", () => {
  const curve = field("powertrain.torque_curve");
  assert.equal(curve.format([[0, 220]]), "0  220");
  const points = curve.parse("0 220\n\n 6000,\t180 \n") as number[][];
  assert.equal(points.length, 2);
  assert.deepEqual(points[0], [0, 220]);
  assert.deepEqual(points[1], [628.32, 180], "to a hundredth of a rad/s");
  assert.throws(() => curve.parse("0 220\n6000"), /Line 2/);
  assert.throws(() => curve.parse("0 lots"), /Line 1/);
  assert.throws(() => curve.parse("0 220\n6000,"), /Line 2/);
});

test("gear ratios are a list, and blanks are refused where a value is needed", () => {
  assert.deepEqual(
    field("powertrain.gear_ratios").parse("2.75, 2 1.5"),
    [2.75, 2, 1.5],
  );
  assert.throws(() => field("powertrain.gear_ratios").parse("2.75, x"));
  assert.throws(() => field("chassis.mass").parse(""));
  assert.equal(field("chassis.yaw_inertia").parse(""), undefined);
});

test("changing a value leaves the original spec alone", () => {
  const heavier = withPath(ev, "chassis.mass", 330);
  assert.equal(readPath(heavier, "chassis.mass"), 330);
  assert.equal(readPath(ev, "chassis.mass"), 300);
  const removed = withPath(ev, "chassis.yaw_inertia", undefined);
  assert.equal(JSON.stringify(removed), JSON.stringify(ev));
});

test("setups are still there after a reload", () => {
  const store = memoryStore();
  const mine = withPath(withPath(ev, "name", "Mine"), "chassis.mass", 280);

  const first = new Setups(store, ev, isValid);
  assert.deepEqual(first.current, ev, "starts as the recommended car");
  assert.ok(first.save(mine));
  assert.ok(first.setCurrent(cv));

  const second = new Setups(store, ev, isValid);
  assert.deepEqual(second.saved, [mine]);
  assert.deepEqual(second.current, cv);
});

test("saving a name again replaces it, and removing takes only that one", () => {
  const setups = new Setups(memoryStore(), ev, isValid);
  const named = (name: string, mass: number) =>
    withPath(withPath(ev, "name", name), "chassis.mass", mass);
  setups.save(named("A", 250));
  setups.save(named("B", 260));
  setups.save(named("A", 270));
  assert.deepEqual(
    setups.saved.map((spec) => [spec.name, readPath(spec, "chassis.mass")]),
    [
      ["A", 270],
      ["B", 260],
    ],
  );
  setups.remove("A");
  assert.deepEqual(
    setups.saved.map((spec) => spec.name),
    ["B"],
  );
});

test("two open tabs don't lose each other's setups", () => {
  const store = memoryStore();
  const [a, b] = [
    new Setups(store, ev, isValid),
    new Setups(store, ev, isValid),
  ];
  a.save(withPath(ev, "name", "Wet"));
  b.setCurrent(withPath(ev, "chassis.mass", 290));
  b.save(withPath(ev, "name", "Dry"));
  a.remove("Nothing");
  const names = new Setups(store, ev, isValid).saved.map((spec) => spec.name);
  assert.deepEqual(names, ["Wet", "Dry"]);
});

test("a setup that cannot be read is skipped but never thrown away", () => {
  const store = memoryStore();
  const good = withPath(ev, "name", "Good");
  const fromTheFuture = { version: 2, name: "Newer" };
  store.setItem(
    "outlap.setups",
    JSON.stringify({ saved: [fromTheFuture, good] }),
  );
  store.setItem("outlap.current", JSON.stringify({ nonsense: true }));

  const setups = new Setups(store, ev, isValid);
  assert.deepEqual(setups.current, ev);
  assert.deepEqual(setups.saved, [good]);
  assert.equal(setups.unreadable.length, 1);

  setups.save(withPath(ev, "name", "Another"));
  assert.match(store.getItem("outlap.setups") ?? "", /Newer/);
});

test("broken or blocked storage does not stop the page from working", () => {
  const broken = memoryStore();
  broken.setItem("outlap.setups", "{not json");
  broken.setItem("outlap.current", "{not json");
  assert.deepEqual(new Setups(broken, ev, isValid).current, ev);

  const blocked: Store = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
  const setups = new Setups(blocked, ev, isValid);
  assert.equal(setups.save(cv), false, "says that it was not saved");
  setups.save(withPath(ev, "name", "Second"));
  assert.equal(setups.saved.length, 2, "but keeps them until the page closes");
});

test("a bad value is held back without stopping the others", () => {
  const draft = draftOf(ev);
  draft.edit("chassis.mass", "10");
  draft.edit("brakes.front_bias", "60");
  assert.equal(readPath(draft.spec, "brakes.front_bias"), 0.6);
  assert.equal(
    readPath(draft.spec, "chassis.mass"),
    300,
    "the last good value",
  );
  assert.deepEqual(
    [...draft.problems],
    [["chassis.mass", "Must be from 50 to 2000 kg."]],
  );
  assert.equal(draft.text("chassis.mass"), "10", "still shown as typed");
  assert.ok(isValid(draft.spec));

  draft.edit("chassis.mass", "320");
  assert.equal(draft.problems.size, 0);
  assert.equal(readPath(draft.spec, "chassis.mass"), 320);
});

test("values that only work together can be typed one after the other", () => {
  // The yaw inertia allowed depends on the mass.
  const draft = draftOf(ev);
  draft.edit("chassis.yaw_inertia", "700");
  assert.match(
    draft.problems.get("chassis.yaw_inertia") ?? "",
    /^Must be from/,
  );
  draft.edit("chassis.mass", "1500");
  assert.equal(draft.problems.size, 0);
  assert.equal(readPath(draft.spec, "chassis.yaw_inertia"), 700);

  // Going back to a light car would make 700 impossible, so it says so.
  draft.edit("chassis.mass", "300");
  assert.match(draft.problems.get("chassis.mass") ?? "", /yaw inertia/i);
  assert.equal(readPath(draft.spec, "chassis.mass"), 1500);
  draft.edit("chassis.yaw_inertia", "");
  assert.equal(readPath(draft.spec, "chassis.mass"), 300);
});

test("typing a default back in really is the default again", () => {
  for (const car of [ev, cv]) {
    const draft = draftOf(car);
    for (const { path } of FIELDS) {
      const isShown =
        path === "chassis.yaw_inertia" || readPath(car, path) !== undefined;
      if (!isShown || path === "powertrain.type") continue;
      const shown = draft.text(path);
      draft.edit(path, `${shown}1`);
      assert.ok(draft.isChanged(path), path);
      draft.edit(path, shown);
      assert.equal(draft.isChanged(path), false, path);
    }
    assert.equal(JSON.stringify(draft.spec), JSON.stringify(car));
  }
});

test("adding a point to a torque curve leaves the other points alone", () => {
  const draft = draftOf(ev);
  draft.edit("powertrain.torque_curve", "0 220\n3000 221\n5500 220\n6500 180");
  const points = readPath(draft.spec, "powertrain.torque_curve") as number[][];
  assert.deepEqual(
    [points[0], points[2], points[3]],
    [
      [0, 220],
      [575.96, 220],
      [680.68, 180],
    ],
  );
});

test("switching powertrain and back keeps the values typed for each", () => {
  const draft = draftOf(ev);
  draft.edit("powertrain.gear_ratio", "4.2");
  draft.edit("chassis.mass", "10");
  draft.edit("powertrain.type", "cv");
  assert.deepEqual(draft.spec.powertrain, cv.powertrain);
  assert.equal(draft.text("chassis.mass"), "10", "not forgotten by the switch");
  draft.edit("powertrain.final_drive", "8");
  draft.edit("powertrain.type", "ev");
  assert.equal(readPath(draft.spec, "powertrain.gear_ratio"), 4.2);
  draft.edit("powertrain.type", "cv");
  assert.equal(readPath(draft.spec, "powertrain.final_drive"), 8);
});

const road = load("road-perigee");
const roadDraft = (spec = road) =>
  new Draft(spec, { ev: road, cv: road }, check);
const NITRO = ["nitro", "nitro.boost", "nitro.duration"];
const REVERSE = "powertrain.reverse_ratio";

test("every value in the road cars can be adjusted, and put back", () => {
  const adjustable = new Set(FIELDS.map((field) => field.path));
  for (const name of ["road-tarn", "road-bulwark", "road-perigee"]) {
    const car = load(name);
    for (const path of paths(car)) {
      assert.ok(adjustable.has(path) || path === "version", path);
    }
    const draft = new Draft(car, { ev: car, cv: car }, check);
    for (const { path, control } of FIELDS) {
      if (typeof control === "object" || !draft.isUsed(path)) continue;
      const before = draft.text(path);
      draft.edit(path, `${before}1`);
      assert.ok(draft.isChanged(path), path);
      draft.edit(path, before);
      assert.equal(draft.isChanged(path), false, path);
    }
    assert.equal(JSON.stringify(draft.spec), JSON.stringify(car));
  }
});

test("nitro is shown in percent and seconds", () => {
  assert.equal(field("nitro.boost").format(0.35), "35");
  assert.equal(field("nitro.boost").parse("40"), 0.4);
  assert.equal(field("nitro.duration").format(5), "5");
  const draft = roadDraft();
  draft.edit("nitro.boost", "900");
  assert.equal(draft.problems.get("nitro.boost"), "Must be from 0 to 200%.");
  draft.edit("nitro.duration", "0");
  assert.equal(
    draft.problems.get("nitro.duration"),
    "Must be from 0.5 to 60 s.",
  );
  assert.deepEqual(draft.spec.nitro, road.nitro);
});

test("nitro and reverse can be taken out of a road car and put back in", () => {
  const draft = roadDraft();
  assert.equal(draft.text("nitro"), "fitted");
  draft.edit("nitro.boost", "50");
  assert.ok(draft.isChanged("nitro.boost"));
  assert.ok(!draft.isChanged("nitro"), "it still has nitro");
  draft.edit("nitro.duration", "lots");
  assert.equal(draft.problems.size, 1);

  draft.edit("nitro", "");
  assert.ok(!("nitro" in draft.spec));
  assert.ok(draft.isChanged("nitro"));
  assert.equal(draft.text("nitro"), "");
  assert.deepEqual(
    NITRO.map((path) => draft.isUsed(path)),
    [true, false, false],
  );
  assert.equal(draft.problems.size, 0, "nothing hidden is left to put right");
  assert.ok(isValid(draft.spec));

  draft.edit(REVERSE, "");
  assert.ok(!("reverse_ratio" in draft.spec.powertrain));
  assert.ok(draft.isUsed(REVERSE), "or it could never be put back");
  assert.ok(isValid(draft.spec));

  draft.edit("nitro", "fitted");
  draft.edit(
    REVERSE,
    draft.recommended.powertrain.reverse_ratio?.toString() ?? "",
  );
  assert.deepEqual(draft.spec, road);
  assert.ok(NITRO.every((path) => draft.isUsed(path)));

  // A car that never had any gets a usual amount.
  const { nitro: _, ...plain } = road;
  const bare = new Draft(plain, { ev: plain, cv: plain }, check);
  assert.ok(!bare.isChanged("nitro") && !bare.isUsed("nitro.boost"));
  bare.edit("nitro", "fitted");
  assert.ok(bare.isChanged("nitro") && isValid(bare.spec));
  assert.ok((bare.spec.nitro?.boost ?? 0) > 0);
});

test("formula cars and karts aren't offered nitro or reverse", () => {
  for (const name of ["reference-ev", "reference-cv", "kart-ev", "kart-cv"]) {
    const car = load(name);
    const draft = new Draft(car, { ev: car, cv: car }, check);
    for (const path of [REVERSE, ...NITRO]) {
      assert.ok(!draft.isUsed(path), `${path} in ${name}`);
    }
  }
  // One that has it all the same, from a link, can be rid of it.
  const odd = new Draft(
    { ...ev, nitro: { boost: 1, duration: 9 } },
    { ev, cv },
    check,
  );
  assert.ok(isValid(odd.spec) && odd.isUsed("nitro"));
  odd.edit("nitro", "");
  assert.deepEqual(odd.spec, ev);
  assert.ok(!odd.isUsed("nitro"));
});

test("a car that becomes a road car gets an engine, and can go back", () => {
  const draft = draftOf(ev);
  draft.edit("powertrain.gear_ratio", "4.2");
  assert.ok(draft.isUsed("powertrain.type"));
  draft.edit("class", "road");
  assert.equal(draft.spec.class, "road");
  assert.equal(draft.spec.powertrain.type, "cv");
  assert.ok(!draft.isUsed("powertrain.type"), "nothing to choose from");
  assert.ok([REVERSE, "nitro"].every((path) => draft.isUsed(path)));
  assert.ok(isValid(draft.spec));
  // Half-typed, and out of sight once it is a formula car again.
  draft.edit(REVERSE, "3,1");
  assert.equal(draft.problems.size, 1);
  draft.edit("class", "formula");
  assert.equal(draft.problems.size, 0);
  draft.edit("powertrain.type", "ev");
  assert.deepEqual(draft.spec, withPath(ev, "powertrain.gear_ratio", 4.2));
});
