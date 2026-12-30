// Builds the Tarn and writes it to assets/cars/road-tarn.glb.
// Run it with `node tools/make-tarn.ts`.
//
// The Tarn is an original design: a light open two-seater, rounded like a pebble
// that water has worn smooth, and cut off along one dark line just above the
// ground. 0, 0, 0 is on the ground halfway between the axles.
import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  type Group,
  Matrix4,
  Mesh,
  Quaternion,
  Raycaster,
  Vector3,
} from "three";
import { MeshoptSimplifier } from "three/addons/libs/meshopt_simplifier.module.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import spec from "../../cars/road-tarn.json" with { type: "json" };
import {
  addHelmet,
  ball,
  box,
  type Colour,
  closely,
  facing,
  logo,
  mirrored,
  mix,
  Part,
  type Point2,
  type Point3,
  panel,
  plate,
  rod,
  sheet,
  smooth,
  stroke,
  tube,
  v,
} from "./build.ts";
import { suitOver } from "./glove.ts";
import { finishCar, makeWheel, type Rim, turned } from "./road.ts";

const FRONT = spec.chassis.wheelbase / 2;
const REAR = -FRONT;
const TYRE = spec.tyres;

// ------------------------------------------------------------ saving triangles

/**
 * A bent reflection is as bad as a dent. A surface that faces 0.1 rad off counts as a
 * tenth of this out of place, m.
 */
const SHINE = 0.012;
/**
 * The same shapes without the triangles that they can do without. They are thinned
 * all together, so that pieces which touch still touch afterwards. Nothing moves by
 * more than `error` metres.
 */
function thinned(shapes: BufferGeometry[], error: number): BufferGeometry[] {
  const whole = shapes.map((shape) => {
    const plain = shape.clone();
    for (const name of ["uv", "color"]) plain.deleteAttribute(name);
    return mergeVertices(plain, 1e-5);
  });
  const starts: number[] = [];
  let count = 0;
  for (const shape of whole) {
    starts.push(count);
    count += shape.getAttribute("position").count;
  }
  const all = (name: string) => {
    const joined = new Float32Array(3 * count);
    whole.forEach((shape, i) => {
      joined.set(shape.getAttribute(name).array, 3 * (starts[i] as number));
    });
    return joined;
  };
  const positions = all("position");
  const index = whole.flatMap((shape, i) =>
    Array.from(shape.index?.array ?? [], (at) => at + (starts[i] as number)),
  );
  const size = positions.reduce((most, at) => Math.max(most, Math.abs(at)), 0);
  const weight = SHINE / (2 * size);
  const [fewer] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(index),
    positions,
    3,
    all("normal"),
    3,
    [weight, weight, weight],
    null,
    0,
    error,
    ["ErrorAbsolute"],
  );
  // Every triangle goes back to the shape that it came from.
  const kept = whole.map((): number[] => []);
  for (let i = 0; i < fewer.length; i += 3) {
    const at = fewer[i] as number;
    let owner = starts.findLastIndex((start) => start <= at);
    owner = Math.max(owner, 0);
    for (const corner of fewer.subarray(i, i + 3)) {
      kept[owner]?.push(corner - (starts[owner] as number));
    }
  }
  return whole.map((shape, i) => shape.setIndex(kept[i] as number[]));
}

/** The body, which is thinned as it is built. */
class Light extends Part {
  readonly #all: [Colour, BufferGeometry][] = [];

  override add(colour: Colour, ...shapes: BufferGeometry[]) {
    for (const shape of shapes) this.#all.push([colour, shape]);
    return this;
  }

  /** For small parts, and what is so close that every corner would show. */
  addFine(colour: Colour, ...shapes: BufferGeometry[]) {
    return super.add(colour, ...thinned(shapes, 0.0002));
  }

  bothFine(colour: Colour, ...shapes: BufferGeometry[]) {
    return this.addFine(colour, ...shapes, ...shapes.map(mirrored));
  }

  override build(name: string, toGltf: Matrix4): Group {
    const shapes = thinned(
      this.#all.map(([, shape]) => shape),
      0.0005,
    );
    this.#all.forEach(([colour], i) => {
      const shape = shapes[i] as BufferGeometry;
      if (shape.index?.count) super.add(colour, shape);
    });
    return super.build(name, toGltf);
  }
}
await MeshoptSimplifier.ready;
const body = new Light();

// ----------------------------------------------------------------- the skin
//
// The whole top of the car is one smooth sheet. A cage of points pulls it into
// shape without the sheet going through them. Each row of the cage runs from the
// middle of the car on top, over the wheel and down the side to the sill. The rows
// at the nose and the tail turn round the corner, so that the last one runs down
// the middle of the end of the car.

/** How far left the first points of a row are, m. */
const ACROSS = [0, 0.18, 0.35, 0.52, 0.7];
/** Which point of a row is the shoulder. */
const SHOULDER = 5;

/**
 * Splits the shoulder of a row into two points, which pull the skin into a soft edge
 * there. The closer they are, the more definite it is.
 */
function firm(points: Point3[], apart: number): Point3[] {
  const [above, at, below] = points
    .slice(SHOULDER - 1, SHOULDER + 2)
    .map(v) as [Vector3, Vector3, Vector3];
  return [
    ...points.slice(0, SHOULDER),
    at.clone().lerp(above, apart).toArray() as Point3,
    at.clone().lerp(below, apart).toArray() as Point3,
    ...points.slice(SHOULDER + 1),
  ];
}

/** A row across the car: heights on top, then the shoulder, the side and the sill. */
const row = (
  x: number,
  tops: number[],
  [shoulder, high]: Point2,
  sides: number[],
  low = 0.22,
): Point3[] =>
  firm(
    [
      ...tops.map((z, i): Point3 => [x, ACROSS[i] as number, z]),
      [x, shoulder, high],
      ...sides.map(
        (y, i): Point3 => [
          x,
          y,
          mix(low, 0.55, [1, 0.62, 0.28, 0][i] as number),
        ],
      ),
    ],
    0.16,
  );
/** A row round a corner, given as its xs, its ys and its zs. */
const corner = (xs: number[], ys: number[], zs: number[]) =>
  firm(
    xs.map((x, i): Point3 => [x, ys[i] as number, zs[i] as number]),
    0.32,
  );
const NONE = Array<number>(10).fill(0);

const CAGE: Point3[][] = [
  // Down the middle of the tail, with the lip at the fourth point.
  corner(
    [-1.88, -1.95, -2.03, -2.1, -2.12, -2.085, -2.065, -2.07, -2.07, -2.04],
    NONE,
    [0.745, 0.745, 0.76, 0.775, 0.76, 0.695, 0.6, 0.49, 0.4, 0.315],
  ),
  corner(
    [-1.87, -1.94, -2.02, -2.085, -2.105, -2.07, -2.05, -2.055, -2.055, -2.025],
    [0, 0.07, 0.14, 0.2, 0.24, 0.25, 0.25, 0.25, 0.25, 0.24],
    [0.745, 0.745, 0.76, 0.775, 0.76, 0.695, 0.6, 0.49, 0.4, 0.315],
  ),
  corner(
    [-1.84, -1.89, -1.96, -2.02, -2.04, -2.01, -1.995, -2, -2, -1.975],
    [0, 0.14, 0.28, 0.4, 0.48, 0.5, 0.505, 0.505, 0.495, 0.475],
    [0.745, 0.75, 0.76, 0.775, 0.76, 0.695, 0.6, 0.49, 0.4, 0.31],
  ),
  corner(
    [-1.75, -1.77, -1.8, -1.84, -1.86, -1.86, -1.86, -1.86, -1.85, -1.83],
    [0, 0.17, 0.34, 0.53, 0.66, 0.72, 0.745, 0.75, 0.74, 0.71],
    [0.75, 0.76, 0.77, 0.775, 0.76, 0.7, 0.605, 0.49, 0.39, 0.295],
  ),
  row(
    -1.52,
    [0.77, 0.795, 0.82, 0.79, 0.785],
    [0.865, 0.715],
    [0.9, 0.9, 0.885, 0.855],
    0.262,
  ),
  row(
    -1.24,
    [0.8, 0.86, 0.92, 0.82, 0.81],
    [0.885, 0.735],
    [0.905, 0.905, 0.9, 0.87],
    0.235,
  ),
  row(
    -0.95,
    [0.84, 0.94, 1.04, 0.87, 0.79],
    [0.885, 0.715],
    [0.905, 0.905, 0.9, 0.868],
  ),
  row(
    -0.65,
    [0.88, 1.01, 1.14, 0.94, 0.75],
    [0.87, 0.68],
    [0.89, 0.897, 0.89, 0.86],
    0.213,
  ),
  row(
    -0.35,
    [0.88, 1.01, 1.14, 0.94, 0.715],
    [0.845, 0.645],
    [0.8, 0.775, 0.835, 0.85],
    0.21,
  ),
  row(
    -0.05,
    [0.82, 0.86, 0.88, 0.8, 0.69],
    [0.835, 0.62],
    [0.79, 0.755, 0.822, 0.85],
    0.21,
  ),
  row(
    0.25,
    [0.785, 0.785, 0.785, 0.735, 0.685],
    [0.84, 0.625],
    [0.818, 0.795, 0.84, 0.85],
    0.21,
  ),
  row(
    0.55,
    [0.785, 0.78, 0.765, 0.725, 0.7],
    [0.855, 0.65],
    [0.865, 0.86, 0.87, 0.858],
    0.212,
  ),
  row(
    0.85,
    [0.755, 0.745, 0.715, 0.7, 0.735],
    [0.88, 0.675],
    [0.905, 0.905, 0.892, 0.865],
  ),
  row(
    1.15,
    [0.705, 0.695, 0.665, 0.705, 0.76],
    [0.888, 0.695],
    [0.905, 0.905, 0.9, 0.868],
    0.228,
  ),
  row(
    1.45,
    [0.65, 0.645, 0.63, 0.675, 0.715],
    [0.862, 0.645],
    [0.887, 0.887, 0.872, 0.842],
    0.218,
  ),
  corner(
    [1.74, 1.74, 1.74, 1.73, 1.72, 1.72, 1.72, 1.72, 1.71, 1.69],
    [0, 0.18, 0.35, 0.51, 0.65, 0.755, 0.79, 0.79, 0.775, 0.745],
    [0.605, 0.6, 0.59, 0.61, 0.62, 0.57, 0.49, 0.4, 0.302, 0.213],
  ),
  corner(
    [1.92, 1.92, 1.92, 1.91, 1.91, 1.91, 1.915, 1.915, 1.905, 1.885],
    [0, 0.17, 0.33, 0.47, 0.58, 0.64, 0.66, 0.66, 0.65, 0.625],
    [0.57, 0.57, 0.56, 0.56, 0.545, 0.51, 0.455, 0.385, 0.298, 0.211],
  ),
  corner(
    [2.02, 2.02, 2.025, 2.035, 2.05, 2.065, 2.07, 2.07, 2.06, 2.035],
    [0, 0.13, 0.25, 0.35, 0.42, 0.45, 0.46, 0.46, 0.455, 0.44],
    [0.55, 0.55, 0.545, 0.535, 0.515, 0.485, 0.44, 0.375, 0.294, 0.21],
  ),
  corner(
    [2.06, 2.065, 2.08, 2.097, 2.115, 2.128, 2.135, 2.132, 2.12, 2.095],
    [0, 0.06, 0.12, 0.17, 0.2, 0.22, 0.225, 0.225, 0.22, 0.215],
    [0.535, 0.535, 0.53, 0.518, 0.498, 0.468, 0.425, 0.365, 0.29, 0.21],
  ),
  // Down the middle of the nose.
  corner(
    [2.07, 2.08, 2.095, 2.112, 2.13, 2.142, 2.148, 2.145, 2.133, 2.108],
    NONE,
    [0.53, 0.529, 0.524, 0.512, 0.493, 0.465, 0.425, 0.365, 0.29, 0.21],
  ),
];
const NOSE = CAGE.length - 1;
const SILL = 10;

