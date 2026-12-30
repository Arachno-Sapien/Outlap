// A player's own car: from their GLB file to a model the game can drive.
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Vector3,
} from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { fitModel, readModel, WHEELS } from "./car.ts";
import { type OwnCar, resized } from "./car-store.ts";
import type { Axle, Wheels } from "./find-wheels.ts";
import { type Patch, pick } from "./shapes.ts";
import type { CarSpec } from "./spec.ts";

/** Something about a file that the player can put right. */
export class CarFileError extends Error {
  override name = "CarFileError";
}

/** Most of a CAD export is triangles that nobody will see. */
export const BIGGEST_FILE = 200_000_000;
export const MOST_TRIANGLES = 6_000_000;
/** When no two triangles share a corner. */
const MOST_CORNERS = 3 * MOST_TRIANGLES;
/** What a weak graphics chip can still draw quickly. */
export const DRAWN_TRIANGLES = 120_000;

interface Header {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: {
    mesh?: number;
    children?: number[];
    extensions?: {
      EXT_mesh_gpu_instancing?: { attributes?: Record<string, number> };
    };
  }[];
  meshes?: {
    primitives: {
      mode?: number;
      indices?: number;
      attributes: Record<string, number>;
    }[];
  }[];
  accessors?: { count: number }[];
  buffers?: { uri?: string }[];
  images?: { uri?: string }[];
  extensionsUsed?: string[];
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
    header = JSON.parse(new TextDecoder().decode(descriptionIn(file)));
  } catch {
    throw new CarFileError("This file is damaged. Try exporting it again.");
  }
  const extensions = [
    ...(header.extensionsUsed ?? []),
    ...(header.extensionsRequired ?? []),
  ];
  if (COMPRESSED.some((name) => extensions.includes(name))) {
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
  const { triangles, corners } = sizeOf(header);
  if (triangles === 0) {
    throw new CarFileError("There are no shapes in this file.");
  }
  if (triangles > MOST_TRIANGLES || corners > MOST_CORNERS) {
    throw tooBig(Math.max(triangles, corners / 3));
  }
  // Room is made for every list as it is read, whatever it is for.
  for (const { count } of header.accessors ?? []) {
    if (!(count <= MOST_CORNERS)) throw tooBig(count / 3);
  }
  return header;
}

const tooBig = (triangles: number) =>
  new CarFileError(
    `This car has ${(triangles / 1e6).toFixed(1)} million triangles, and the most that can be loaded is ${MOST_TRIANGLES / 1e6} million. Leave out the parts inside it, or export with less detail.`,
  );

const JSON_CHUNK = 0x4e4f534a;

/**
 * The part of a GLB that describes the rest. There has to be exactly one, or
 * what is checked here might not be what the loader goes by.
 */
function descriptionIn(file: ArrayBuffer): Uint8Array {
  const view = new DataView(file);
  const found: Uint8Array[] = [];
  for (let at = 12; at + 8 <= file.byteLength; ) {
    const length = view.getUint32(at, true);
    if (at + 8 + length > file.byteLength) throw new Error("cut short");
    if (view.getUint32(at + 4, true) === JSON_CHUNK) {
      found.push(new Uint8Array(file, at + 8, length));
    }
    at += 8 + length;
  }
  const [only] = found;
  if (!only || found.length > 1) throw new Error("not one description");
  return only;
}

