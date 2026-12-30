// Tests for turning a player's GLB file into a car.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  Box3,
  BoxGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  SphereGeometry,
  Vector3,
} from "three";
import { fitModel, readModel } from "../src/car.ts";
import { detailsIn, resized, sizedLike } from "../src/car-store.ts";
import { findWheels, type Wheels, wheelsAt } from "../src/find-wheels.ts";
import {
  buildCar,
  CarFileError,
  checkFile,
  guessClass,
  guessWheelbase,
  isFitted,
  openFile,
  specFor,
  writeFile,
} from "../src/own-car.ts";
import {
  countTriangles,
  gather,
  sprinkle,
  thinOut,
  turnShapes,
} from "../src/shapes.ts";
import { usualFor } from "../src/stock-cars.ts";
import { checkSpec } from "../src/wasm/outlap_wasm.js";
import { KARTS, spec } from "./drive.ts";

const near = (actual: number, wanted: number, within: number, what = "") =>
  assert.ok(
    Math.abs(actual - wanted) <= within,
    `${what} ${actual}, not ${wanted}`,
  );

interface Rough {
  base: number;
  track: number;
  front: number;
  rear: number;
  width: number;
  /** Sides on each tyre. */
  sides: number;
}
const FORMULA = { base: 1.6, track: 1.2, front: 0.23, rear: 0.23, width: 0.2 };

/** A crude racing car in glTF's axes: z forward, x left and y up. */
function crude(options: Partial<Rough> = {}): Group {
  const { base, track, front, rear, width, sides } = {
    ...{ ...FORMULA, sides: 20 },
    ...options,
  };
  const car = new Group();
  const add = (
    shape: BoxGeometry | CylinderGeometry | SphereGeometry,
    at: [number, number, number],
    color = 0xcc2222,
  ) => {
    const mesh = new Mesh(shape, new MeshStandardMaterial({ color }));
    mesh.position.set(...at);
    car.add(mesh);
    return mesh;
  };
  add(new BoxGeometry(0.6, 0.35, base * 1.4), [0, 0.3, 0.1]);
  add(new BoxGeometry(track, 0.04, 0.4), [0, 0.08, base / 2 + 0.55]);
  add(new BoxGeometry(0.03, 0.3, 0.5), [track / 2, 0.2, base / 2 + 0.55]);
  add(new BoxGeometry(0.9, 0.05, 0.5), [0, 1.05, -base / 2 - 0.1]);
  add(new SphereGeometry(0.15, 16, 12), [0, 0.75, -0.2], 0xeecc22);
  for (const [z, radius] of [
    [base / 2, front],
    [-base / 2, rear],
  ] as const) {
    for (const side of [1, -1]) {
      const tyre = new CylinderGeometry(radius, radius, width, sides);
      add(tyre, [(side * track) / 2, radius, z], 0x111111).rotation.z =
        Math.PI / 2;
      const rim = new CylinderGeometry(radius * 0.6, radius * 0.6, width, 16);
      add(rim, [(side * track) / 2, radius, z], 0xaaaaaa).rotation.z =
        Math.PI / 2;
    }
  }
  return car;
}

/** Finds the wheels in a model the way the page does. */
function find(model: Object3D) {
  const patches = gather(model);
  const found = findWheels(sprinkle(patches, 30_000));
  return found && { ...found, patches: turnShapes(patches, found.turn) };
}

function hasWheels({ front, rear }: Wheels, scale: number, wanted = {}) {
  const car = { ...FORMULA, ...wanted };
  const close = 0.02 * car.base * scale;
  near(front.x - rear.x, car.base * scale, close, "wheelbase");
  near(front.radius, car.front * scale, close, "front radius");
  near(rear.radius, car.rear * scale, close, "rear radius");
  for (const { left, right, width } of [front, rear]) {
    near(left - right, car.track * scale, close, "track");
    near(width, car.width * scale, 2 * close, "tyre width");
  }
}