const flipped = ({ x, y, z }: Vector3) => new Vector3(x, -y, z);
/** The cage and one more row round it, so that the other half carries on smoothly. */
function knot(i: number, j: number): Vector3 {
  if (i < 0) return flipped(knot(-i, j));
  if (i > NOSE) return flipped(knot(2 * NOSE - i, j));
  if (j < 0) return flipped(knot(i, -j));
  if (j > SILL) {
    return knot(i, SILL)
      .multiplyScalar(2)
      .sub(knot(i, SILL - 1));
  }
  return v(CAGE[i]?.[j] as Point3);
}
const KNOTS = Array.from({ length: NOSE + 3 }, (_, i) =>
  Array.from({ length: SILL + 3 }, (_, j) => knot(i - 1, j - 1)),
);

/** How much each of four points in a row counts, `t` of the way along. */
const share = (t: number) => [
  (1 - t) ** 3 / 6,
  (3 * t ** 3 - 6 * t ** 2 + 4) / 6,
  (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6,
  t ** 3 / 6,
];
/** The same for the direction in which the sheet runs on. */
const slope = (t: number) => [
  -((1 - t) ** 2) / 2,
  (3 * t ** 2 - 4 * t) / 2,
  (-3 * t ** 2 + 2 * t + 1) / 2,
  t ** 2 / 2,
];

/** A place on the skin: `u` counts rows from tail to nose, `w` points outwards. */
interface Spot {
  u: number;
  w: number;
  at: Vector3;
  /** Straight out of the skin. */
  out: Vector3;
  /** How far it was moved off its place, to open a gap. */
  by?: Vector3;
  alongU: Vector3;
  alongW: Vector3;
}

function skinAt(u: number, w: number): Spot {
  const sum = (u: number, w: number, us = share, ws = share) => {
    const i = Math.min(Math.max(Math.floor(u), 0), NOSE - 1);
    const j = Math.min(Math.max(Math.floor(w), 0), SILL - 1);
    const total = new Vector3();
    us(u - i).forEach((a, m) => {
      ws(w - j).forEach((b, n) => {
        total.addScaledVector(KNOTS[i + m]?.[j + n] as Vector3, a * b);
      });
    });
    return total;
  };
  // Where the top turns into the end of the car, the two directions become one, so
  // near there the way out is taken from a little to the side.
  const toEnd = Math.min(u, NOSE - u);
  const aside = 0.14 * Math.max(1 - toEnd / 0.4, 0);
  const nearU = Math.min(Math.max(u, 0.02), NOSE - 0.02);
  const nearW = Math.max(w, aside);
  const alongU = sum(nearU, nearW, slope, share);
  const alongW = sum(nearU, nearW, share, slope);
  const out = alongU.clone().cross(alongW);
  // In the middle of the car it can't lean to either side.
  if (w === 0 || toEnd === 0) out.y = 0;
  out.normalize();
  return { u, w, at: sum(u, w), out, alongU, alongW };
}

type Triangle = [Spot, Spot, Spot];
/** How far a point is from an edge, m. It is less than 0 inside. */
type Field = (at: Vector3) => number;

/** The left half of the skin, in triangles. */
const [ALONG, DOWN] = [10, 6];
const spots = Array.from({ length: NOSE * ALONG + 1 }, (_, i) =>
  Array.from({ length: SILL * DOWN + 1 }, (_, j) =>
    skinAt(i / ALONG, j / DOWN),
  ),
);
let skin: Triangle[] = spots.slice(1).flatMap((next, i) =>
  next.slice(1).flatMap((d, j): Triangle[] => {
    const [a, b] = [spots[i]?.[j] as Spot, spots[i]?.[j + 1] as Spot];
    const c = next[j] as Spot;
    return [
      [a, c, b],
      [b, c, d],
    ];
  }),
);

/** The same place, moved along the skin to open a gap. */
const moved = (spot: Spot, by: Vector3): Spot => ({
  ...spot,
  at: spot.at.clone().add(by),
  by: spot.by ? spot.by.clone().add(by) : by,
});
function between(a: Spot, b: Spot, part: number): Spot {
  const spot = skinAt(mix(a.u, b.u, part), mix(a.w, b.w, part));
  if (!a.by && !b.by) return spot;
  const zero = new Vector3();
  return moved(spot, (a.by ?? zero).clone().lerp(b.by ?? zero, part));
}

/** Halves the triangles along an edge until their sides are this short, m. */
function finer(all: Triangle[], field: Field, size: number): Triangle[] {
  const known = new Map<Spot, number>();
  const valueAt = (spot: Spot) => {
    const value = known.get(spot) ?? field(spot.at);
    known.set(spot, value);
    return value;
  };
  const isLong = (a: Spot, b: Spot) => {
    const long = a.at.distanceTo(b.at);
    const [p, q] = [valueAt(a), valueAt(b)];
    return (
      long > size && (p * q < 0 || Math.min(Math.abs(p), Math.abs(q)) < long)
    );
  };
  let changed = false;
  const done = all.flatMap(([a, b, c]): Triangle[] => {
    // Both triangles on a side come to the same answer, so that no crack opens.
    const sides: [Spot, boolean][] = [
      [a, isLong(a, b)],
      [b, isLong(b, c)],
      [c, isLong(c, a)],
    ];
    const count = sides.filter(([, is]) => is).length;
    if (count === 0) return [[a, b, c]];
    changed = true;
    // Turned so that the first sides are the ones to halve.
    const first =
      count === 1
        ? sides.findIndex(([, is]) => is)
        : count === 2
          ? sides.findIndex(([, is]) => !is) + 1
          : 0;
    const [p, q, r] = [0, 1, 2].map(
      (i) => sides[(first + i) % 3]?.[0],
    ) as Triangle;
    const pq = between(p, q, 0.5);
    if (count === 1) {
      return [
        [p, pq, r],
        [pq, q, r],
      ];
    }
    const qr = between(q, r, 0.5);
    if (count === 2) {
      return [
        [pq, q, qr],
        [p, pq, qr],
        [p, qr, r],
      ];
    }
    const rp = between(r, p, 0.5);
    return [
      [p, pq, rp],
      [pq, q, qr],
      [rp, qr, r],
      [pq, qr, rp],
    ];
  });
  return changed ? finer(done, field, size) : done;
}

type Edge = [Spot, Spot][];
interface Cut {
  inside: Triangle[];
  outside: Triangle[];
  /** The new edge, piece by piece, with the inside on its left. */
  edge: Edge;
}

/** Cuts a piece of the skin in two along the line where a field is 0. */
function cut(all: Triangle[], field: Field, size: number): Cut {
  const result: Cut = { inside: [], outside: [], edge: [] };
  const crossing = (a: Spot, b: Spot) => {
    // Always from the same end, so that both triangles get the same point.
    const [from, to] =
      a.u < b.u || (a.u === b.u && a.w < b.w) ? [a, b] : [b, a];
    const isIn = field(from.at) < 0;
    let [low, high] = [0, 1];
    for (let i = 0; i < 14; i++) {
      const half = (low + high) / 2;
      if (field(between(from, to, half).at) < 0 === isIn) low = half;
      else high = half;
    }
    return between(from, to, (low + high) / 2);
  };
  for (const triangle of finer(all, field, size)) {
    const isIn = triangle.map(({ at }) => field(at) < 0);
    const count = isIn.filter(Boolean).length;
    if (count === 0) result.outside.push(triangle);
    else if (count === 3) result.inside.push(triangle);
    else {
      // The corner that is on its own side, and the two after it.
      const alone = isIn.indexOf(count === 1);
      const [a, b, c] = [0, 1, 2].map(
        (i) => triangle[(alone + i) % 3],
      ) as Triangle;
      const [ab, ac] = [crossing(a, b), crossing(a, c)];
      const [one, two] =
        count === 1
          ? [result.inside, result.outside]
          : [result.outside, result.inside];
      one.push([a, ab, ac]);
      two.push([ab, b, c], [ab, c, ac]);
      result.edge.push(count === 1 ? [ab, ac] : [ac, ab]);
    }
  }
  return result;
}

type Move = (spot: Spot) => Vector3;
/** Straight into the car by this much, or out of it if it is less than 0. */
const sunk =
  (depth: number): Move =>
  ({ at, out }) =>
    at.clone().addScaledVector(out, -depth);
const pushed =
  (by: Vector3): Move =>
  ({ at }) =>
    at.clone().add(by);

function withNormals(at: Vector3[], out: Vector3[]): BufferGeometry {
  const shape = new BufferGeometry();
  for (const [name, values] of [
    ["position", at],
    ["normal", out],
  ] as const) {
    const numbers = values.flatMap((value) => value.toArray());
    shape.setAttribute(name, new BufferAttribute(new Float32Array(numbers), 3));
  }
  return shape;
}

/** A piece of the skin as a shape. */
const shapeOf = (all: Triangle[], move: Move = sunk(0)) =>
  withNormals(
    all.flat().map(move),
    all.flat().map(({ out }) => out),
  );

/** Along the skin at an edge, to where the field gets less: into the hole. */
function inwards(field: Field, { at, out }: Spot): Vector3 {
  const step = (x: number, y: number, z: number) => {
    const by = new Vector3(x, y, z).multiplyScalar(0.0005);
    return field(at.clone().sub(by)) - field(at.clone().add(by));
  };
  const way = new Vector3(step(1, 0, 0), step(0, 1, 0), step(0, 0, 1));
  return way.addScaledVector(out, -way.dot(out)).normalize();
}

/** A strip along an edge, from one move to another, facing as `out` says. */
function strip(
  edge: Edge,
  [from, fromOut]: [Move, Move],
  [to, toOut]: [Move, Move],
): BufferGeometry {
  const [corners, normals]: Vector3[][] = [[], []];
  for (const [p, q] of edge) {
    corners?.push(from(p), from(q), to(q), from(p), to(q), to(p));
    normals?.push(
      ...[fromOut(p), fromOut(q), toOut(q), fromOut(p), toOut(q), toOut(p)],
    );
  }
  return withNormals(corners ?? [], normals ?? []);
}
const turnedRound = (edge: Edge) => edge.map(([p, q]): [Spot, Spot] => [q, p]);

/** The wall round a hole, from one depth to another. */
function wall(edge: Edge, field: Field, to: Move, from: Move = sunk(0)) {
  const out = (spot: Spot) => inwards(field, spot);
  return strip(edge, [from, out], [to, out]);
}
/** The wall round something that stands up out of a hole. */
function rim(edge: Edge, field: Field, to: Move, from: Move) {
  const out = (spot: Spot) => inwards(field, spot).negate();
  return strip(turnedRound(edge), [from, out], [to, out]);
}

/**
 * The edge of a hole, folded inwards. Sheet metal can't be bent sharply, so it turns
 * over this radius, which is where an edge catches the light.
 */
function lip(edge: Edge, field: Field, radius: number, depth: number) {
  const into = (spot: Spot) => inwards(field, spot);
  const turn =
    (along: number, down: number): Move =>
    (spot) =>
      sunk(down)(spot).addScaledVector(into(spot), along);
  const [half, whole] = [
    turn(0.7 * radius, 0.3 * radius),
    turn(radius, radius),
  ];
  const bend = (spot: Spot) => into(spot).add(spot.out).normalize();
  return [
    strip(edge, [sunk(0), ({ out }) => out], [half, bend]),
    strip(edge, [half, bend], [whole, into]),
    strip(edge, [whole, into], [turn(radius, depth), into]),
  ];
}

/** A rectangle with round corners, from how far away its middle is. */
const pill = (a: number, b: number, wide: number, high: number, r: number) => {
  const [x, y] = [Math.abs(a) - wide + r, Math.abs(b) - high + r];
  return (
    Math.hypot(Math.max(x, 0), Math.max(y, 0)) + Math.min(Math.max(x, y), 0) - r
  );
};

/** How far a point is from the edge of an area with this outline. */
function outlined(points: Point2[]) {
  return (a: number, b: number) => {
    let [least, isIn] = [Infinity, false];
    points.forEach(([x, y], i) => {
      const [p, q] = points.at(i - 1) as Point2;
      const [dx, dy] = [p - x, q - y];
      const t = ((a - x) * dx + (b - y) * dy) / (dx * dx + dy * dy || 1);
      const near = Math.min(Math.max(t, 0), 1);
      least = Math.min(least, Math.hypot(a - x - near * dx, b - y - near * dy));
      if (y > b !== q > b && a < ((p - x) * (b - y)) / (q - y) + x) {
        isIn = !isIn;
      }
    });
    return isIn ? -least : least;
  };
}
/** A smooth line through these points. */
const curved = (points: Point2[], count: number, isClosed = false) =>
  new CatmullRomCurve3(
    points.map(([x, y]) => new Vector3(x, y, 0)),
    isClosed,
    "centripetal",
  )
    .getSpacedPoints(count)
    .map(({ x, y }): Point2 => [x, y]);

const LOOKS = {
  top: [0, 1, new Vector3(0, 0, 1)],
  side: [0, 2, new Vector3(0, 1, 0)],
  front: [1, 2, new Vector3(1, 0, 0)],
  back: [1, 2, new Vector3(-1, 0, 0)],
} as const;

/**
 * Finds the place on the skin that shows at a, b in a drawing of the car: x, y from
 * the top, x, z from the side, or y, z from either end.
 */
function land(look: keyof typeof LOOKS, a: number, b: number): Spot {
  const [first, second, towards] = LOOKS[look];
  const off = ({ at }: Spot): Point2 => [
    at.getComponent(first) - a,
    at.getComponent(second) - b,
  ];
  let best = spots[0]?.[0] as Spot;
  let least = 9;
  for (const spot of spots.flat()) {
    const away = Math.hypot(...off(spot));
    if (away < least && spot.out.dot(towards) > 0.12) {
      [best, least] = [spot, away];
    }
  }
  // Newton's method: follow the slope of the skin until there is nothing left.
  for (let i = 0; i < 8; i++) {
    const [p, q] = off(best);
    const { alongU, alongW } = best;
    const [ua, ub] = [alongU.getComponent(first), alongU.getComponent(second)];
    const [wa, wb] = [alongW.getComponent(first), alongW.getComponent(second)];
    const size = ua * wb - wa * ub;
    if (Math.abs(size) < 1e-9) break;
    best = skinAt(
      Math.min(Math.max(best.u - (p * wb - q * wa) / size, 0), NOSE),
      Math.min(Math.max(best.w - (q * ua - p * ub) / size, 0), SILL),
    );
  }
  return best;
}

/** A drawing on the skin, `lift` above it. It can go over the middle of the car. */
const drawnOn = (look: keyof typeof LOOKS, lift = 0.004) => ({
  out: LOOKS[look][2],
  at(a: number, b: number) {
    // Only the left half is there, so the right one is looked up in it.
    const isTop = look === "top";
    const isEnd = look === "front" || look === "back";
    const across = isTop ? b : isEnd ? a : 1;
    const at = sunk(-lift)(
      land(look, isEnd ? Math.abs(a) : a, isTop ? Math.abs(b) : b),
    );
    return across < 0 ? flipped(at) : at;
  },
});

const steps = (from: number, to: number, count: number) =>
  Array.from({ length: count + 1 }, (_, i) => mix(from, to, i / count));

/** Crossed wires over an area in a drawing of the car, `depth` below the skin. */
function mesh(
  look: keyof typeof LOOKS,
  area: (a: number, b: number) => number,
  [middleA, middleB]: Point2,
  [wide, high]: Point2,
  { depth, pitch = 0.015 }: { depth: number; pitch?: number },
): BufferGeometry[] {
  const place = drawnOn(look, -depth);
  const wires: BufferGeometry[] = [];
  for (const lean of [1, -1]) {
    for (let start = -wide - high; start <= wide + high; start += pitch) {
      const at = (t: number): Point2 => [
        middleA + start + lean * t,
        middleB + t,
      ];
      const inside = steps(-high, high, 40).filter((t) => area(...at(t)) < 0);
      const [from, to] = [inside[0], inside.at(-1)];
      if (from === undefined || to === undefined || to - from < 0.004) continue;
      wires.push(stroke([at(from), at(to)], 0.0026, place));
    }
  }
  return wires;
}

// ------------------------------------------------------------ holes in the skin

/** Cuts a hole. What was in it can be used for its floor. */
function open(field: Field, size: number): Cut {
  const done = cut(skin, field, size);
  skin = done.outside;
  return done;
}

// The arches, with the edge of the metal folded in towards the tyre.
const ARCH = TYRE.radius + 0.046;
for (const axle of [FRONT, REAR]) {
  const field: Field = ({ x, y, z }) =>
    y < 0.4 ? 1 : Math.hypot(x - axle, z - TYRE.radius) - ARCH;
  const { edge } = open(field, 0.05);
  body.both("crimson", ...lip(edge, field, 0.007, 0.03));
}

// The cockpit is an oval with square shoulders.
const LIP = 0.02;
const COCKPIT = { x: 0.03, long: 0.585, wide: 0.635, power: 3.2 };
/** The edge of the cockpit, or a line round it that is this much further out. */
function round(turn: number, grow = 0): Point2 {
  const { x, long, wide, power } = COCKPIT;
  const [ahead, left] = [Math.cos(turn), Math.sin(turn)];
  const size =
    (Math.abs(ahead) / (long + grow)) ** power +
    (Math.abs(left) / (wide + grow)) ** power;
  const reach = size ** (-1 / power);
  return [x + reach * ahead, reach * left];
}
const cockpit: Field = ({ x, y }) => {
  const { x: middle, long, wide, power } = COCKPIT;
  const size =
    (Math.abs(x - middle) / long) ** power + (Math.abs(y) / wide) ** power;
  return (size ** (1 / power) - 1) * long;
};
const { inside: overCockpit, edge: cockpitEdge } = open(cockpit, 0.05);
body.both("crimson", ...lip(cockpitEdge, cockpit, 0.008, LIP));

/** Something turned on a lathe that points forwards, from pairs of radius and x. */
const forwards = (profile: Point2[], [x, y, z]: Point3, segments: number) =>
  turned(profile, segments)
    .rotateZ(-Math.PI / 2)
    .translate(x, y, z);
/** The same for something that points backwards. */
const backwards = (profile: Point2[], [x, y, z]: Point3, segments: number) =>
  turned(profile, segments)
    .rotateZ(Math.PI / 2)
    .translate(x, y, z);

// Two letterbox lamps. Each is a dark box behind a clear cover that carries on the
// line of the body, with two round units and a running light in it.
const LAMP = { y: 0.5, z: 0.432, wide: 0.14, high: 0.042 };
{
  const field: Field = ({ x, y, z }) =>
    x < 1.5
      ? 1
      : pill(y - LAMP.y, z - LAMP.z, LAMP.wide, LAMP.high, LAMP.high - 0.004);
  const { inside, edge } = open(field, 0.02);
  const { out } = land("front", LAMP.y, LAMP.z);
  const back = new Vector3(out.x, out.y, 0).normalize().multiplyScalar(-0.055);
  body.both("crimson", ...lip(edge, field, 0.004, 0.007));
  body.both(
    "trim",
    wall(edge, field, pushed(back), sunk(0.005)),
    shapeOf(inside, pushed(back)),
  );
  body.both("lens", shapeOf(inside, sunk(0.002)));

  // A plate stands halfway back in the box, with holes for everything else.
  const half = pushed(back.clone().multiplyScalar(0.45));
  // The one further in is for driving and the smaller one is for corners.
  const units = [
    { y: LAMP.y - 0.062, z: LAMP.z + 0.003, size: 1 },
    { y: LAMP.y + 0.07, z: LAMP.z + 0.003, size: 0.74 },
  ];
  const holes: Field = ({ y, z }) =>
    Math.min(
      ...units.map(
        (one) => Math.hypot(y - one.y, z - one.z) - 0.0318 * one.size,
      ),
    );
  const running: Field = ({ y, z }) =>
    pill(y - LAMP.y, z - LAMP.z + 0.0325, 0.112, 0.0029, 0.0027);
  const plain = cut(inside, holes, 0.012);
  const glow = cut(plain.outside, running, 0.007);
  const front = pushed(back.clone().multiplyScalar(0.36));
  body.both("trim", shapeOf(glow.outside, half));
  body.both("light", shapeOf(glow.inside, front));
  body.both("light", rim(glow.edge, running, half, front));
  for (const { y, z, size } of units) {
    const at = land("front", y, z)
      .at.addScaledVector(back, 0.45)
      .toArray() as Point3;
    // A bright ring, a dark step, and the glass that throws the light.
    const lathe = (colour: Colour, profile: Point2[]) => {
      const sized = profile.map(([r, x]): Point2 => [r * size, x * size]);
      body.bothFine(colour, forwards(sized, at, 32));
    };
    lathe("metal", [
      [0.0322, -0.012],
      [0.0322, 0.002],
      [0.0308, 0.004],
      [0.0288, 0.0028],
      [0.0278, -0.002],
    ]);
    lathe("trim", [
      [0.0278, -0.002],
      [0.0262, -0.011],
      [0.0225, -0.012],
    ]);
    lathe("visor", [
      [0.0228, -0.0125],
      [0.0215, -0.005],
      [0.0168, 0.0015],
      [0.009, 0.0052],
      [0.0001, 0.0064],
    ]);
  }
}
// The thin dark band between them.
{
  const field: Field = ({ x, y, z }) =>
    x < 1.5 || y > LAMP.y ? 1 : Math.abs(z - LAMP.z) - 0.0105;
  const { inside, edge } = open(field, 0.05);
  body.both("crimson", ...lip(edge, field, 0.003, 0.006));
  body.both("trim", shapeOf(inside, sunk(0.005)));
}

// The mouth, with the radiator at the back of it and wire mesh to keep stones out.
{
  const [z, wide, high] = [0.32, 0.33, 0.05];
  const area = (a: number, b: number) => pill(a, b - z, wide, high, 0.049);
  const field: Field = (at) => (at.x < 1.7 ? 1 : area(at.y, at.z));
  const { inside, edge } = open(field, 0.016);
  const back = pushed(new Vector3(-0.11, 0, 0));
  body.both("crimson", ...lip(edge, field, 0.007, 0.014));
  body.both("trim", wall(edge, field, back, sunk(0.012)));
  body.both("gunmetal", shapeOf(inside, back));
  body.add(
    "trim",
    ...mesh("front", area, [0, z], [wide, high], { depth: 0.026 }),
  );
}
// Air for the front brakes.
{
  const field: Field = ({ x, y, z }) =>
    x < 1.6 ? 1 : pill(y - 0.545, z - 0.318, 0.064, 0.036, 0.035);
  const { inside, edge } = open(field, 0.014);
  const { out } = land("front", 0.545, 0.318);
  const back = pushed(out.clone().multiplyScalar(-0.09));
  body.both("crimson", ...lip(edge, field, 0.006, 0.012));
  body.both("trim", wall(edge, field, back, sunk(0.01)), shapeOf(inside, back));
}

// The scoop in the side ends in a crescent that lies round the rear arch, like the
// next ring of a ripple. Its floor starts level with the skin and runs in deeper
// towards the wheel, so there is no edge for the air to trip on.
{
  const fromArch = ({ x, z }: Vector3) =>
    Math.hypot(x - REAR, z - TYRE.radius) - ARCH;
  const field: Field = (at) => {
    if (at.y < 0.5 || at.x < REAR) return 1;
    const turn = Math.atan2(at.z - TYRE.radius, at.x - REAR);
    return pill(fromArch(at) - 0.136, 0.48 * (turn - 0.4), 0.056, 0.17, 0.054);
  };
  const { inside, edge } = open(field, 0.04);
  const ramp: Move = (spot) =>
    sunk(0.008 + 4.2 * Math.max(0.196 - fromArch(spot.at), 0) ** 1.6)(spot);
  body.both("crimson", ...lip(edge, field, 0.006, 0.008));
  body.both("trim", wall(edge, field, ramp, sunk(0.007)));
  body.both("trim", shapeOf(inside, ramp));
}

// The dark panel in the tail, with two wide lamps and the exhaust between them.
{
  const field: Field = ({ x, y, z }) =>
    x > -1.5 ? 1 : pill(y, z - 0.545, 0.665, 0.08, 0.07);
  const { inside, edge } = open(field, 0.04);
  const floor = sunk(0.034);
  body.both("crimson", ...lip(edge, field, 0.005, 0.01));
  body.both("trim", wall(edge, field, floor, sunk(0.009)));

  // Each lamp is a bright frame round a dark box, with five red blocks in it.
  const lamp = (less: number): Field => {
    const high = 0.037 - less;
    return ({ y, z }) =>
      pill(y - 0.424, z - 0.549, 0.194 - less, high, high - 0.004);
  };
  const [bottom, frame] = [sunk(0.03), sunk(0.007)];
  const all = cut(inside, lamp(0), 0.015);
  const within = cut(all.inside, lamp(0.0045), 0.012);
  body.both("trim", shapeOf(all.outside, floor));
  body.both("metal", shapeOf(within.outside, frame));
  body.both("trim", rim(all.edge, lamp(0), floor, frame));
  body.both("trim", wall(within.edge, lamp(0.0045), bottom, frame));
  body.both("trim", shapeOf(within.inside, bottom));
  body.both("lens", shapeOf(within.inside, sunk(0.009)));
  const blocks: Field = ({ y, z }) =>
    Math.min(
      ...[-2, -1, 0, 1, 2].map((k) =>
        pill(y - 0.424 - 0.0728 * k, z - 0.549, 0.0332, 0.0265, 0.009),
      ),
    );
  const block = cut(within.inside, blocks, 0.0065);
  body.both("tail", shapeOf(block.inside, sunk(0.015)));
  body.both("tail", rim(block.edge, blocks, bottom, sunk(0.015)));
}
const PIPE: Point3 = [-2.1, 0, 0.545];
body.add(
  "metal",
  backwards(
    [
      [0.05, -0.09],
      [0.05, -0.006],
      [0.0485, -0.001],
      [0.0455, 0],
      [0.0435, -0.003],
      [0.0435, -0.03],
    ],
    PIPE,
    28,
  ),
);
body.add(
  "trim",
  // Burnt black inside, and a dark hole in the panel round it.
  backwards(
    [
      [0.0435, -0.03],
      [0.0435, -0.085],
      [0.0001, -0.086],
    ],
    PIPE,
    20,
  ),
);
body.add(
  "gunmetal",
  backwards(
    [
      [0.068, -0.068],
      [0.068, -0.055],
      [0.058, -0.055],
      [0.058, -0.08],
    ],
    PIPE,
    28,
  ),
);

// Where the number plate goes, with the only name that this car has.
{
  const [z, wide, high] = [0.398, 0.262, 0.056];
  const field: Field = (at) =>
    at.x > -1.5 ? 1 : pill(at.y, at.z - z, wide, high, 0.014);
  const { inside, edge } = open(field, 0.012);
  body.both("crimson", ...lip(edge, field, 0.005, 0.01));
  body.both("trim", wall(edge, field, sunk(0.036), sunk(0.009)));
  body.both("trim", shapeOf(inside, sunk(0.036)));
  const x = land("back", 0.24, z).at.x + 0.012;
  body.add("visor", box([0.004, 0.47, 0.086], [x, 0, z]));
  const scale = 0.225 / 679;
  logo(body, {
    out: new Vector3(-1, 0, 0),
    at: (a, b) =>
      new Vector3(x - 0.0035, 0.1125 - a * scale, z - (b + 59) * scale),
  });
}

// The engine breathes out between the humps, through slats that lean back.
{
  const field: Field = ({ x, y, z }) =>
    z < 0.6 ? 1 : pill(x + 1.1, y, 0.37, 0.15, 0.1);
  const { inside, edge } = open(field, 0.05);
  const floor = pushed(new Vector3(0, 0, -0.13));
  body.both("crimson", ...lip(edge, field, 0.006, 0.012));
  body.both("trim", wall(edge, field, floor, sunk(0.01)));
  body.both("trim", shapeOf(inside, floor));
  for (let i = 0; i < 9; i++) {
    const x = -0.78 - i * 0.08;
    const short = Math.max(Math.abs(i - 4) - 3, 0) * 0.05;
    const { at } = land("top", x, 0);
    body.add(
      "trim",
      box([0.062, 0.29 - short, 0.003], [x, 0, at.z - 0.017], -0.42),
    );
  }
}

// --------------------------------------------------------- where the panels meet

const GAP = 0.0052;
/** Cuts the skin in two along the edge of an area, and opens a gap there. */
function seam(field: Field) {
  const { inside, outside, edge } = cut(skin, field, 0.07);
  const ends = new Set(edge.flat());
  /** `side` is 1 inside the area and -1 outside it. */
  const to =
    (side: number, along: number, down: number): Move =>
    (spot) =>
      sunk(down)(spot).addScaledVector(inwards(field, spot), side * along);
  const apart = (side: number) => (spot: Spot) =>
    ends.has(spot)
      ? moved(spot, inwards(field, spot).multiplyScalar((side * GAP) / 2))
      : spot;
  skin = [
    ...inside.map((corners) => corners.map(apart(1)) as Triangle),
    ...outside.map((corners) => corners.map(apart(-1)) as Triangle),
  ];
  // Both edges roll over into the gap. Below that it is dark.
  const up = ({ out }: Spot) => out;
  for (const side of [1, -1]) {
    const one = side > 0 ? turnedRound(edge) : edge;
    const into = (spot: Spot) => inwards(field, spot).multiplyScalar(-side);
    const rolled = to(side, GAP / 2 - 0.0009, 0.0012);
    body.both(
      "crimson",
      strip(
        one,
        [to(side, GAP / 2, 0), up],
        [rolled, (spot) => into(spot).add(spot.out).normalize()],
      ),
    );
    body.both(
      "trim",
      strip(one, [rolled, into], [to(side, GAP / 2 - 0.0009, 0.008), into]),
    );
  }
  body.both(
    "trim",
    strip(edge, [to(-1, GAP / 2, 0.0075), up], [to(1, GAP / 2, 0.0075), up]),
  );
}

// The front lid, from the band between the lamps to the windscreen.
const lid = outlined([
  [2.4, -0.2],
  ...curved(
    [
      [2.4, 0.47],
      [2.05, 0.478],
      [1.88, 0.5],
      [1.65, 0.53],
      [1.35, 0.548],
      [1.08, 0.54],
      [0.9, 0.48],
      [0.83, 0.34],
      [0.815, 0.15],
      [0.812, -0.2],
    ],
    44,
  ),
]);
seam(({ x, y, z }) => (x < 0.6 || z < LAMP.z ? 1 : lid(x, y)));
// The bumpers part from the wings between the wheels and the lamps.
seam(({ x, z }) =>
  x < FRONT ? 1 : z - smooth([1.5, 1.9], [0.462, LAMP.z], x),
);
seam(({ x, z }) => (x > REAR ? 1 : z - 0.545));
// The doors.
const door = outlined(
  curved(
    [
      [0.545, 1.2],
      [0.55, 0.72],
      [0.59, 0.55],
      [0.6, 0.38],
      [0.555, 0.28],
      [0.46, 0.256],
      [0.05, 0.254],
      [-0.33, 0.256],
      [-0.44, 0.3],
      [-0.47, 0.42],
      [-0.445, 0.6],
      [-0.4, 0.8],
      [-0.39, 1.2],
    ],
    60,
    true,
  ),
);
seam(({ x, y, z }) => (y < 0.5 ? 1 : door(x, z)));
// The rear lid, with both humps on it.
const cover = outlined(
  curved(
    [
      [0, 0.55],
      [-0.5, 0.56],
      [-1.1, 0.575],
      [-1.55, 0.56],
      [-1.76, 0.48],
      [-1.82, 0.28],
      [-1.83, 0],
      [-1.82, -0.28],
      [-1.76, -0.48],
      [-1.55, -0.56],
      [-1.1, -0.575],
      [-0.5, -0.56],
      [0, -0.55],
    ],
    64,
    true,
  ),
);
seam(({ x, y, z }) => (z < 0.6 || x > 0.2 ? 1 : cover(x, y)));

// Paint. The stripe is part of the skin, on the driver's side only. It runs from
// the band between the lamps to the dark panel in the tail.
const SEAT = 0.34;
{
  const stripe: Field = ({ x, y, z }) =>
    z < (x > 0 ? LAMP.z : 0.5) ? 1 : Math.abs(y - SEAT) - 0.055;
  const painted = cut(skin, stripe, 0.1);
  body.add("crimson", shapeOf(painted.outside), mirrored(shapeOf(skin)));
  body.add("chalk", shapeOf(painted.inside));
}

// ------------------------------------------------- the sill, the floor, the arches

/** Where the bottom edge of the skin passes this far along the car. */
function edgeAt(x: number): number {
  let [low, high] = [0, NOSE];
  for (let i = 0; i < 30; i++) {
    const half = (low + high) / 2;
    if (skinAt(half, SILL).at.x < x) low = half;
    else high = half;
  }
  return low;
}
const GROUND = 0.1;
/** The bottom of the car. It climbs at the back, for the diffuser. */
const underside = (x: number) =>
  smooth([-2.15, -1.6, 1.7, 2.2], [0.225, GROUND, GROUND, 0.115], x);

const opening = Math.sqrt(ARCH ** 2 - (TYRE.radius - 0.22) ** 2) + 0.004;
/** How far in the wheel wells go. The front wheels need room to steer. */
const WELL = 0.45;
/** How far behind the edge of the skin the sill starts, m. */
const IN = -0.055;
for (const [from, to, count] of [
  [0, edgeAt(REAR - opening), 26],
  [edgeAt(REAR + opening), edgeAt(FRONT - opening), 14],
  [edgeAt(FRONT + opening), NOSE, 26],
] as Point3[]) {
  const rows = Array.from({ length: count + 1 }, (_, i) => {
    const { at, out } = skinAt(mix(from, to, i / count), SILL);
    const away = new Vector3(out.x, out.y, 0).normalize();
    const low = underside(at.x);
    // It reaches up behind the skin, but not next to a wheel, where the lip of the
    // arch is in the way.
    const tuck = at.y > 0.5 && (i === 0 || i === count) ? 0 : 0.03;
    // Under the skin it steps back into the shade, and then comes out again as a
    // thin blade, furthest at the front, where it splits the air.
    const blade = 0.014 + 0.03 * Math.max(away.x, 0);
    return (
      [
        [IN, at.z + tuck + 0.004],
        [-0.012, at.z + tuck],
        [-0.03, at.z - 0.03],
        [-0.034, low + 0.044],
        [blade - 0.004, low + 0.026],
        [blade, low + 0.012],
        [blade - 0.008, low],
        [IN, low],
      ] as Point2[]
    ).map(([by, z]) => {
      const point = at.clone().addScaledVector(away, by);
      // The first and last pieces meet their other halves in the middle.
      const isMiddle = at.y < 1e-6;
      return new Vector3(point.x, isMiddle ? 0 : Math.max(point.y, 0), z);
    });
  });
  // Each bend is a crease, so every pair of points is a sheet of its own.
  for (let k = 0; k + 1 < 8; k++) {
    body.both("trim", sheet(rows.map((points) => points.slice(k, k + 2))));
  }
  body.both(
    "carbon",
    // From the sill in to where the wheel wells end.
    sheet(
      rows.map((points) => {
        const { x, y, z } = points.at(-1) as Vector3;
        return [new Vector3(x, y, z), new Vector3(x, Math.min(y, WELL), z)];
      }),
    ),
    // The ends, next to the wheels.
    ...[rows[0], rows[count]].map((points, i) =>
      sheet(
        (points ?? [])
          .slice(1)
          .map((point) => [
            point,
            new Vector3(point.x, points?.[0]?.y, point.z),
          ]),
        i === 0,
      ),
    ),
  );
}
const keel = steps(-2.06, 2.08, 14);
body.add(
  "carbon",
  sheet(
    keel.map((x) =>
      [WELL, -WELL].map((y) => new Vector3(x, y, underside(x) - 0.0005)),
    ),
  ),
);

for (const axle of [FRONT, REAR]) {
  const radius = ARCH + 0.004;
  // From just above the ground on one side, over the wheel, to the other.
  const start = Math.asin((GROUND - TYRE.radius) / radius);
  const ring = Array.from({ length: 29 }, (_, i) => {
    const angle = mix(start, Math.PI - start, i / 28);
    const [along, z] = [
      radius * Math.cos(angle),
      TYRE.radius + radius * Math.sin(angle),
    ];
    // Lower down it runs straight, along the ends of the sill.
    return [
      axle + (z < 0.235 ? Math.sign(along) * (opening - 0.002) : along),
      z,
    ] as Point2;
  });
  body.both(
    "trim",
    sheet(
      ring.map(([x, z]) => {
        const { at } = land("side", x, Math.max(z, 0.24));
        // From behind the lip of the arch.
        const edge = at.y - (z < 0.235 ? 0.012 : 0.028);
        return [new Vector3(x, edge, z), new Vector3(x, WELL, z)];
      }),
      true,
    ),
    panel(...ring.toReversed().map(([x, z]): Point3 => [x, WELL, z])),
  );
}

// The fins under the tail.
for (const y of [0.1, 0.28, 0.45]) {
  const top = [-1.62, -1.72, -1.82, -1.93].map(
    (x): Point2 => [x, underside(x) + 0.004],
  );
  body.both(
    "carbon",
    plate([...top, [-1.93, 0.13], [-1.87, 0.108], [-1.66, 0.092]], y, 0.006),
  );
}

// ------------------------------------------------------------ inside the cockpit

/** The left half of the way round the cockpit, from the front to the back. */
const turns = steps(0, Math.PI, 60);
/** One line round the inside, at this height. Low down it goes in under the dash. */
const lining = (turn: number, z: number, grow: number, isLow: boolean) => {
  const [x, y] = round(turn, grow);
  const ahead = Math.max(x - COCKPIT.x, 0);
  const far = isLow ? x + 0.62 * ahead : x;
  // The footwell passes between the front wheels.
  const room = smooth([0.45, 0.8], [0.62, WELL - 0.02], far);
  return new Vector3(far, Math.min(Math.max(y, 0), room), z);
};
const leftLinings = turns.map((turn) => {
  // It starts behind the lip, so that no light comes through between them.
  const top = sunk(LIP / 2)(land("top", ...round(turn, 0.004)));
  top.y = Math.max(top.y, 0);
  return [
    top,
    lining(turn, top.z - 0.032, -0.01, false),
    lining(turn, 0.54, -0.004, true),
    lining(turn, 0.4, -0.008, true),
    lining(turn, 0.4, -0.022, true),
    lining(turn, 0.16, -0.03, true),
  ];
});
// All the way round in one piece, or there would be a crease behind the seats.
const linings = [
  ...leftLinings,
  ...leftLinings
    .slice(0, -1)
    .toReversed()
    .map((line) => line.map(flipped)),
];
/** Between two of the lines, all the way round or for part of it. */
const lined = (from: number, to: number, start = 0, end = linings.length) =>
  sheet(linings.slice(start, end).map((line) => line.slice(from, to + 1)));
/** Where the doors end and the wall behind the seats begins. */
const [BEHIND, AGAIN] = [46, linings.length - 46];
/** The wall in front of the feet is black, so that nothing shines there. */
const UNDER = 10;
body.add("crimson", lined(0, 1));
body.add("trim", lined(1, 2, 0, BEHIND + 1), lined(1, 2, AGAIN - 1));
body.add(
  "carbon",
  lined(2, 3, 0, BEHIND + 1),
  lined(2, 3, AGAIN - 1),
  lined(1, 3, BEHIND, AGAIN),
);
// All of it stands on a tub of bare metal, which is the floor as well.
const bare = (start?: number, end?: number) => [
  lined(3, 4, start, end),
  lined(4, 5, start, end),
];
body.add("gunmetal", ...bare(UNDER, linings.length - UNDER));
body.add(
  "trim",
  ...bare(0, UNDER + 1),
  ...bare(linings.length - UNDER - 1, linings.length),
);
body.add(
  "gunmetal",
  sheet(
    linings.map((line) => {
      const { x, y, z } = line.at(-1) as Vector3;
      return [new Vector3(x, y, z), new Vector3(x, 0, z)];
    }),
  ),
);
// The bar that the shoulder belts hang on.
body.addFine(
  "gunmetal",
  rod([-0.468, 0.5, 0.742], [-0.468, -0.5, 0.742], 0.016, 14),
);
// A fire extinguisher lies in front of the empty seat.
body.addFine(
  "marking",
  turned(
    [
      [0.0001, -0.13],
      [0.026, -0.126],
      [0.043, -0.108],
      [0.043, 0.1],
      [0.03, 0.12],
      [0.014, 0.128],
    ],
    24,
  ).translate(0.335, -SEAT, 0.215),
);
body.addFine(
  "metal",
  ...[-0.06, 0.05].map((y) =>
    turned(
      [
        [0.0445, y - 0.011],
        [0.0445, y + 0.011],
      ],
      24,
    ).translate(0.335, -SEAT, 0.215),
  ),
  turned(
    [
      [0.014, 0.12],
      [0.014, 0.15],
      [0.0001, 0.15],
    ],
    12,
  ).translate(0.335, -SEAT, 0.215),
);
for (const y of [SEAT, -SEAT]) {
  // A rubber mat, and a plate to brace the feet against.
  body.add("trim", box([0.6, 0.34, 0.006], [0.56, y, 0.164]));
  body.add("gunmetal", box([0.012, 0.26, 0.2], [0.83, y, 0.25], -0.5));
  body.add(
    "trim",
    ...steps(-0.07, 0.07, 5).map((up) =>
      box(
        [0.006, 0.24, 0.012],
        [0.823 + 0.55 * up, y, 0.247 + 0.84 * up],
        -0.5,
      ),
    ),
  );
}
// A strap to pull each door shut with.
body.bothFine(
  "marking",
  sheet(
    steps(0, 1, 8).map((t) => {
      const [x, y] = [mix(0.12, -0.1, t), 0.628 - 0.02 * Math.sin(Math.PI * t)];
      return [new Vector3(x, y, 0.566), new Vector3(x, y, 0.542)];
    }),
    true,
  ),
);
for (const x of [0.115, -0.095]) {
  body.both("metal", box([0.02, 0.006, 0.03], [x, 0.626, 0.554]));
}

// The top of the dash is what the cockpit cut out of the skin, a little lower.
const DASH = 0.43;
{
  const field: Field = ({ x }) => DASH - x;
  const { inside, edge } = cut(overCockpit, field, 0.06);
  body.both("trim", shapeOf(inside, sunk(LIP - 0.002)));
  body.both(
    "trim",
    rim(edge, field, pushed(new Vector3(0.012, 0, -0.06)), sunk(LIP - 0.002)),
  );
}
const dashRows = steps(0.584, -0.584, 24).map((y) => {
  const { at } = land("top", DASH, Math.abs(y));
  return { y, z: at.z - LIP };
});
const dashSheet = (profile: Point2[]) =>
  sheet(
    dashRows.map(({ y, z }) =>
      profile.map(([x, down]) => new Vector3(DASH + x, y, z - down)),
    ),
    true,
  );
body.add(
  "trim",
  tube(
    dashRows.map(({ y, z }): Point3 => [DASH + 0.002, y, z - 0.012]),
    0.016,
    30,
    14,
  ),
  dashSheet([
    [0.004, 0.108],
    [0.05, 0.155],
    [0.14, 0.19],
  ]),
);
body.add(
  "carbon",
  dashSheet([
    [-0.004, 0.022],
    [-0.009, 0.06],
    [0.004, 0.108],
  ]),
);
/** Where something is let into the face of the dash. */
const onDash = (y: number): Point3 => {
  const { at } = land("top", DASH, Math.abs(y));
  return [DASH - 0.008, y, at.z - LIP - 0.064];
};
/** A flat mark on the face of a dial, from one radius to another. */
const mark = ([x, y, z]: Point3, turn: number, [from, to]: Point2) => {
  const at = (r: number, off: number) =>
    new Vector3(
      x - 0.0015,
      y + r * Math.sin(turn) + off * Math.cos(turn),
      z + r * Math.cos(turn) - off * Math.sin(turn),
    );
  return facing(
    sheet([
      [at(from, -0.0009), at(from, 0.0009)],
      [at(to, -0.0009), at(to, 0.0009)],
    ]),
    new Vector3(-1, 0, 0),
  );
};
for (const [y, turn] of [
  [0.09, 0.9],
  [0, 0.3],
  [-0.09, -0.5],
] as Point2[]) {
  const at = onDash(y);
  body.addFine(
    "metal",
    backwards(
      [
        [0.036, -0.012],
        [0.036, 0.004],
        [0.034, 0.0065],
        [0.0315, 0.004],
        [0.031, -0.002],
      ],
      at,
      24,
    ),
  );
  body.addFine(
    "visor",
    backwards(
      [
        [0.0312, 0],
        [0.0001, 0],
      ],
      at,
      18,
    ),
  );
  body.addFine(
    "chalk",
    ...steps(-2.2, 2.2, 8).map((way) => mark(at, way, [0.0225, 0.028])),
  );
  body.addFine("chalk", mark(at, turn, [-0.006, 0.025]));
}
for (const y of [0.47, -0.3, -0.47]) {
  const [x, , z] = onDash(y);
  body.addFine(
    "gunmetal",
    backwards(
      [
        [0.033, -0.012],
        [0.033, 0.005],
        [0.0305, 0.0075],
        [0.0275, 0.004],
        [0.026, -0.008],
      ],
      [x, y, z],
      20,
    ),
  );
  body.addFine(
    "trim",
    backwards(
      [
        [0.0262, -0.006],
        [0.0001, -0.006],
      ],
      [x, y, z],
      16,
    ),
    ...[-0.013, 0, 0.013].map((up) =>
      box(
        [0.008, 2 * Math.sqrt(0.027 ** 2 - up ** 2), 0.0025],
        [x, y, z + up],
        0.4,
      ),
    ),
  );
}
// Toggle switches.
for (const y of [-0.155, -0.18, -0.205, -0.23]) {
  const [x, , z] = onDash(y);
  body.addFine("gunmetal", box([0.004, 0.018, 0.03], [x, y, z]));
  body.addFine("metal", rod([x, y, z], [x - 0.02, y, z + 0.009], 0.0026, 5));
}

// The tunnel between the seats, with the gear lever and the handbrake.
const tunnel = steps(0.62, -0.54, 10).map((x) => {
  const top = smooth([-0.5, -0.2, 0.2, 0.5], [0.33, 0.35, 0.4, 0.5], x);
  return (
    [
      [0.1, 0.15],
      [0.09, top - 0.03],
      [0.084, top - 0.01],
      [0.068, top],
      [-0.068, top],
      [-0.084, top - 0.01],
      [-0.09, top - 0.03],
      [-0.1, 0.15],
    ] as Point2[]
  ).map(([y, z]) => new Vector3(x, y, z));
});
for (const [from, to] of [
  [0, 1],
  [1, 3],
  [3, 4],
  [4, 6],
  [6, 7],
] as Point2[]) {
  body.add("carbon", sheet(tunnel.map((line) => line.slice(from, to + 1))));
}
body.add("metal", box([0.15, 0.085, 0.005], [0.14, 0, 0.394], 0.13));
body.addFine(
  "trim",
  // The rubber round the bottom of the lever.
  turned(
    [
      [0.032, 0],
      [0.026, 0.012],
      [0.024, 0.02],
      [0.014, 0.034],
      [0.01, 0.05],
    ],
    14,
  )
    .rotateX(Math.PI / 2)
    .translate(0.14, 0, 0.396),
);
body.addFine("metal", rod([0.138, 0, 0.43], [0.118, 0, 0.54], 0.0062, 8));
body.addFine("chalk", ball([0.117, 0, 0.552], [0.022, 0.022, 0.025], 14));
body.addFine("metal", rod([-0.17, 0.03, 0.34], [-0.03, 0.03, 0.425], 0.008, 7));
body.addFine("trim", rod([-0.1, 0.03, 0.383], [0, 0.03, 0.443], 0.013, 9));
// The steering column.
body.addFine("trim", rod([0.24, SEAT, 0.667], [0.46, SEAT, 0.567], 0.024, 12));

// -------------------------------------------------------------------- the seats

/** From the front of the cushion to the top: x, z, half the width, and the sides. */
const SEAT_LINE = [
  [0.235, 0.245, 0.2, 0.005],
  [0.225, 0.29, 0.212, 0.014],
  [0.17, 0.305, 0.218, 0.04],
  [0.04, 0.273, 0.222, 0.06],
  [-0.09, 0.243, 0.22, 0.066],
  [-0.18, 0.262, 0.212, 0.07],
  [-0.245, 0.35, 0.21, 0.085],
  [-0.305, 0.5, 0.215, 0.1],
  [-0.355, 0.64, 0.212, 0.088],
  [-0.395, 0.75, 0.165, 0.045],
  [-0.424, 0.835, 0.135, 0.025],
  [-0.438, 0.888, 0.116, 0.012],
  [-0.443, 0.908, 0.07, 0.002],
] as const;
const SEAT_STEPS = SEAT_LINE.map((_, i) => i);
/** A place on the seat: `up` along the line, `side` from -1 to 1, `lift` above it. */
function onSeat(up: number, side: number, lift = 0): Vector3 {
  const along = (axis: 0 | 1 | 2 | 3, at = up) =>
    smooth(
      SEAT_STEPS,
      SEAT_LINE.map((line) => line[axis]),
      at,
    );
  const step = 0.02;
  const [dx, dz] = [
    along(0, up + step) - along(0, up - step),
    along(1, up + step) - along(1, up - step),
  ];
  const size = Math.hypot(dx, dz) || 1;
  const out = lift + along(3) * Math.abs(side) ** 3.2;
  return new Vector3(
    along(0) + (dz / size) * out,
    along(2) * side,
    along(1) - (dx / size) * out,
  );
}
const TOP = SEAT_LINE.length - 1.03;
/** Where the padding starts and stops, and where its middle is stitched across. */
const PADDED: Point2 = [0.35, 11.8];
const STITCHED: Point2 = [1.1, 8.3];
/** How thick the padding is. It is thin at its edges and stands up between seams. */
function padding(up: number, side: number): number {
  const away = Math.abs(side);
  const toEdge = Math.min(up - PADDED[0], PADDED[1] - up, (0.945 - away) * 8);
  const thick = 0.012 * Math.min(Math.max(toEdge / 0.16, 0), 1) ** 0.5;
  // Two rolls for the head.
  if (up > 9 && up < 11.4 && away < 0.6) {
    return (
      thick + 0.014 * Math.abs(Math.sin((Math.PI * (up - 9)) / 1.2)) ** 0.7
    );
  }
  if (up < STITCHED[0] || up > STITCHED[1] || away >= 0.6) return thick;
  const seams = Math.abs(Math.sin((Math.PI * (up - STITCHED[0])) / 0.8)) ** 0.6;
  return thick + 0.009 * seams * (1 - (away / 0.6) ** 5);
}
const upholstery = (ups: number[], sides: number[]) =>
  sheet(
    ups.map((up) => sides.map((side) => onSeat(up, side, padding(up, side)))),
  );
/** A strap on the seat, through places given as `up` and `side`, like its width. */
const strap = (points: Point2[], [high, wide]: Point2) =>
  facing(
    sheet(
      closely(points, 0.4).map(([up, side]) =>
        [1, -1].map((edge) =>
          onSeat(up + edge * high, side + edge * wide, 0.026),
        ),
      ),
    ),
    new Vector3(1, 0, 1),
  );
for (const y of [SEAT, -SEAT]) {
  const add = (colour: Colour, ...shapes: BufferGeometry[]) =>
    body.add(colour, ...shapes.map((shape) => shape.translate(0, y, 0)));
  const ups = steps(0.03, TOP, 40);
  const pads = [
    PADDED[0],
    PADDED[0] + 0.06,
    ...steps(PADDED[0] + 0.16, PADDED[1] - 0.16, 72),
    PADDED[1] - 0.06,
    PADDED[1],
  ];
  const isDriven = y > 0;
  add(
    "crimson",
    // A bare painted shell, whose edge shows all the way round the padding.
    sheet(ups.map((up) => steps(1, -1, 14).map((side) => onSeat(up, side)))),
    sheet(
      ups.map((up) => steps(1, -1, 10).map((side) => onSeat(up, side, -0.022))),
      true,
    ),
    ...[1, -1].map((side) =>
      sheet(
        ups.map((up) => [onSeat(up, side, -0.022), onSeat(up, side)]),
        side < 0,
      ),
    ),
    sheet(
      [0, -0.022].map((lift) =>
        steps(1, -1, 6).map((side) => onSeat(TOP, side, lift)),
      ),
    ),
    sheet(
      [-0.022, 0].map((lift) =>
        steps(1, -1, 6).map((side) => onSeat(0.03, side, lift)),
      ),
    ),
  );
  const bolster = [0.945, 0.93, 0.9, 0.86, 0.8, 0.72, 0.65, 0.6];
  add(
    "trim",
    upholstery(pads, bolster),
    upholstery(
      pads,
      bolster.toReversed().map((side) => -side),
    ),
    upholstery(
      pads,
      [0.6, 0.57, 0.5, 0.36, 0.12, -0.12, -0.36, -0.5, -0.57, -0.6],
    ),
  );
  // Piping where the bolsters meet the middle.
  add(
    "chalk",
    ...[1, -1].map((side) =>
      facing(
        sheet(
          steps(0.9, 8.6, 48).map((up) =>
            [0.612, 0.6, 0.588].map((at, i) =>
              onSeat(up, side * at, padding(up, 0.6) + (i === 1 ? 0.0045 : 0)),
            ),
          ),
        ),
        new Vector3(1, 0, 1),
      ),
    ),
  );
  // The belts lie on the empty seat. The driver's go over the suit, further down.
  if (isDriven) continue;
  add(
    "marking",
    ...[1, -1].flatMap((side) => [
      strap(
        [
          [8.7, side * 0.38],
          [7, side * 0.3],
          [4.4, side * 0.12],
        ],
        [0, 0.105],
      ),
      strap(
        [
          [4.7, side * 0.9],
          [4.3, side * 0.1],
        ],
        [0.17, 0],
      ),
    ]),
  );
  // Where the belts come through the seat, their adjusters, and the lock.
  add(
    "metal",
    ...[1, -1].map((side) => {
      const [x, a, z] = onSeat(6.4, side * 0.265, 0.029).toArray() as Point3;
      return box([0.008, 0.058, 0.036], [x, a, z], 1.2 - Math.PI / 2);
    }),
    turned(
      [
        [0.031, 0],
        [0.031, 0.01],
        [0.026, 0.0155],
        [0.0001, 0.0155],
      ],
      18,
    )
      .rotateX(Math.PI / 2)
      .translate(...(onSeat(4.28, 0, 0.026).toArray() as Point3)),
  );
}

// ------------------------------------------------------------------- the driver

const HEAD: Point3 = [-0.235, SEAT, 0.935];
const EYES: Point3 = [HEAD[0] + 0.06, SEAT, HEAD[2] + 0.02];
{
  /**
   * The helmet is made for the middle of a car, so it moves to the seat. It is in the
   * colour of the stripe, because a dark one hides the visor.
   */
  class Seated extends Part {
    override add(colour: Colour, ...shapes: BufferGeometry[]) {
      const paint = colour === "marking" ? "chalk" : colour;
      body.add(paint, ...shapes.map((shape) => shape.translate(0, SEAT, 0)));
      return this;
    }
  }
  addHelmet(new Seated(), [HEAD[0], 0, HEAD[2]]);
}
const suit = await suitOver(
  [
    [
      [-0.12, 0.07, 0.34, 0.105],
      [-0.175, 0.075, 0.5, 0.112],
      [-0.225, 0.085, 0.655, 0.09],
    ],
    [
      [-0.24, 0, 0.7, 0.075],
      [-0.235, 0, 0.82, 0.06],
    ],
    [
      [-0.235, 0.155, 0.675, 0.062],
      [-0.15, 0.205, 0.61, 0.051],
      [-0.05, 0.22, 0.55, 0.044],
    ],
    [
      [-0.1, 0.085, 0.34, 0.085],
      [0.06, 0.1, 0.37, 0.078],
      [0.35, 0.13, 0.45, 0.06],
      [0.6, 0.11, 0.32, 0.048],
      [0.78, 0.1, 0.23, 0.04],
    ],
  ],
  0.2,
);
body.add("suit", suit.translate(0, SEAT, 0));
{
  // The belts lie on the suit, so they go wherever a line drawn at it ends.
  const wearer = new Mesh(suit);
  const onSuit = (from: Vector3, way: Vector3) => {
    const [hit] = new Raycaster(from, way).intersectObject(wearer);
    return (hit?.point ?? from).addScaledVector(way, -0.01);
  };
  const fromAbove = [-0.27, -0.235, -0.2].map(
    (x) => (y: number) =>
      onSuit(new Vector3(x, y, 0.85), new Vector3(0, 0, -1)),
  );
  const fromAhead = steps(0.7, 0.44, 7).map(
    (z) => (y: number) => onSuit(new Vector3(0.2, y, z), new Vector3(-1, 0, 0)),
  );
  for (const side of [1, -1]) {
    const rows = [...fromAbove, ...fromAhead].map((at, i) => {
      const y = side * mix(0.115, 0.04, Math.max(i - 3, 0) / 6);
      return [0.022, -0.022].map((edge) => at(SEAT + y + edge));
    });
    body.add("marking", facing(sheet(rows), new Vector3(1, 0, 1)));
  }
}

// ----------------------------------------------------- the hoop and the windscreen

/** From one side of the car to the other, over the driver's head. */
const HOOP: Point2[] = [
  [0.7, 0.66],
  [0.672, 0.8],
  [0.62, 0.945],
  [0.52, 1.052],
  [0.37, 1.094],
  [0.18, 1.1],
  [0, 1.1],
];
{
  const path = new CatmullRomCurve3(
    [
      ...HOOP.slice(0, -1).map(([y, z]) => new Vector3(0, y, z)),
      ...HOOP.toReversed().map(([y, z]) => new Vector3(0, -y, z)),
    ],
    false,
    "centripetal",
  );
  const rows = steps(0, 1, 72).map((t) => {
    const at = path.getPoint(t);
    const along = path.getTangent(t);
    const out = new Vector3(0, along.z, -along.y).multiplyScalar(-1);
    // A flat oval, wide along the car. It leans back a little, and spreads where
    // it stands on the body.
    const foot = 1 + 14 * Math.max(0.17 - Math.min(t, 1 - t), 0) ** 1.5;
    return steps(0, 2 * Math.PI, 16).map((turn) =>
      at
        .clone()
        .add(
          new Vector3(
            -0.49 - 0.05 * at.z + 0.034 * foot * Math.sin(turn),
            0,
            0,
          ),
        )
        .addScaledVector(out, -0.016 * Math.cos(turn)),
    );
  });
  body.add("carbon", sheet(rows));
}

/** How far round the windscreen goes, from the middle, rad. */
const WRAP = 1.72;
/** A place on the windscreen, `up` from 0 to 1, a little outside the glass. */
function onScreen(turn: number, up: number, lift = 0): Vector3 {
  const [x, y] = round(turn, 0.055);
  const { at } = land("top", x, Math.abs(y));
  const high =
    0.105 * Math.max(Math.cos((turn / WRAP) * (Math.PI / 2)), 0) ** 0.6 + 0.004;
  // It leans back most at the front, and bulges a little.
  const lean = high * up * (1.45 - 0.25 * up);
  const [ahead, left] = [Math.cos(turn), Math.sin(turn)];
  return new Vector3(
    x - lean * Math.max(ahead, 0) - 0.02 * up + lift * ahead,
    y - 0.35 * lean * left + lift * left,
    at.z - 0.001 + high * up + lift,
  );
}
const across = steps(-WRAP, WRAP, 48);
const pane = (ups: number[], lift = 0) =>
  sheet(across.map((turn) => ups.map((up) => onScreen(turn, up, lift))));
body.add("glass", pane(steps(0, 1, 4)));
// A black band behind the glass hides where it is glued in.
const glued = [0, 0.12, 0.24];
body.add(
  "trim",
  pane(glued, -0.001),
  sheet(
    across.map((turn) => glued.map((up) => onScreen(turn, up, -0.002))),
    true,
  ),
);
const along = (up: number, lift = 0) =>
  across.map((turn) => onScreen(turn, up, lift).toArray() as Point3);
body.addFine("trim", tube(along(1), 0.0055, 60, 6));
body.addFine("trim", tube(along(0, 0.001), 0.007, 60, 6));
for (const turn of [-WRAP, WRAP]) {
  const [x, y, z] = onScreen(turn, 0.5).toArray() as Point3;
  body.addFine("trim", ball([x - 0.006, y, z], [0.017, 0.0095, 0.0095], 10));
}
// One wiper, parked along the bottom.
{
  const at = (turn: number, up: number, lift: number) =>
    onScreen(turn, up, lift).toArray() as Point3;
  const [x, y, z] = at(-0.5, -0.06, 0.009);
  body.addFine(
    "trim",
    tube(
      steps(-0.42, 0.62, 7).map((turn) => at(turn, 0.3, 0.004)),
      0.0038,
      12,
      5,
    ),
    tube(
      [[x, y, z + 0.004], at(-0.3, 0.22, 0.014), at(0.08, 0.32, 0.01)],
      0.0045,
      8,
      5,
    ),
    rod([x, y, z - 0.012], [x, y, z + 0.007], 0.0085, 14),
    ball([x, y, z + 0.007], [0.0085, 0.0085, 0.004], 12),
  );
}

/** Stands something up on the skin that was made on a lathe. */
const standing = (shape: BufferGeometry, { at, out }: Spot) =>
  shape.applyMatrix4(
    new Matrix4().compose(
      at,
      new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), out),
      new Vector3(1, 1, 1),
    ),
  );
