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
  CylinderGeometry,
  ExtrudeGeometry,
  Mesh,
  Path,
  Raycaster,
  Shape,
  Vector2,
  Vector3,
} from "three";
import { MeshoptSimplifier } from "three/addons/libs/meshopt_simplifier.module.js";
import {
  mergeVertices,
  toCreasedNormals,
} from "three/addons/utils/BufferGeometryUtils.js";
import spec from "../../cars/road-tarn.json" with { type: "json" };
import {
  addHelmet,
  arc,
  ball,
  box,
  type Colour,
  closely,
  dot,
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

/**
 * The same shape without the triangles that it can do without, where it hardly
 * bends. Its edges stay as they are, so that pieces still meet, and nothing moves
 * by more than 1.5 mm.
 */
function thinned(shape: BufferGeometry): BufferGeometry {
  const plain = shape.clone();
  plain.deleteAttribute("uv");
  const whole = mergeVertices(plain, 1e-5);
  const [fewer] = MeshoptSimplifier.simplify(
    new Uint32Array(whole.index?.array ?? []),
    new Float32Array(whole.getAttribute("position").array),
    3,
    0,
    0.0015,
    ["LockBorder", "ErrorAbsolute"],
  );
  return whole.setIndex(new BufferAttribute(fewer, 1));
}

/** Everything that goes on the body is thinned on its way. */
class Light extends Part {
  override add(colour: Colour, ...shapes: BufferGeometry[]) {
    return super.add(colour, ...shapes.map(thinned));
  }

  /** For what is so close to the driver's eyes that every corner would show. */
  addWhole(colour: Colour, ...shapes: BufferGeometry[]) {
    return super.add(colour, ...shapes);
  }
}
await MeshoptSimplifier.ready;
const body = new Light();

// ----------------------------------------------------------------- the skin
//
// The whole top of the car is one smooth sheet. A cage of points pulls it into
// shape without the sheet going through them, which is why it has no creases.
// Each row of the cage runs from the middle of the car on top, over the wheel and
// down the side to the sill. The rows at the nose and the tail turn round the
// corner, so that the last one runs down the middle of the end of the car.

/** How far left the first points of a row are, m. */
const ACROSS = [0, 0.18, 0.35, 0.52, 0.7];

/** A row across the car: heights on top, then the shoulder, the side and the sill. */
const row = (
  x: number,
  tops: number[],
  [shoulder, high]: Point2,
  sides: number[],
  low = 0.22,
): Point3[] => [
  ...tops.map((z, i): Point3 => [x, ACROSS[i] as number, z]),
  [x, shoulder, high],
  ...sides.map(
    (y, i): Point3 => [x, y, mix(low, 0.55, [1, 0.62, 0.28, 0][i] as number)],
  ),
];
/** A row round a corner, given as its xs, its ys and its zs. */
const corner = (xs: number[], ys: number[], zs: number[]) =>
  xs.map((x, i): Point3 => [x, ys[i] as number, zs[i] as number]);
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
    0.238,
  ),
  corner(
    [1.74, 1.74, 1.74, 1.73, 1.72, 1.72, 1.72, 1.72, 1.71, 1.69],
    [0, 0.18, 0.35, 0.51, 0.65, 0.755, 0.79, 0.79, 0.775, 0.745],
    [0.605, 0.6, 0.59, 0.61, 0.62, 0.57, 0.49, 0.405, 0.315, 0.232],
  ),
  corner(
    [1.92, 1.92, 1.92, 1.91, 1.91, 1.91, 1.915, 1.915, 1.905, 1.885],
    [0, 0.17, 0.33, 0.47, 0.58, 0.64, 0.66, 0.66, 0.65, 0.625],
    [0.57, 0.57, 0.56, 0.56, 0.545, 0.51, 0.455, 0.39, 0.315, 0.236],
  ),
  corner(
    [2.02, 2.02, 2.025, 2.035, 2.05, 2.065, 2.07, 2.07, 2.06, 2.035],
    [0, 0.13, 0.25, 0.35, 0.42, 0.45, 0.46, 0.46, 0.455, 0.44],
    [0.55, 0.55, 0.545, 0.535, 0.515, 0.485, 0.44, 0.38, 0.312, 0.24],
  ),
  corner(
    [2.06, 2.065, 2.08, 2.097, 2.115, 2.128, 2.135, 2.132, 2.12, 2.095],
    [0, 0.06, 0.12, 0.17, 0.2, 0.22, 0.225, 0.225, 0.22, 0.215],
    [0.535, 0.535, 0.53, 0.518, 0.498, 0.468, 0.425, 0.37, 0.308, 0.242],
  ),
  // Down the middle of the nose.
  corner(
    [2.07, 2.08, 2.095, 2.112, 2.13, 2.142, 2.148, 2.145, 2.133, 2.108],
    NONE,
    [0.53, 0.529, 0.524, 0.512, 0.493, 0.465, 0.425, 0.37, 0.308, 0.242],
  ),
];
const NOSE = CAGE.length - 1;
const SILL = 9;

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
  // the way out is taken from just beside it.
  const [nearU, nearW] = [
    Math.min(Math.max(u, 0.02), NOSE - 0.02),
    Math.max(w, 0.02),
  ];
  const alongU = sum(nearU, nearW, slope, share);
  const alongW = sum(nearU, nearW, share, slope);
  const out = alongU.clone().cross(alongW).normalize();
  return { u, w, at: sum(u, w), out, alongU, alongW };
}

