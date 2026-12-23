// Tests for the car model and for fitting it to a spec.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BoxGeometry, Group, Mesh, Object3D, Vector3 } from "three";
import kartCv from "../../cars/kart-cv.json" with { type: "json" };
import kartEv from "../../cars/kart-ev.json" with { type: "json" };
import cv from "../../cars/reference-cv.json" with { type: "json" };
import ev from "../../cars/reference-ev.json" with { type: "json" };
import {
  fitModel,
  readModel,
  steeringWheelOf,
  turnSteeringWheel,
} from "../src/car.ts";
import { boxOf } from "../src/run.ts";
import type { CarSpec } from "../src/spec.ts";
import {
  BUTTONS,
  DIALS,
  LIGHTS,
  lightsFor,
  SCREEN,
} from "../src/steering-wheel.ts";

const spec = ev as CarSpec;
const near = (actual: number, wanted: number, within = 1e-6) =>
  assert.ok(Math.abs(actual - wanted) <= within, `${actual}, not ${wanted}`);

const file = readFileSync(
  new URL("../../assets/cars/outlap-one.glb", import.meta.url),
);
/** The description at the start of a GLB file. The shapes come after it. */
const model: {
  nodes: { name: string; mesh?: number; translation?: number[] }[];
  meshes: {
    primitives: { indices: number; attributes: { POSITION: number } }[];
  }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
} = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());

test("the model's wheels are where the default cars have theirs", () => {
  const { wheelbase, track_front, track_rear } = spec.chassis;
  const at = (name: string) => {
    const node = model.nodes.find((node) => node.name === name);
    assert.ok(node?.translation, name);
    return node.translation;
  };
  // glTF has x to the left, y up and z forward.
  const [fl, fr, rl, rr] = ["FL", "FR", "RL", "RR"].map((corner) =>
    at(`Wheel_${corner}`),
  ) as [number[], number[], number[], number[]];
  near((fl[0] ?? 0) - (fr[0] ?? 0), track_front);
  near((rl[0] ?? 0) - (rr[0] ?? 0), track_rear);
  near((fl[2] ?? 0) - (rl[2] ?? 0), wheelbase);
  for (const wheel of [fl, fr, rl, rr]) near(wheel[1] ?? 0, spec.tyres.radius);
  // Both default cars share the model, so they have to share its size.
  for (const key of ["wheelbase", "track_front", "track_rear"] as const) {
    assert.equal(cv.chassis[key], ev.chassis[key]);
  }
});

test("the model stays inside the box that hits cones", () => {
  const box = boxOf(spec);
  const middle = spec.chassis.wheelbase * (0.5 - spec.chassis.front_weight);
  const bodies = model.nodes.filter(({ name }) => name.startsWith("Body_"));
  assert.ok(bodies.length > 3);
  for (const { mesh } of bodies) {
    for (const { attributes } of model.meshes[mesh ?? -1]?.primitives ?? []) {
      const { min = [], max = [] } = model.accessors[attributes.POSITION] ?? {};
      assert.ok((max[0] ?? 9) <= box.side && (min[0] ?? -9) >= -box.side);
      assert.ok((max[2] ?? 9) + middle <= box.front + 0.01, `${max[2]}`);
      // The rear wing hangs over the back, higher up than a cone.
      assert.ok((min[2] ?? -9) + middle >= -box.back - 0.3, `${min[2]}`);
      assert.ok((min[1] ?? -9) > 0.02, "clear of the ground");
    }
  }
});

test("the model is light enough for a weak laptop", () => {
  const primitives = model.meshes.flatMap(({ primitives }) => primitives);
  const triangles = primitives.reduce(
    (sum, { indices }) => sum + (model.accessors[indices]?.count ?? 0) / 3,
    0,
  );
  assert.ok(triangles > 10_000 && triangles < 60_000, `${triangles}`);
  assert.ok(primitives.length <= 40, `${primitives.length} draw calls`);
  assert.ok(file.length < 1.5e6, `${file.length} bytes`);
});

/** A model in glTF's axes that isn't the size of any real car. */
function toyModel() {
  const car = new Group();
  const wheel = (name: string, x: number, z: number) => {
    const mesh = new Mesh(new BoxGeometry(0.1, 0.4, 0.4));
    mesh.name = name;
    mesh.position.set(x, 0.2, z);
    car.add(mesh);
  };
  wheel("Wheel_FL", 0.5, 3);
  wheel("Wheel_FR", -0.5, 3);
  wheel("Wheel_RL", 0.5, 1);
  wheel("Wheel_RR", -0.5, 1);
  const nose = new Object3D();
  nose.name = "Nose";
  nose.position.set(0.25, 0.3, 3);
  car.add(nose);
  return car;
}

const placeOf = (part: Object3D, x = 0, y = 0, z = 0) =>
  part.localToWorld(new Vector3(x, y, z));

test("a model is fitted to whatever the spec says", () => {
  const long = structuredClone(spec);
  Object.assign(long.chassis, {
    wheelbase: 2.4,
    track_front: 1.5,
    track_rear: 1.1,
    front_weight: 0.4,
  });
  Object.assign(long.tyres, { radius: 0.3, width: 0.25 });
  const { car, body, wheels } = fitModel(toyModel(), long);
  car.updateMatrixWorld(true);

  const front = 2.4 * 0.6;
  for (const [index, [x, y]] of [
    [front, 0.75],
    [front, -0.75],
    [front - 2.4, 0.55],
    [front - 2.4, -0.55],
  ].entries()) {
    const at = placeOf(wheels[index]?.spin as Object3D);
    near(at.x, x as number);
    near(at.y, y as number);
    near(at.z, 0.3);
  }
  // Level with the front axle and halfway to the left wheel, as in the model.
  const nose = body.getObjectByName("Nose") as Object3D;
  near(placeOf(nose).x, front);
  near(placeOf(nose).y, 0.25 * 1.3);
  // Every wheel has left the body, so that they don't lean with it.
  assert.equal(body.getObjectByName("Wheel_FL"), undefined);
});