// ---------------------------------------------------------------------- mirrors

{
  const middle = new Vector3(0.55, 0.862, 0.812);
  // The glass faces halfway between the driver's eyes and the road behind.
  const back = v(EYES)
    .sub(middle)
    .normalize()
    .add(new Vector3(-1, 0, 0))
    .normalize();
  const side = new Vector3(0, 0, 1).cross(back).normalize();
  const up = back.clone().cross(side);
  /** A ring round the housing: `size` of it, and this far behind the glass. */
  const ring = (size: number, behind: number, less = 0) =>
    steps(0, 2 * Math.PI, 32).map((turn) => {
      const squared = (value: number) =>
        Math.sign(value) * Math.abs(value) ** (2 / 3.1);
      return middle
        .clone()
        .addScaledVector(side, (0.092 * size - less) * squared(Math.cos(turn)))
        .addScaledVector(up, (0.061 * size - less) * squared(Math.sin(turn)))
        .addScaledVector(back, behind);
    });
  // A shell that rounds off towards the front, with its open end to the driver.
  body.bothFine(
    "crimson",
    sheet(
      steps(0, 1, 9).map((t) => {
        const ahead = Math.sin((t * Math.PI) / 2);
        const size = (1 - ahead ** 2.7) ** (1 / 2.3);
        return ring(Math.max(size, 0.001), 0.006 - 0.082 * ahead);
      }),
    ),
  );
  // Its back is a rounded rim, 11 mm wide, that faces the driver all the way round.
  // The glass is set 7 mm inside it.
  body.bothFine(
    "trim",
    sheet(
      [
        ring(1, 0.006),
        ring(1, 0.009, 0.0008),
        ring(1, 0.0112, 0.0026),
        ring(1, 0.012, 0.005),
        ring(1, 0.0118, 0.0076),
        ring(1, 0.0102, 0.0098),
        ring(1, 0.0075, 0.0109),
        ring(1, 0.002, 0.0112),
      ],
      true,
    ),
  );
  body.bothFine(
    "mirror",
    panel(
      ...ring(1, 0.0045, 0.011)
        .slice(0, -1)
        .map((point) => point.toArray() as Point3),
    ),
  );
  // The arm is wide from the front to the back and thin from the side, and
  // spreads into a foot on the door.
  const foot = land("top", 0.465, 0.8);
  body.bothFine(
    "trim",
    standing(
      turned(
        [
          [0.031, -0.004],
          [0.031, 0.0025],
          [0.028, 0.0045],
          [0.0001, 0.0055],
        ],
        26,
      ).scale(1, 1, 0.52),
      foot,
    ),
  );
  const path = new CatmullRomCurve3([
    foot.at.clone().addScaledVector(foot.out, -0.004),
    foot.at
      .clone()
      .addScaledVector(foot.out, 0.034)
      .add(new Vector3(0.018, 0.006, 0)),
    middle
      .clone()
      .addScaledVector(up, -0.05)
      .addScaledVector(back, -0.034)
      .addScaledVector(side, 0.02),
  ]);
  body.bothFine(
    "trim",
    sheet(
      steps(0, 1, 9).map((t) => {
        const at = path.getPoint(t);
        const thin = path
          .getTangent(t)
          .cross(new Vector3(1, 0, 0))
          .normalize();
        const spread = 1 + 0.45 * Math.max(1 - t / 0.35, 0) ** 2;
        return steps(0, 2 * Math.PI, 14).map((turn) =>
          at
            .clone()
            .add(new Vector3(0.0185 * spread * Math.cos(turn), 0, 0))
            .addScaledVector(thin, 0.0068 * spread * Math.sin(turn)),
        );
      }),
    ),
  );
}

