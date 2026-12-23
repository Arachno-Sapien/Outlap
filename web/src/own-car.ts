// A player's own car: from their GLB file to a model the game can drive.
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { WHEELS } from "./car.ts";
import type { Axle, Wheels } from "./find-wheels.ts";
import { type Patch, pick } from "./shapes.ts";
import type { CarSpec } from "./spec.ts";

/** Something about a file that the player can put right. */
export class CarFileError extends Error {}

/** Most of a CAD export is triangles that nobody will see. */
export const BIGGEST_FILE = 200_000_000;
export const MOST_TRIANGLES = 6_000_000;
/** What a weak graphics chip can still draw quickly. */
export const DRAWN_TRIANGLES = 120_000;

interface Header {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: { mesh?: number; children?: number[] }[];
  meshes?: {
    primitives: { indices?: number; attributes: { POSITION?: number } }[];
  }[];
  accessors?: { count: number }[];
  buffers?: { uri?: string }[];
  images?: { uri?: string }[];
  extensionsRequired?: string[];
}

/** Compressed files need decoders that the game doesn't carry. */
const COMPRESSED = [
  "KHR_draco_mesh_compression",
  "EXT_meshopt_compression",
  "KHR_meshopt_compression",
  "KHR_texture_basisu",
];

const isLocal = ({ uri }: { uri?: string }) =>
  uri === undefined || uri.startsWith("data:");

/** Looks through a file before anything in it is opened. */
export function checkFile(name: string, file: ArrayBuffer): Header {
  const view = new DataView(file);
  const isGlb = file.byteLength >= 20 && view.getUint32(0, true) === 0x46546c67;
  if (!isGlb) {
    throw new CarFileError(
      /\.gltf$/i.test(name)
        ? "This is a .gltf file, which leaves its shapes in other files. Export it as one .glb file."
        : "This isn't a GLB file. In your CAD program, export or save the car as .glb.",
    );
  }
  if (view.getUint32(4, true) !== 2) {
    throw new CarFileError(
      "This GLB is an old version. Export it as glTF 2.0.",
    );
  }
  let header: Header;
  try {
    const length = view.getUint32(12, true);
    const text = new TextDecoder().decode(new Uint8Array(file, 20, length));
    header = JSON.parse(text);
  } catch {
    throw new CarFileError("This file is damaged. Try exporting it again.");
  }
  if (COMPRESSED.some((name) => header.extensionsRequired?.includes(name))) {
    throw new CarFileError(
      "This file is compressed. Export it again with compression turned off.",
    );
  }
  // Opening it must not fetch anything from somewhere else.
  if (![...(header.buffers ?? []), ...(header.images ?? [])].every(isLocal)) {
    throw new CarFileError(
      "Part of this car is kept in other files. Export it as one .glb file.",
    );
  }
  const triangles = trianglesIn(header);
  if (triangles === 0)
    throw new CarFileError("There are no shapes in this file.");
  if (triangles > MOST_TRIANGLES) {
    const millions = (triangles / 1e6).toFixed(1);
    throw new CarFileError(
      `This car has ${millions} million triangles, and the most that can be loaded is ${MOST_TRIANGLES / 1e6} million. Leave out the parts inside it, or export with less detail.`,
    );
  }
  return header;
}

function trianglesIn({ scene = 0, scenes, nodes, meshes, accessors }: Header) {
  const each = (meshes ?? []).map(({ primitives }) =>
    primitives.reduce((sum, { indices, attributes }) => {
      const from = indices ?? attributes.POSITION ?? -1;
      return sum + Math.floor((accessors?.[from]?.count ?? 0) / 3);
    }, 0),
  );
  let sum = 0;
  const seen = new Set<number>();
  const waiting = [...(scenes?.[scene]?.nodes ?? [])];
  while (waiting.length > 0) {
    const index = waiting.pop() as number;
    // Each part has one place in the tree, so twice means a damaged file.
    if (seen.has(index)) throw new CarFileError("This file is damaged.");
    seen.add(index);
    const { mesh, children } = nodes?.[index] ?? {};
    sum += each[mesh ?? -1] ?? 0;
    waiting.push(...(children ?? []));
  }
  return sum;
}

export async function openFile(file: ArrayBuffer): Promise<Object3D> {
  try {
    return (await new GLTFLoader().parseAsync(file, "")).scene;
  } catch (error) {
    console.warn("The car file didn't open.", error);
    throw new CarFileError("This file can't be read. Try exporting it again.");
  }
}

/** Whether a model already has its wheels as parts with the right names. */
export const isFitted = (model: Object3D) =>
  WHEELS.every((name) => model.getObjectByName(name));

/** What the player tells about the car, since a model can't. SI units. */
export interface Answers {
  name: string;
  wheelbase: number;
  mass: number;
}

/** The spec of the car with these wheels, and `usual` for the rest. */
export function specFor(
  { front, rear }: Wheels,
  { name, wheelbase, mass }: Answers,
  usual: CarSpec,
): CarSpec {
  const scale = wheelbase / (front.x - rear.x);
  const metres = (value: number) => Number((value * scale).toFixed(3));
  return {
    ...usual,
    name,
    chassis: {
      ...usual.chassis,
      mass,
      wheelbase,
      track_front: metres(front.left - front.right),
      track_rear: metres(rear.left - rear.right),
    },
    tyres: {
      ...usual.tyres,
      // The physics has one size for all four.
      radius: metres((front.radius + rear.radius) / 2),
      width: metres((front.width + rear.width) / 2),
    },
  };
}