test("the drivers keep their hands on the steering wheel, whichever way it turns", async () => {
  for (const [name, spec] of [
    ["outlap-one", ev],
    ["kart-electric", kartEv],
    ["kart-super", kartCv],
  ] as [string, CarSpec][]) {
    const glb = readFileSync(
      new URL(`../../assets/cars/${name}.glb`, import.meta.url),
    );
    const parts = fitModel(await readModel(new Uint8Array(glb).buffer), spec);
    const { car, arms, eyes, steeringWheel } = parts;
    assert.equal(arms.length, 2, name);
    for (const angle of [0, 1.8, -1.8]) {
      turnSteeringWheel(parts, angle);
      car.updateMatrixWorld(true);
      const [left, right] = arms.map(({ forearm, hand, length }) => {
        const at = placeOf(hand);
        const reached = placeOf(forearm, 0, 0, length);
        assert.ok(at.distanceTo(reached) < 0.005, `${name} at ${angle}`);
        return at;
      }) as [Vector3, Vector3];
      if (angle === 0) assert.ok(left.y > 0.1 && right.y < -0.1, name);
      // In a left turn the right hand comes over the top.
      else assert.ok((right.z - left.z) * angle > 0.1, `${name} at ${angle}`);
    }
    const [from, to] = [placeOf(eyes), placeOf(steeringWheel)];
    const ahead = to.x - from.x;
    assert.ok(ahead > 0.2 && ahead < 0.5, `${name}: ${ahead} m to the wheel`);
    assert.ok(from.z - to.z > 0.2 && from.z < 1, `${name}: eyes at ${from.z}`);
  }
});

test("a car without a driver gets a seat with a view, and a steering wheel", () => {
  const toy = toyModel();
  const cowl = new Mesh(new BoxGeometry(0.6, 0.8, 0.2));
  cowl.position.set(0, 0.4, 2.6);
  toy.add(cowl);
  const parts = fitModel(toy, spec);
  const seen = () => {
    parts.car.updateMatrixWorld(true);
    return placeOf(parts.eyes);
  };
  assert.ok(seen().z > 0.8, "over what is in front");
  assert.equal(parts.arms.length, 0);
  // The top of the wheel is along its y.
  const top = () => {
    parts.car.updateMatrixWorld(true);
    return placeOf(parts.steeringWheel, 0, 0.1);
  };
  near(top().y, 0);
  turnSteeringWheel(parts, 0.5);
  assert.ok(top().y > 0.04, "turns to the left");
});

test("a car that a player brings borrows the game's steering wheel, without hands", async () => {
  const wheel = steeringWheelOf(await readModel(new Uint8Array(file).buffer));
  assert.ok(wheel);
  assert.equal(wheel.getObjectByName("Hand_L"), undefined);
  const { steeringWheel } = fitModel(toyModel(), spec, wheel);
  assert.equal(steeringWheel.name, "Steering_Wheel");
  // The next car gets one too.
  assert.notEqual(
    fitModel(toyModel(), spec, wheel).steeringWheel,
    steeringWheel,
  );
});

test("nothing on the steering wheel is on top of anything else", () => {
  const round = [...BUTTONS, ...DIALS];
  round.forEach((a, i) => {
    for (const b of round.slice(i + 1)) {
      const apart = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(apart > a.radius + b.radius + 0.002, `${apart}`);
    }
    const [across, up] = [Math.abs(a.x - SCREEN.x), Math.abs(a.y - SCREEN.y)];
    assert.ok(
      across > SCREEN.width / 2 + a.radius || up > SCREEN.height / 2 + a.radius,
      `on the screen at ${a.x}, ${a.y}`,
    );
  });
});

test("the shift lights come on one after the other, and all at the limit", () => {
  assert.equal(lightsFor(0), 0);
  assert.equal(lightsFor(0.5), 0);
  assert.ok(lightsFor(0.75) > 4 && lightsFor(0.75) < 11);
  assert.equal(lightsFor(0.97), LIGHTS);
  assert.equal(lightsFor(1.3), LIGHTS);
});

test("wheels roll forwards and steer to the left", () => {
  const { car, wheels } = fitModel(toyModel(), spec);
  const [wheel] = wheels;
  assert.ok(wheel);
  const mesh = car.getObjectByName("Wheel_FL") as Mesh;
  // The top of the tyre, and its front. In the model those are y and z.
  wheel.spin.rotation.y = 0.2;
  car.updateMatrixWorld(true);
  const middle = placeOf(mesh);
  assert.ok(
    placeOf(mesh, 0, 0.2, 0).x > middle.x + 0.02,
    "the top goes forward",
  );
  wheel.spin.rotation.y = 0;
  wheel.steer.rotation.z = 0.2;
  car.updateMatrixWorld(true);
  assert.ok(
    placeOf(mesh, 0, 0, 0.2).y > middle.y + 0.02,
    "the front goes left",
  );
});

test("a model without all its wheels is turned down", () => {
  const model = toyModel();
  model.remove(model.getObjectByName("Wheel_RR") as Object3D);
  assert.throws(() => fitModel(model, spec), /no Wheel_RR/);
});

test("fitting a model leaves the original as it was", () => {
  const model = toyModel();
  fitModel(model, spec);
  const again = fitModel(model, spec);
  assert.equal(again.wheels.length, 4);
  assert.ok(model.getObjectByName("Wheel_FL"));
});