test("the wheels are found whichever way a file is drawn", () => {
  const ways: Record<string, [number, Matrix4]> = {
    "as glTF asks": [1, new Matrix4()],
    "in millimetres, with z up": [
      1000,
      new Matrix4()
        .makeScale(1000, 1000, 1000)
        .multiply(new Matrix4().makeRotationX(Math.PI / 2)),
    ],
    "facing backwards": [1, new Matrix4().makeRotationY(Math.PI)],
    "facing sideways, a long way off": [
      1,
      new Matrix4()
        .makeTranslation(70, -30, 20)
        .multiply(new Matrix4().makeRotationY(Math.PI / 2)),
    ],
    "upside down": [1, new Matrix4().makeRotationZ(Math.PI)],
    "standing on its nose, in inches": [
      1 / 0.0254,
      new Matrix4()
        .makeScale(1 / 0.0254, 1 / 0.0254, 1 / 0.0254)
        .multiply(new Matrix4().makeRotationX(Math.PI / 2)),
    ],
  };
  for (const [way, [scale, matrix]] of Object.entries(ways)) {
    const model = crude();
    model.applyMatrix4(matrix);
    const found = find(model);
    assert.ok(found, way);
    hasWheels(found.wheels, scale);
    // The front wing is ahead of the wheels, and the rear wing is on top.
    const [low, high] = [new Vector3(), new Vector3()];
    const box = new Box3().setFromArray(
      found.patches.flatMap(({ positions }) => [...positions]),
    );
    low.copy(box.min);
    high.copy(box.max);
    const { front, rear } = found.wheels;
    assert.ok(high.x - front.x > (rear.x - low.x) * 1.3, `${way}: nose first`);
    assert.ok(high.z - front.z > 0.6 * scale, `${way}: right way up`);
  }
});

test("the wheels are found on other shapes of car", () => {
  const cars: Record<string, Partial<Rough>> = {
    "tyres with 10 flat sides": { sides: 10 },
    "very round tyres": { sides: 200 },
    "bigger rear tyres": { front: 0.23, rear: 0.28 },
    "a kart": { base: 1.05, track: 1.1, front: 0.13, rear: 0.14, width: 0.17 },
    "a long car": { base: 2.8, track: 1.6, front: 0.33, rear: 0.34 },
  };
  for (const [name, options] of Object.entries(cars)) {
    const found = find(crude(options));
    assert.ok(found, name);
    hasWheels(found.wheels, 1, options);
  }
  // Something hangs lower than the tyres.
  const low = crude();
  const skirt = new Mesh(new BoxGeometry(0.5, 0.05, 0.8));
  skirt.position.y = -0.01;
  low.add(skirt);
  const found = find(low);
  assert.ok(found);
  hasWheels(found.wheels, 1);
});

test("nothing is taken for a car that isn't one", () => {
  const box = new Group().add(new Mesh(new BoxGeometry(1, 1, 3)));
  assert.equal(find(box), undefined);
  const ball = new Group().add(new Mesh(new SphereGeometry(1, 40, 30)));
  assert.equal(find(ball), undefined);
});

test("a click anywhere on a wheel finds it, and elsewhere nothing", () => {
  // Its front wheel has its middle at 0.8, 0.23.
  const dots = sprinkle(gather(crude()), 30_000);
  for (const [x, z] of [
    [0.8, 0.23],
    [0.86, 0.19],
    [0.62, 0.23],
    [0.8, 0.42],
    [0.93, 0.36],
  ] as const) {
    const wheel = wheelsAt(dots, { x, z });
    assert.ok(wheel, `at ${x}, ${z}`);
    near(wheel.x, 0.8, 0.01);
    near(wheel.z, 0.23, 0.01);
    near(wheel.radius, 0.23, 0.01);
    near(wheel.left - wheel.right, 1.2, 0.03);
  }
  assert.equal(wheelsAt(dots, { x: 0, z: 0.4 }), undefined);
  assert.equal(wheelsAt(dots, { x: 1.4, z: 0.1 }), undefined);
});