/** How much there will be once every copy of every part is laid out. */
function sizeOf({ scene = 0, scenes, nodes, meshes, accessors }: Header) {
  const count = (accessor = -1) => accessors?.[accessor]?.count ?? 0;
  const each = (meshes ?? []).map(({ primitives }) => {
    const size = { triangles: 0, corners: 0 };
    for (const { mode = 4, indices, attributes } of primitives) {
      const corners = Math.max(...Object.values(attributes).map(count), 0);
      const used = indices === undefined ? corners : count(indices);
      size.corners += Math.max(corners, used);
      // Points and lines come first, then triangles, strips and fans.
      if (mode === 4) size.triangles += Math.floor(used / 3);
      else if (mode > 4) size.triangles += Math.max(used - 2, 0);
    }
    return size;
  });
  const sum = { triangles: 0, corners: 0 };
  const seen = new Set<number>();
  const waiting = [...(scenes?.[scene]?.nodes ?? [])];
  while (waiting.length > 0) {
    const index = waiting.pop() as number;
    // Each part has one place in the tree, so twice means a damaged file.
    if (seen.has(index)) throw new CarFileError("This file is damaged.");
    seen.add(index);
    const { mesh, children, extensions } = nodes?.[index] ?? {};
    const { attributes } = extensions?.EXT_mesh_gpu_instancing ?? {};
    const copies = attributes
      ? Math.max(...Object.values(attributes).map(count), 0)
      : 1;
    sum.triangles += copies * (each[mesh ?? -1]?.triangles ?? 0);
    sum.corners += copies * (each[mesh ?? -1]?.corners ?? 0);
    waiting.push(...(children ?? []));
  }
  return sum;
}

export async function openFile(file: ArrayBuffer): Promise<Object3D> {
  try {
    return await readModel(file);
  } catch (error) {
    console.warn("The car file didn't open.", error);
    throw new CarFileError("This file can't be read. Try exporting it again.");
  }
}

/** Whether a model can be driven as it is, with its wheels named and in place. */
export function isFitted(model: Object3D, spec: CarSpec): boolean {
  if (!WHEELS.every((name) => model.getObjectByName(name))) return false;
  const { car, eyes } = fitModel(model, spec);
  // The steering wheel that hangs from these isn't from the file.
  eyes.removeFromParent();
  const size = new Box3().setFromObject(car).getSize(new Vector3());
  // Wheels with nothing in them, or all in one place, give no size at all.
  return size.toArray().every((side) => side > 0.1 && side < 20);
}

/** Writes a finished car as a GLB, with how it is set up inside. */
export async function writeFile(
  model: Object3D,
  { name, made, spec }: Omit<OwnCar, "id">,
): Promise<ArrayBuffer> {
  model.name = name;
  model.userData.outlap = { name, made, spec };
  const options = { binary: true, maxTextureSize: 1024 };
  return (await new GLTFExporter().parseAsync(model, options)) as ArrayBuffer;
}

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
    chassis: resized(usual.chassis, {
      mass,
      wheelbase,
      track_front: metres(front.left - front.right),
      track_rear: metres(rear.left - rear.right),
    }),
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

/** What kind of car it must be, going by its size. */
export function guessClass(
  { front, rear }: Wheels,
  wheelbase: number,
): CarSpec["class"] {
  // Formula Student cars are 1.53 to about 1.75 m. The smallest road cars start
  // a little above that.
  if (wheelbase > 1.8) return "road";
  // Karts are short, on wheels hardly bigger than a dinner plate.
  const scale = wheelbase / (front.x - rear.x);
  const radius = ((front.radius + rear.radius) / 2) * scale;
  return wheelbase < 1.4 && radius < 0.18 ? "kart" : "formula";
}

/** One wheel: its axle, its middle across the car, and which side it is on. */
export interface Place {
  axle: Axle;
  middle: number;
  /** 1 on the left, -1 on the right. */
  side: number;
}

/** The wheels in the order of the physics, as far as they are known. */
export const placesOf = ({ front, rear }: Partial<Wheels>): Place[] =>
  [front, rear].flatMap((axle) =>
    axle
      ? [
          { axle, middle: axle.left, side: 1 },
          { axle, middle: axle.right, side: -1 },
        ]
      : [],
  );

/** Takes the wheels off the body, triangle by triangle. */
export function takeWheels(
  patches: Patch[],
  places: Place[],
): { body: Patch[]; wheels: Patch[][] } {
  const isIn = (
    { axle, middle, side }: Place,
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
  const places = placesOf(wheels);
  const parts = takeWheels(patches, places);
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
  WHEELS.forEach((name, i) => {
    const place = places[i];
    if (!place) return;
    add(name, parts.wheels[i] ?? [], place.axle.x, place.middle, place.axle.z);
  });
  return car;
}

/** Something to draw, moved by `move`. */
export function meshOf(patch: Patch, move: Matrix4): Mesh {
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