/** Lengths a wheelbase can have, m: from a small kart to a long road car. */
const LIKELY = [0.9, 3.8] as const;

/** The wheelbase in metres, going by the units that make sense. */
export function guessWheelbase({ front, rear }: Wheels, usual: number): number {
  const apart = front.x - rear.x;
  // Metres, millimetres, centimetres and inches.
  const scale = [1, 0.001, 0.01, 0.0254].find(
    (unit) => apart * unit >= LIKELY[0] && apart * unit <= LIKELY[1],
  );
  return scale ? Number((apart * scale).toFixed(3)) : usual;
}

/** Takes the wheels off the body, triangle by triangle. */
export function takeWheels(
  patches: Patch[],
  { front, rear }: Wheels,
): { body: Patch[]; wheels: Patch[][] } {
  const places = [front, rear].flatMap((axle) => [
    { axle, middle: axle.left, side: 1 },
    { axle, middle: axle.right, side: -1 },
  ]);
  const isIn = (
    { axle, middle, side }: (typeof places)[number],
    x: number,
    y: number,
    z: number,
  ) => {
    // Nuts and hub caps stick out further than anything on the inside does.
    const out = (y - middle) * side;
    return (
      out < axle.width * 1.05 &&
      out > -axle.width * 0.62 &&
      Math.hypot(x - axle.x, z - axle.z) < axle.radius * 1.03
    );
  };
  const body: Patch[] = [];
  const wheels: Patch[][] = places.map(() => []);
  for (const patch of patches) {
    const { positions, index } = patch;
    const kept: number[] = [];
    const taken: number[][] = places.map(() => []);
    for (let i = 0; i < index.length; i += 3) {
      const corners = [0, 1, 2].map((k) => index[i + k] as number);
      const wheel = places.findIndex((place) =>
        corners.every((corner) =>
          isIn(
            place,
            positions[3 * corner] as number,
            positions[3 * corner + 1] as number,
            positions[3 * corner + 2] as number,
          ),
        ),
      );
      (taken[wheel] ?? kept).push(...corners);
    }
    if (kept.length > 0) body.push(pick(patch, new Uint32Array(kept)));
    taken.forEach((corners, wheel) => {
      if (corners.length > 0) {
        wheels[wheel]?.push(pick(patch, new Uint32Array(corners)));
      }
    });
  }
  return { body, wheels };
}

/**
 * Puts a model together the way the game wants one: in metres, with glTF's
 * axes, and with each wheel as a part of its own.
 */
export function buildCar(
  patches: Patch[],
  wheels: Wheels,
  wheelbase: number,
): Object3D {
  const { front, rear } = wheels;
  const scale = wheelbase / (front.x - rear.x);
  const middle = {
    x: (front.x + rear.x) / 2,
    y: (front.left + front.right + rear.left + rear.right) / 4,
    z: (front.z - front.radius + rear.z - rear.radius) / 2,
  };
  const parts = takeWheels(patches, wheels);
  const car = new Group();
  const add = (
    name: string,
    patches: Patch[],
    x: number,
    y: number,
    z: number,
  ) => {
    const part = new Group();
    part.name = name;
    // glTF has x to the left, y up and z forward.
    part.position.set(
      (y - middle.y) * scale,
      (z - middle.z) * scale,
      (x - middle.x) * scale,
    );
    const move = new Matrix4()
      .makeScale(scale, scale, scale)
      .multiply(
        new Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1),
      )
      .multiply(new Matrix4().makeTranslation(-x, -y, -z));
    patches.forEach((patch, i) => {
      const mesh = meshOf(patch, move);
      mesh.name = `${name}_${i + 1}`;
      part.add(mesh);
    });
    car.add(part);
  };
  add("Body", parts.body, middle.x, middle.y, middle.z);
  const places = [front, rear].flatMap((axle: Axle) => [
    { axle, y: axle.left },
    { axle, y: axle.right },
  ]);
  WHEELS.forEach((name, i) => {
    const place = places[i];
    if (!place) return;
    add(name, parts.wheels[i] ?? [], place.axle.x, place.y, place.axle.z);
  });
  return car;
}

function meshOf(patch: Patch, move: Matrix4): Mesh {
  const shape = new BufferGeometry();
  const { paint, positions, normals, uvs, index } = patch;
  shape.setAttribute("position", new BufferAttribute(positions.slice(), 3));
  shape.setAttribute("normal", new BufferAttribute(normals.slice(), 3));
  if (uvs) shape.setAttribute("uv", new BufferAttribute(uvs, 2));
  shape.setIndex(new BufferAttribute(index, 1));
  shape.applyMatrix4(move);
  const { color, roughness, metalness, opacity, map } = paint;
  return new Mesh(
    shape,
    new MeshStandardMaterial({
      ...{ color, roughness, metalness, opacity, map },
      transparent: opacity < 1,
      // CAD parts are often inside out, or have no thickness.
      side: DoubleSide,
    }),
  );
}