type Triangle = [Spot, Spot, Spot];
/** How far a point is from an edge, m. It is less than 0 inside. */
type Field = (at: Vector3) => number;

/** The left half of the skin, in triangles. */
const [ALONG, DOWN] = [8, 6];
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

const between = (a: Spot, b: Spot, part: number) =>
  skinAt(mix(a.u, b.u, part), mix(a.w, b.w, part));

/** Halves the triangles along an edge until their sides are this short, m. */
function finer(all: Triangle[], field: Field, size: number): Triangle[] {
  const isLong = (a: Spot, b: Spot) => {
    const long = a.at.distanceTo(b.at);
    const [p, q] = [field(a.at), field(b.at)];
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

interface Cut {
  inside: Triangle[];
  outside: Triangle[];
  /** The new edge, piece by piece, with the inside on its left. */
  edge: [Spot, Spot][];
}

/** Cuts a piece of the skin in two along the line where a field is 0. */
function cut(all: Triangle[], field: Field, size = 0.02): Cut {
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
  (...by: Point3): Move =>
  ({ at }) =>
    at.clone().add(v(by));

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

/** The wall round a hole, from the skin to wherever `move` goes. */
function wall(
  edge: [Spot, Spot][],
  field: Field,
  move: Move,
  from: Move = sunk(0),
  isOutside = false,
): BufferGeometry {
  /** Straight at the middle of the hole, or away from it round a lamp. */
  const facing = ({ at }: Spot) => {
    const step = (x: number, y: number, z: number) => {
      const by = new Vector3(x, y, z).multiplyScalar(0.0005);
      return field(at.clone().sub(by)) - field(at.clone().add(by));
    };
    const way = new Vector3(step(1, 0, 0), step(0, 1, 0), step(0, 0, 1));
    return way.normalize().multiplyScalar(isOutside ? -1 : 1);
  };
  const [corners, normals]: Vector3[][] = [[], []];
  for (const [a, b] of edge) {
    const [p, q] = isOutside ? [b, a] : [a, b];
    corners?.push(from(p), from(q), move(q), from(p), move(q), move(p));
    normals?.push(...[p, q, q, p, q, p].map(facing));
  }
  return withNormals(corners ?? [], normals ?? []);
}

/** A rectangle with round corners, from how far away its middle is. */
const pill = (a: number, b: number, wide: number, high: number, r: number) => {
  const [x, y] = [Math.abs(a) - wide + r, Math.abs(b) - high + r];
  return (
    Math.hypot(Math.max(x, 0), Math.max(y, 0)) + Math.min(Math.max(x, y), 0) - r
  );
};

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

// ------------------------------------------------------------ holes in the skin

/** Cuts a hole and throws away what was in it. */
function open(field: Field, size?: number): Cut {
  const done = cut(skin, field, size);
  skin = done.outside;
  return done;
}

// The arches, with a lip that turns in towards the tyre.
const ARCH = TYRE.radius + 0.042;
for (const axle of [FRONT, REAR]) {
  const field: Field = ({ x, y, z }) =>
    y < 0.4 ? 1 : Math.hypot(x - axle, z - TYRE.radius) - ARCH;
  const { edge } = open(field, 0.06);
  body.both("crimson", wall(edge, field, pushed(0, -0.03, 0)));
}

// The cockpit is an oval with square shoulders.
const LIP = 0.018;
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
const { inside: overCockpit, edge: cockpitEdge } = open(cockpit, 0.055);
body.both("crimson", wall(cockpitEdge, cockpit, sunk(LIP)));

/** A dark hollow in the skin, `depth` deep. */
function hollow(
  field: Field,
  depth: number,
  floor: Colour,
  sides: Colour,
  size: number,
): Cut {
  const done = open(field, size);
  body.both(sides, wall(done.edge, field, sunk(depth)));
  body.both(floor, shapeOf(done.inside, sunk(depth)));
  return done;
}

// Two letterbox lamps with a thin band between them.
const LAMP = { y: 0.5, z: 0.432, wide: 0.14, high: 0.042 };
const lamps: Field = ({ x, y, z }) =>
  x < 1.5
    ? 1
    : Math.min(
        pill(y - LAMP.y, z - LAMP.z, LAMP.wide, LAMP.high, LAMP.high - 0.004),
        Math.max(Math.abs(z - LAMP.z) - 0.011, y - LAMP.y),
      );
const mouth: Field = ({ x, y, z }) =>
  x < 1.7 ? 1 : pill(y, z - 0.332 - 0.25 * y * y, 0.155, 0.024, 0.022);

const face = hollow(lamps, 0.03, "visor", "visor", 0.022);
{
  const glow: Field = ({ y, z }) =>
    Math.min(
      pill(y - LAMP.y + 0.056, z - LAMP.z, 0.058, 0.024, 0.021),
      pill(y - LAMP.y - 0.068, z - LAMP.z, 0.048, 0.024, 0.021),
    );
  const { inside, edge } = cut(face.inside, glow, 0.016);
  body.both("light", shapeOf(inside, sunk(0.014)));
  body.both("metal", wall(edge, glow, sunk(0.03), sunk(0.014), true));
}
hollow(mouth, 0.12, "carbon", "carbon", 0.022);

// The scoop in the side ends in a crescent that lies round the rear arch, like the
// next ring of a ripple. Its floor starts level with the skin and runs in deeper
// towards the wheel, so there is no edge for the air to trip on.
const fromArch = ({ x, z }: Vector3) =>
  Math.hypot(x - REAR, z - TYRE.radius) - ARCH;
const intake: Field = (at) => {
  if (at.y < 0.5 || at.x < REAR) return 1;
  const turn = Math.atan2(at.z - TYRE.radius, at.x - REAR);
  return pill(fromArch(at) - 0.14, 0.48 * (turn - 0.4), 0.056, 0.17, 0.054);
};
{
  const { inside, edge } = open(intake, 0.03);
  const ramp: Move = (spot) =>
    sunk(0.002 + 4.2 * Math.max(0.2 - fromArch(spot.at), 0) ** 1.6)(spot);
  body.both("carbon", wall(edge, intake, ramp));
  body.both("carbon", shapeOf(inside, ramp));
}

// The dark panel in the tail, with two wide lamps and the exhaust between them.
const tailPanel: Field = ({ x, y, z }) =>
  x > -1.5 ? 1 : pill(y, z - 0.545, 0.665, 0.08, 0.07);
const tail = hollow(tailPanel, 0.035, "visor", "carbon", 0.035);
{
  const glow: Field = ({ y, z }) =>
    pill(y - 0.415, z - 0.556, 0.205, 0.026, 0.024);
  const { inside, edge } = cut(tail.inside, glow, 0.022);
  body.both("tail", shapeOf(inside, sunk(0.012)));
  body.both("carbon", wall(edge, glow, sunk(0.035), sunk(0.012), true));
}
const PIPE: Point3 = [-2.1, 0, 0.545];
/** Something turned on a lathe, from pairs of radius and how far back it is. */
const backwards = (profile: Point2[], [x, y, z]: Point3, segments = 32) =>
  turned(profile, segments)
    .rotateZ(Math.PI / 2)
    .translate(x, y, z);
body.add(
  "metal",
  backwards(
    [
      [0.052, -0.1],
      [0.052, -0.004],
      [0.049, 0],
      [0.045, -0.004],
      [0.043, -0.05],
    ],
    PIPE,
  ),
);
body.add(
  "suit",
  backwards(
    [
      [0.043, -0.05],
      [0.0001, -0.052],
    ],
    PIPE,
  ),
);

// The engine breathes out between the humps, through slats that lean back.
const vent: Field = ({ x, y, z }) =>
  z < 0.6 ? 1 : pill(x + 1.1, y, 0.37, 0.15, 0.1);
hollow(vent, 0.03, "suit", "carbon", 0.04);
for (let i = 0; i < 7; i++) {
  const x = -0.82 - i * 0.095;
  const wide = i === 0 || i === 6 ? 0.26 : 0.29;
  const { at } = land("top", x, 0);
  body.add("carbon", box([0.07, wide, 0.004], [x, 0, at.z - 0.009], -0.26));
}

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
    // The edge of the blade is a thin line in the colour of the details.
    body.both(
      k === 4 ? "marking" : "carbon",
      sheet(rows.map((points) => points.slice(k, k + 2))),
    );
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
          .slice(2)
          .map((point) => [
            point,
            new Vector3(point.x, points?.[0]?.y, point.z),
          ]),
        i === 0,
      ),
    ),
  );
}
const keel = Array.from({ length: 25 }, (_, i) => mix(-2.06, 2.08, i / 24));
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
  const ring = Array.from({ length: 33 }, (_, i) => {
    const angle = mix(start, Math.PI - start, i / 32);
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
    "suit",
    sheet(
      ring.map(([x, z]) => {
        const { at } = land("side", x, Math.max(z, 0.24));
        // From behind the lip of the arch.
        return [new Vector3(x, at.y - 0.028, z), new Vector3(x, WELL, z)];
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
const turns = Array.from({ length: 41 }, (_, i) => (i / 40) * Math.PI);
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
    lining(turn, top.z - 0.035, -0.008, false),
    lining(turn, 0.52, -0.004, true),
    lining(turn, 0.24, -0.02, true),
    lining(turn, 0.155, -0.05, true),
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
body.add("crimson", sheet(linings.map((line) => line.slice(0, 2))));
body.add("suit", sheet(linings.map((line) => line.slice(1))));
body.add(
  "suit",
  sheet(
    linings.map((line) => {
      const { x, y, z } = line.at(-1) as Vector3;
      return [new Vector3(x, y, z), new Vector3(x, 0, z)];
    }),
  ),
);

// The top of the dash is what the cockpit cut out of the skin, a little lower.
const DASH = 0.43;
{
  const field: Field = ({ x }) => DASH - x;
  const { inside, edge } = cut(overCockpit, field, 0.04);
  body.both("suit", shapeOf(inside, sunk(LIP - 0.002)));
  body.both(
    "suit",
    wall(edge, field, pushed(0.012, 0, -0.06), sunk(LIP - 0.002), true),
  );
}
const dashRows = Array.from({ length: 25 }, (_, i) => {
  const y = mix(0.606, -0.606, i / 24);
  const { at } = land("top", DASH, Math.abs(y));
  return { y, z: at.z - LIP };
});
body.add(
  "suit",
  tube(
    dashRows.map(({ y, z }): Point3 => [DASH + 0.002, y, z - 0.012]),
    0.016,
    32,
    10,
  ),
  sheet(
    dashRows.map(({ y, z }) =>
      (
        [
          [0.008, 0.105],
          [0.05, 0.155],
          [0.14, 0.19],
        ] as Point2[]
      ).map(([x, down]) => new Vector3(DASH + x, y, z - down)),
    ),
    true,
  ),
);
// A painted band runs right across it.
body.add(
  "crimson",
  sheet(
    dashRows.map(({ y, z }) =>
      [0.022, 0.05, 0.08, 0.106].map(
        (down, k) =>
          new Vector3(
            DASH - ([0.004, 0.012, 0.01, -0.004][k] as number),
            y,
            z - down,
          ),
      ),
    ),
    true,
  ),
);
for (const y of [0.5, 0.12, -0.12, -0.5]) {
  const { at } = land("top", DASH, Math.abs(y));
  const middle = [DASH - 0.012, y, at.z - LIP - 0.062] as const;
  // A round air vent.
  body.add(
    "metal",
    backwards(
      [
        [0.029, -0.02],
        [0.029, 0.006],
        [0.026, 0.009],
        [0.022, 0.004],
      ],
      [...middle],
      24,
    ),
  );
  body.add(
    "visor",
    backwards(
      [
        [0.022, 0.004],
        [0.0001, 0.002],
      ],
      [...middle],
      24,
    ),
  );
}

// The tunnel between the seats, with the gear lever.
const tunnel = Array.from({ length: 25 }, (_, i) => {
  const x = mix(0.62, -0.54, i / 24);
  const top = smooth([-0.5, -0.2, 0.2, 0.5], [0.33, 0.35, 0.4, 0.5], x);
  return (
    [
      [0.1, 0.15],
      [0.088, top - 0.05],
      [0.078, top - 0.014],
      [0.055, top],
      [0, top + 0.004],
      [-0.055, top],
      [-0.078, top - 0.014],
      [-0.088, top - 0.05],
      [-0.1, 0.15],
    ] as Point2[]
  ).map(([y, z]) => new Vector3(x, y, z));
});
body.add("carbon", sheet(tunnel));
// The steering column.
body.add("gunmetal", rod([0.25, SEAT, 0.662], [0.5, SEAT, 0.55], 0.016, 12));
body.add(
  "suit",
  new CylinderGeometry(0.018, 0.045, 0.06, 20)
    .rotateX(Math.PI / 2)
    .translate(0.13, 0, 0.405),
);
body.add("metal", rod([0.13, 0, 0.42], [0.115, 0, 0.53], 0.0065));
body.add("chalk", ball([0.114, 0, 0.545], [0.023, 0.023, 0.026], 16));

// -------------------------------------------------------------------- the seats

/** From the front of the cushion to the top: x, z, half the width, and the sides. */
const SEAT_LINE = [
  [0.235, 0.245, 0.2, 0.005],
  [0.225, 0.29, 0.212, 0.012],
  [0.17, 0.3, 0.218, 0.035],
  [0.04, 0.268, 0.222, 0.055],
  [-0.09, 0.238, 0.22, 0.062],
  [-0.18, 0.258, 0.212, 0.066],
  [-0.245, 0.35, 0.21, 0.08],
  [-0.305, 0.5, 0.215, 0.092],
  [-0.355, 0.64, 0.212, 0.08],
  [-0.395, 0.75, 0.165, 0.04],
  [-0.424, 0.835, 0.135, 0.02],
  [-0.438, 0.888, 0.116, 0.008],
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
const seatRow = (up: number, lift: number) =>
  Array.from({ length: 11 }, (_, k) => onSeat(up, 1 - k / 5, lift));
const steps = (from: number, to: number, count: number) =>
  Array.from({ length: count + 1 }, (_, i) => mix(from, to, i / count));
/** A cushion that swells out of the shell between these two places. */
const cushion = (from: number, to: number, width: number) =>
  sheet(
    steps(0, 10, 10).map((i) =>
      Array.from({ length: 11 }, (_, k) => {
        // Closer together near its edges, where it bends most.
        const [a, b] = [
          (i / 5 - 1) * (Math.PI / 2),
          (k / 5 - 1) * (Math.PI / 2),
        ];
        const swell = Math.sqrt(Math.max(Math.cos(a) * Math.cos(b), 0));
        const middle = (from + to) / 2;
        return onSeat(
          middle + ((to - from) / 2) * Math.sin(a),
          -width * Math.sin(b),
          -0.006 + 0.028 * swell,
        );
      }),
    ),
  );
/** A strap on the seat, through places given as `up` and `side`, like its width. */
const strap = (points: Point2[], [high, wide]: Point2) =>
  facing(
    sheet(
      closely(points, 0.3).map(([up, side]) =>
        [1, -1].map((edge) =>
          onSeat(up + edge * high, side + edge * wide, 0.027),
        ),
      ),
    ),
    new Vector3(1, 0, 1),
  );
for (const y of [SEAT, -SEAT]) {
  const add = (colour: Colour, ...shapes: BufferGeometry[]) =>
    body.add(colour, ...shapes.map((shape) => shape.translate(0, y, 0)));
  const ups = steps(0.03, TOP, 20);
  const edges = [1, -1].map((side) =>
    sheet(
      ups.map((up) => [onSeat(up, side, -0.018), onSeat(up, side)]),
      side < 0,
    ),
  );
  // A bare painted shell with loose cushions in it.
  add(
    "crimson",
    sheet(ups.map((up) => seatRow(up, 0))),
    sheet(
      ups.map((up) => seatRow(up, -0.018)),
      true,
    ),
    ...edges,
    sheet([seatRow(TOP, 0), seatRow(TOP, -0.018)]),
    sheet([seatRow(0.03, -0.018), seatRow(0.03, 0)]),
  );
  add(
    "suit",
    cushion(0.7, 4.9, 0.7),
    cushion(5.2, 8.3, 0.68),
    cushion(9.1, 10.8, 0.78),
  );
  // The belts lie on the empty seat. The driver's go over the suit, further down.
  if (y > 0) continue;
  add(
    "marking",
    ...[1, -1].flatMap((side) => [
      strap(
        [
          [8.9, side * 0.42],
          [7, side * 0.32],
          [4.4, side * 0.12],
        ],
        [0, 0.115],
      ),
      strap(
        [
          [4.7, side * 0.85],
          [4.3, side * 0.1],
        ],
        [0.17, 0],
      ),
    ]),
  );
  add(
    "metal",
    ball(onSeat(4.25, 0, 0.026).toArray() as Point3, [0.028, 0.028, 0.012], 14),
  );
}

// ------------------------------------------------------------------- the driver

const HEAD: Point3 = [-0.235, SEAT, 0.935];
{
  /** The helmet is made for the middle of a car, so it moves to the seat. */
  class Seated extends Part {
    override add(colour: Colour, ...shapes: BufferGeometry[]) {
      body.add(colour, ...shapes.map((shape) => shape.translate(0, SEAT, 0)));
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
  0.05,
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
  const rows = steps(0, 1, 44).map((t) => {
    const at = path.getPoint(t);
    const along = path.getTangent(t);
    const out = new Vector3(0, along.z, -along.y).multiplyScalar(-1);
    // A flat oval, wide along the car. It leans back a little, and spreads where
    // it stands on the body.
    const foot = 1 + 14 * Math.max(0.17 - Math.min(t, 1 - t), 0) ** 1.5;
    return steps(0, 2 * Math.PI, 10).map((turn) =>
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
const screen = steps(-WRAP, WRAP, 48).map((turn) => {
  const [x, y] = round(turn, 0.055);
  const { at } = land("top", x, Math.abs(y));
  const high = 0.1 * Math.cos((turn / WRAP) * (Math.PI / 2)) ** 0.6 + 0.004;
  const middle = Math.cos(turn);
  return steps(0, 1, 5).map((up) => {
    // It leans back most at the front, and bulges a little.
    const lean = high * up * (1.45 - 0.25 * up);
    return new Vector3(
      x - lean * Math.max(middle, 0) - 0.02 * up,
      y - 0.35 * lean * Math.sin(turn),
      at.z - 0.001 + high * up,
    );
  });
});
body.add("visor", sheet(screen));
const along = (k: number, down = 0) =>
  screen.map((line) => {
    const { x, y, z } = line.at(k) as Vector3;
    return [x, y, z - down] as Point3;
  });
body.addWhole("carbon", tube(along(-1), 0.0075, 48, 6));
body.add("suit", tube(along(0, 0.001), 0.008, 48, 6));
for (const [x, y, z] of [along(0)[0], along(0).at(-1)] as Point3[]) {
  body.add("suit", ball([x - 0.008, y, z], [0.02, 0.0105, 0.0105], 10));
}

// ---------------------------------------------------------------------- mirrors

for (const side of [1, -1]) {
  const at: Point3 = [0.35, side * 0.89, 0.785];
  const rows = steps(0, 1, 6).map((share) =>
    steps(0, 2 * Math.PI, 20).map((turn) => {
      // Half an egg, open towards the driver.
      const [out, ahead] = [
        Math.cos((share * Math.PI) / 2),
        0.06 * Math.sin((share * Math.PI) / 2),
      ];
      return new Vector3(
        at[0] + ahead,
        at[1] + 0.08 * out * Math.cos(turn),
        at[2] + 0.046 * out * Math.sin(turn),
      );
    }),
  );
  const ring = (size: number, x: number) =>
    steps(0, 2 * Math.PI, 24)
      .slice(0, -1)
      .map(
        (turn): Point3 => [
          at[0] + x,
          at[1] - 0.08 * size * Math.cos(turn),
          at[2] + 0.046 * size * Math.sin(turn),
        ],
      );
  body.add("crimson", sheet(rows, true));
  body.add("carbon", panel(...ring(1, 0)));
  body.add("metal", panel(...ring(0.88, -0.002)));
  const foot = land("side", 0.42, 0.655).at;
  body.add(
    "carbon",
    tube(
      [
        [foot.x, side * (foot.y - 0.01), foot.z],
        [0.405, side * (foot.y + 0.022), 0.69],
        [0.372, side * 0.88, 0.76],
      ],
      0.009,
      12,
    ),
  );
}

// ------------------------------------------------- where panels meet, and the logo

/** A thin dark line on the skin. One drawn from the side goes on both sides. */
function seam(look: keyof typeof LOOKS, points: Point2[], isClosed = false) {
  const line = stroke(points, 0.0045, drawnOn(look), isClosed);
  if (look === "side") body.both("suit", line);
  else body.add("suit", line);
}
/** A smooth line through these points. */
const curved = (points: Point2[], count: number) =>
  new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0)))
    .getSpacedPoints(count)
    .map(({ x, y }): Point2 => [x, y]);
/** A rectangle with round corners, as a line. */
function oval(x: number, y: number, long: number, wide: number, r: number) {
  const line = [0, 1, 2, 3].flatMap((k) => {
    const start = (k * Math.PI) / 2;
    return arc(
      x + (k === 0 || k === 3 ? long - r : r - long),
      y + (k < 2 ? wide - r : r - wide),
      r,
      start,
      start + Math.PI / 2,
    ).filter((_, i) => i % 4 === 0);
  });
  return closely([...line, line[0] as Point2], 0.05).slice(0, -1);
}
// The lids at the front and the back, and the doors.
// The front one goes from lamp to lamp. It is drawn from the front as far as the
// skin faces that way, and then from the top.
const rise = [0.47, 0.49, 0.51, 0.53].map((z): Point2 => [0.485, z]);
const bend = land("front", ...(rise.at(-1) as Point2)).at;
const lid = curved(
  [
    [bend.x, bend.y],
    [1.9, 0.497],
    [1.7, 0.527],
    [1.4, 0.55],
    [1.1, 0.545],
    [0.9, 0.49],
    [0.835, 0.33],
    [0.82, 0.12],
  ],
  34,
);
seam("front", rise);
seam(
  "front",
  rise.map(([y, z]) => [-y, z]),
);
seam("top", [
  ...lid,
  [0.82, 0],
  ...lid.toReversed().map(([x, y]): Point2 => [x, -y]),
]);
seam("top", oval(-1.17, 0, 0.6, 0.55, 0.16), true);
seam(
  "side",
  curved(
    [
      [0.5, 0.672],
      [0.575, 0.55],
      [0.6, 0.4],
      [0.575, 0.3],
      [0.48, 0.258],
      [0.2, 0.255],
      [-0.1, 0.255],
      [-0.33, 0.258],
      [-0.44, 0.3],
      [-0.478, 0.4],
      [-0.46, 0.55],
      [-0.4, 0.7],
    ],
    56,
  ),
);
// The filler cap, on the right behind the seats.
for (const [colour, radius, lift] of [
  ["visor", 0.054, 0.004],
  ["metal", 0.049, 0.0055],
  ["gunmetal", 0.026, 0.007],
] as const) {
  body.add(colour, dot(-0.93, -0.7, radius, drawnOn("top", lift)));
}
// The logo on the doors, low down behind the front wheel.
{
  const scale = 0.36 / 679;
  const { at, out } = drawnOn("side");
  logo(body, { out, at: (x, y) => at(0.53 - x * scale, 0.45 - y * scale) });
  // It reads from left to right on the other side too.
  logo(body, {
    out: flipped(out),
    at: (x, y) => flipped(at(0.17 + x * scale, 0.45 - y * scale)),
  });
}

// -------------------------------------------------------------------- wheels

/** Seven spokes that flow into the rim. */
function addSpokes(wheel: Part, { radius, face }: Rim) {
  const count = 7;
  const at = (r: number, angle: number) =>
    new Vector3(r * Math.cos(angle), r * Math.sin(angle), 0);
  const shape = new Shape(
    arc(0, 0, radius, 0, 2 * Math.PI).map(([x, y]) => new Vector2(x, y)),
  );
  for (let i = 0; i < count; i++) {
    const middle = ((i + 0.5) / count) * 2 * Math.PI;
    /** Half of the hole, leaving this much of a spoke beside it, m. */
    const half = (r: number, spoke: number) => Math.PI / count - spoke / r;
    const hole = new CatmullRomCurve3(
      [
        at(0.066, middle),
        at(0.085, middle + half(0.085, 0.016)),
        at(0.13, middle + half(0.13, 0.0135)),
        at(0.172, middle + half(0.172, 0.0165)),
        at(0.19, middle + 0.5 * half(0.19, 0.02)),
        at(0.193, middle),
        at(0.19, middle - 0.5 * half(0.19, 0.02)),
        at(0.172, middle - half(0.172, 0.0165)),
        at(0.13, middle - half(0.13, 0.0135)),
        at(0.085, middle - half(0.085, 0.016)),
      ],
      true,
      "centripetal",
    ).getPoints(17);
    shape.holes.push(new Path(hole.map(({ x, y }) => new Vector2(x, y))));
  }
  const spokes = new ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelSize: 0.003,
    bevelThickness: 0.005,
    bevelOffset: -0.003,
    bevelSegments: 1,
    curveSegments: 1,
  }).rotateX(Math.PI / 2);
  const places = spokes.getAttribute("position");
  for (let i = 0; i < places.count; i++) {
    // Dished, so that the middle sits further in than the rim.
    const out = Math.hypot(places.getX(i), places.getZ(i)) / radius;
    places.setY(i, places.getY(i) + face - 0.034 * (1 - out ** 2));
  }
  wheel.add("metal", toCreasedNormals(spokes, 0.6));
  wheel.add(
    "marking",
    new CylinderGeometry(0.026, 0.03, 0.014, 24).translate(0, face - 0.035, 0),
  );
  wheel.add(
    "gunmetal",
    ...Array.from({ length: 5 }, (_, i) => {
      const angle = (i / 5) * 2 * Math.PI;
      return new CylinderGeometry(0.0065, 0.0065, 0.012, 6).translate(
        0.043 * Math.cos(angle),
        face - 0.036,
        0.043 * Math.sin(angle),
      );
    }),
  );
}

// ------------------------------------------------------------------ writing

await finishCar(
  "Tarn",
  "road-tarn.glb",
  body,
  spec,
  () => makeWheel(TYRE, addSpokes),
  {
    column: [0.21, SEAT, 0.68],
    lean: 0.42,
    eyes: [HEAD[0] + 0.06, SEAT, HEAD[2] + 0.02],
    elbow: [-0.05, 0.22, 0.55],
  },
  [{ at: PIPE, out: [-1, 0, 0.1] }],
);