test("the finished car has its wheels where the physics has them", () => {
  const model = crude({ rear: 0.25 });
  model.applyMatrix4(new Matrix4().makeScale(1000, 1000, 1000));
  const found = find(model);
  assert.ok(found);
  const wheelbase = guessWheelbase(found.wheels, 1.55);
  near(wheelbase, 1.6, 0.01);
  const answers = { name: "Mine", wheelbase: 1.6, mass: 270 };
  const mine = specFor(found.wheels, answers, spec);
  assert.equal(checkSpec(JSON.stringify(mine)), undefined);
  near(mine.chassis.track_front, 1.2, 0.02);
  near(mine.tyres.radius, 0.24, 0.005);
  assert.equal(mine.chassis.mass, 270);

  const car = buildCar(found.patches, found.wheels, 1.6);
  assert.ok(isFitted(car, mine));
  const total = countTriangles(gather(model));
  assert.equal(countTriangles(gather(car)), total, "no triangle is lost");
  for (const name of ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"]) {
    const wheel = car.getObjectByName(name) as Object3D;
    // A tyre with 20 sides, a rim with 16, and both ends of each.
    assert.equal(countTriangles(gather(wheel)), 4 * 20 + 4 * 16, name);
  }
  const { wheels } = fitModel(car, mine);
  near(wheels[0]?.steer.position.y ?? 0, mine.chassis.track_front / 2, 1e-6);
  const size = new Box3()
    .setFromObject(car.getObjectByName("Body") as Object3D)
    .getSize(new Vector3());
  near(size.y, 1.015, 0.02, "height");
});

test("a kart of any likely size and weight is let in", () => {
  for (const { chassis, ...kart } of KARTS) {
    for (const [mass, wheelbase] of [
      [75, 0.9],
      [155, 1.05],
      [200, 1.4],
      [250, 1.25],
    ] as const) {
      const size = { mass, wheelbase, track_front: 1.1, track_rear: 1.1 };
      const mine = { ...kart, chassis: resized(chassis, size) };
      assert.equal(checkSpec(JSON.stringify(mine)), undefined, `${mass} kg`);
    }
    // The size it already is leaves it as hard to turn as it was.
    assert.deepEqual(resized(chassis, chassis), chassis);
  }
});

test("a model as big as a road car is taken for one, and set up like one", () => {
  const sizes: [ReturnType<typeof guessClass>, Partial<Rough>][] = [
    ["formula", { base: 1.525 }],
    ["formula", { base: 1.75, front: 0.26, rear: 0.26 }],
    ["kart", { base: 1.05, track: 1.1, front: 0.13, rear: 0.14 }],
    ["road", { base: 2.4, track: 1.5, front: 0.3, rear: 0.3 }],
    // From a very small one to a very long one.
    ["road", { base: 1.87, track: 1.35, front: 0.28, rear: 0.28 }],
    ["road", { base: 3.2, track: 1.7, front: 0.36, rear: 0.37, width: 0.3 }],
  ];
  for (const [kind, size] of sizes) {
    const found = find(crude(size));
    assert.ok(found, `${kind} of ${size.base} m`);
    const wheelbase = guessWheelbase(found.wheels, 1.55);
    assert.equal(guessClass(found.wheels, wheelbase), kind, `${size.base} m`);
    // The heaviest that anyone would drive on a track, and the lightest.
    for (const mass of kind === "road" ? [650, 1300, 1950] : []) {
      const usual = usualFor(kind).cv;
      const answers = { name: "Mine", wheelbase, mass };
      const mine = specFor(found.wheels, answers, usual);
      assert.equal(checkSpec(JSON.stringify(mine)), undefined, `${mass} kg`);
      assert.equal(mine.class, "road");
      assert.equal(mine.chassis.wheelbase, wheelbase);
      near(mine.tyres.radius, size.front ?? 0, 0.01, "tyre radius");
      assert.deepEqual(mine.nitro, usual.nitro);
      assert.deepEqual(mine.powertrain, usual.powertrain);
      // A reset gives it back at its own size.
      const again = sizedLike(usual, {
        id: "",
        name: "Mine",
        made: mine,
        spec,
      });
      assert.deepEqual(again, { ...mine, name: "Mine (engine)" });
    }
  }
});