// ------------------------------------------------------- fasteners and the like

/** The round head of a fastener, with a slot across it. */
function fastener(spot: Spot, radius: number) {
  body.bothFine(
    "metal",
    standing(
      turned(
        [
          [radius, -0.002],
          [radius, 0.0016],
          [radius * 0.86, 0.0026],
          [0.0001, 0.0026],
        ],
        16,
      ),
      spot,
    ),
  );
  const slot = box([radius * 1.3, 0.0008, radius * 0.24], [0, 0.0028, 0]);
  body.bothFine("trim", standing(slot, spot));
}
// Quarter-turn ones hold both lids down, and screws hold the bumpers on.
for (const [x, y] of [
  [0.9, 0.39],
  [1.84, 0.44],
  [-0.7, 0.5],
  [-1.68, 0.44],
] as Point2[]) {
  fastener(land("top", x, y), 0.0125);
}
for (const [x, z] of [
  [1.585, 0.41],
  [1.595, 0.29],
  [-1.6, 0.48],
  [-1.6, 0.33],
] as Point2[]) {
  fastener(land("side", x, z), 0.0065);
}
// The filler cap, on the right behind the seats.
{
  const { at, out } = land("top", -0.93, 0.7);
  const spot = { at: flipped(at), out: flipped(out) } as Spot;
  body.addFine(
    "trim",
    standing(
      turned(
        [
          [0.06, -0.003],
          [0.06, 0.0022],
          [0.051, 0.0022],
        ],
        28,
      ),
      spot,
    ),
  );
  body.addFine(
    "metal",
    standing(
      turned(
        [
          [0.052, -0.002],
          [0.052, 0.005],
          [0.049, 0.0075],
          [0.041, 0.0075],
          [0.038, 0.0045],
          [0.0001, 0.0045],
        ],
        28,
      ),
      spot,
    ),
    standing(box([0.064, 0.009, 0.012], [0, 0.008, 0]), spot),
  );
}
// Eyes to tow it by, on the right at the front and at the back.
for (const [x, y, z, way] of [
  [land("front", 0.41, 0.305).at.x, -0.41, 0.305, 1],
  [land("back", 0.4, 0.39).at.x, -0.4, 0.39, -1],
] as [number, number, number, number][]) {
  body.addFine(
    "marking",
    tube(
      steps(0, 2 * Math.PI, 14).map((turn) => [
        x + way * (0.026 + 0.018 * Math.cos(turn)),
        y,
        z + 0.018 * Math.sin(turn),
      ]),
      0.0052,
      18,
      7,
    ),
    rod([x - way * 0.03, y, z], [x + way * 0.008, y, z], 0.0075, 9),
  );
}
// The logo on the doors, behind the front wheel.
{
  const scale = 0.32 / 679;
  const { at, out } = drawnOn("side", 0.003);
  logo(body, { out, at: (x, y) => at(0.5 - x * scale, 0.44 - y * scale) });
  // It reads from left to right on the other side too.
  logo(body, {
    out: flipped(out),
    at: (x, y) => flipped(at(0.18 + x * scale, 0.44 - y * scale)),
  });
}