test("a heavy model is thinned out without losing its shape", async () => {
  const model = crude({ sides: 4000 });
  const ball = new Mesh(new SphereGeometry(0.3, 300, 200));
  ball.position.y = 0.6;
  model.add(ball);
  const whole = gather(model);
  assert.ok(countTriangles(whole) > 150_000);
  const thin = await thinOut(whole, 20_000);
  assert.ok(countTriangles(thin) <= 21_000, `${countTriangles(thin)}`);
  const found = findWheels(sprinkle(thin, 30_000));
  assert.ok(found);
  hasWheels(found.wheels, 1);
  for (const { normals } of thin) {
    for (let i = 0; i < normals.length; i += 3) {
      const [x = 0, y = 0, z = 0] = normals.subarray(i, i + 3);
      near(Math.hypot(x, y, z), 1, 0.01, "every corner faces somewhere");
    }
  }
});

/** A GLB with only its description in it, or with more than one. */
function glb(
  header: object | string,
  version = 2,
  ...more: object[]
): ArrayBuffer {
  const texts = [header, ...more].map((part) => {
    const text = typeof part === "string" ? part : JSON.stringify(part);
    return new TextEncoder().encode(
      text.padEnd(4 * Math.ceil(text.length / 4)),
    );
  });
  const size = texts.reduce((sum, { length }) => sum + 8 + length, 12);
  const file = new ArrayBuffer(size);
  const view = new DataView(file);
  const write = (at: number, ...values: number[]) =>
    values.forEach((value, i) => {
      view.setUint32(at + 4 * i, value, true);
    });
  write(0, 0x46546c67, version, size);
  let at = 12;
  for (const text of texts) {
    write(at, text.length, 0x4e4f534a);
    new Uint8Array(file, at + 8).set(text);
    at += 8 + text.length;
  }
  return file;
}

test("a file that can't be used says why before it is opened", () => {
  const shapes = (count: number) => ({
    scenes: [{ nodes: [0, 1] }],
    nodes: [{ mesh: 0 }, { mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ count }],
  });
  assert.ok(checkFile("car.glb", glb(shapes(300))));
  const refused: [RegExp, string, ArrayBuffer][] = [
    [/other files/, "car.gltf", new TextEncoder().encode("{ }").buffer],
    [/isn't a GLB/, "car.step", new ArrayBuffer(500)],
    [/isn't a GLB/, "car.glb", new ArrayBuffer(0)],
    [/old version/, "car.glb", glb(shapes(300), 1)],
    [/damaged/, "car.glb", glb("{ not json")],
    [/no shapes/, "car.glb", glb({})],
    [/18.0 million/, "car.glb", glb(shapes(27_000_000))],
    [
      /compress/,
      "car.glb",
      glb({
        ...shapes(300),
        extensionsRequired: ["KHR_draco_mesh_compression"],
      }),
    ],
    [
      /other files/,
      "car.glb",
      glb({ ...shapes(300), images: [{ uri: "https://example.com/a.png" }] }),
    ],
    [
      /damaged/,
      "car.glb",
      glb({ ...shapes(300), nodes: [{ mesh: 0, children: [0] }, { mesh: 0 }] }),
    ],
    // The loader would go by the second one, which nobody has checked.
    [
      /damaged/,
      "car.glb",
      glb(shapes(300), 2, {
        ...shapes(300),
        buffers: [{ uri: "https://example.com/a.bin" }],
      }),
    ],
    [/damaged/, "car.glb", glb(shapes(300)).slice(0, -8)],
    [
      /million/,
      "car.glb",
      glb({ ...shapes(300), accessors: [{ count: 300 }, { count: 4e9 }] }),
    ],
    // A few triangles, copied a million times.
    [
      /100.0 million/,
      "car.glb",
      glb({
        ...shapes(300),
        accessors: [{ count: 300 }, { count: 1e6 }],
        scenes: [{ nodes: [0] }],
        nodes: [
          {
            mesh: 0,
            extensions: {
              EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 1 } },
            },
          },
        ],
      }),
    ],
    // Many corners behind few triangles.
    [
      /million/,
      "car.glb",
      glb({
        ...shapes(300),
        accessors: [{ count: 1.7e7 }, { count: 300 }],
        meshes: [{ primitives: [{ indices: 1, attributes: { POSITION: 0 } }] }],
      }),
    ],
  ];
  for (const [why, name, file] of refused) {
    assert.throws(
      () => checkFile(name, file),
      (error) => error instanceof CarFileError && why.test(error.message),
      `${name}: ${why}`,
    );
  }
});

test("nothing in a car file is fetched from anywhere else", async () => {
  const asked: string[] = [];
  const { fetch } = globalThis;
  globalThis.fetch = async (url) => {
    asked.push(url instanceof Request ? url.url : String(url));
    return new Response(new ArrayBuffer(36));
  };
  try {
    const header = {
      asset: { version: "2.0" },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [
        { count: 3, bufferView: 0, componentType: 5126, type: "VEC3" },
      ],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      buffers: [{ byteLength: 36, uri: "https://example.com/a.bin" }],
    };
    // Past the check as well, in case it ever misses something.
    await assert.rejects(readModel(glb(header)));
    assert.deepEqual(asked, []);
  } finally {
    globalThis.fetch = fetch;
  }
});

test("the game's own car counts as fitted, and a rough one doesn't", async () => {
  const file = readFileSync(
    new URL("../../assets/cars/outlap-one.glb", import.meta.url),
  );
  const bytes = new Uint8Array(file).buffer;
  checkFile("outlap-one.glb", bytes);
  assert.ok(isFitted(await openFile(bytes), spec));
  assert.ok(!isFitted(crude(), spec));
  const hollow = new Group();
  for (const name of ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"]) {
    hollow.add(Object.assign(new Group(), { name }));
  }
  assert.ok(!isFitted(hollow, spec), "nothing but names");
});

// GLTFExporter puts its file together with this, and Node doesn't have it.
class FileReader {
  result: ArrayBuffer | undefined;
  onloadend: (() => void) | undefined;
  async readAsArrayBuffer(blob: Blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
}

test("a saved car file brings back the car and how it was set up", async () => {
  Object.assign(globalThis, { FileReader });
  const isValid = (value: unknown) =>
    checkSpec(JSON.stringify(value) ?? "") === undefined;
  const found = find(crude());
  assert.ok(found);
  const answers = { name: "Mine", wheelbase: 1.6, mass: 270 };
  const made = specFor(found.wheels, answers, spec);
  const tuned = { ...made, chassis: { ...made.chassis, mass: 255 } };
  const car = { name: "Mine", made, spec: tuned };
  const file = await writeFile(buildCar(found.patches, found.wheels, 1.6), car);

  checkFile("mine.glb", file);
  const model = await openFile(file);
  assert.deepEqual(detailsIn(model, isValid), car);
  assert.ok(isFitted(model, tuned));
  // Its defaults have its own measurements, whatever drives it.
  const usual = sizedLike(spec, { id: "", ...car });
  assert.equal(usual.chassis.mass, 270);
  assert.equal(usual.tyres.radius, made.tyres.radius);
  assert.ok(isValid(usual));

  // Nonsense in a file is not taken for a car.
  model.traverse((part) => {
    part.userData = {};
  });
  model.userData = { outlap: { name: "Bad", made, spec: { chassis: {} } } };
  assert.equal(detailsIn(model, isValid), undefined);
});