// -------------------------------------------------------------------- wheels

/** Nine thin spokes, forged in one piece with a lip that is cut bright. */
function addSpokes(wheel: Part, { radius, face }: Rim) {
  /** From the hub to the rim: radius, half the width, and how deep it is. */
  const stations = [
    [0.03, 0.0112, 0.03],
    [0.07, 0.0092, 0.027],
    [0.14, 0.0078, 0.02],
    [0.185, 0.0088, 0.016],
    [0.206, 0.0165, 0.013],
  ] as const;
  // Dished, so that the hub sits further in than the rim, but ahead of the disc.
  const faceAt = (r: number) =>
    face - 0.004 - 0.022 * (1 - (r / radius) ** 1.7);
  const EDGE = 0.0032;
  const count = 9;
  for (let i = 0; i < count; i++) {
    const turn = (i / count) * 2 * Math.PI;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const rows = stations.map(([r, half, deep]) =>
      (
        [
          [half + 0.001, -deep],
          [half, -EDGE],
          [half - EDGE, 0],
          [EDGE - half, 0],
          [-half, -EDGE],
          [-half - 0.001, -deep],
        ] as Point2[]
      ).map(
        ([off, down]) =>
          new Vector3(
            r * cos - off * sin,
            faceAt(r) + down,
            r * sin + off * cos,
          ),
      ),
    );
    for (let k = 0; k < 5; k++) {
      wheel.add("metal", sheet(rows.map((points) => points.slice(k, k + 2))));
    }
  }
  wheel.add(
    "metal",
    turned(
      [
        [radius + 0.004, face - 0.006],
        [radius + 0.004, face + 0.003],
        [radius, face + 0.005],
        [radius - 0.0065, face + 0.001],
        [radius - 0.0085, face - 0.022],
      ],
      44,
    ),
  );
  const hub = faceAt(0.03);
  wheel.add(
    "metal",
    turned(
      [
        [0.037, hub - 0.03],
        [0.037, hub + 0.001],
        [0.033, hub + 0.005],
        [0.02, hub + 0.005],
      ],
      20,
    ),
  );
  wheel.add(
    "marking",
    turned(
      [
        [0.021, hub],
        [0.021, hub + 0.012],
        [0.017, hub + 0.017],
        [0.0001, hub + 0.017],
      ],
      12,
    ),
  );
}

/** A wheel that is thinned as it is built, like the body. */
class LightWheel extends Part {
  override build(name: string, toGltf: Matrix4): Group {
    const wheel = makeWheel(TYRE, addSpokes).build(name, toGltf);
    const meshes = wheel.children as Mesh[];
    const shapes = thinned(
      meshes.map(({ geometry }) => geometry),
      0.0003,
    );
    meshes.forEach((mesh, i) => {
      mesh.geometry = shapes[i] as BufferGeometry;
    });
    return wheel;
  }
}

// ------------------------------------------------------------------ writing

await finishCar(
  "Tarn",
  "road-tarn.glb",
  body,
  spec,
  () => new LightWheel(),
  {
    column: [0.21, SEAT, 0.68],
    lean: 0.42,
    eyes: EYES,
    elbow: [-0.05, 0.22, 0.55],
  },
  [{ at: PIPE, out: [-1, 0, 0.1] }],
);
