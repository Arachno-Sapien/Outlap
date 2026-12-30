// Builds Perigee, the mid-engined road car, and writes it to
// assets/cars/road-perigee.glb. Run it with `node tools/make-perigee.ts`.
//
// It is an original design, drawn out of arcs like the paths of satellites: one
// from the nose over the cabin to the tail, and one along each side that curls
// into the air intake.
import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Vector3,
} from "three";
import { MeshoptSimplifier } from "three/addons/libs/meshopt_simplifier.module.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import spec from "../../cars/road-perigee.json" with { type: "json" };
import {
  addHelmet,
  box,
  type Colour,
  facing,
  logo,
  mirrored,
  mix,
  Part,
  type Placing,
  type Point2,
  type Point3,
  panel,
  plate,
  rod,
  sheet,
  tube,
} from "./build.ts";
import { suitOver } from "./glove.ts";
import { finishCar, makeWheel, turned } from "./road.ts";

const FRONT = spec.chassis.wheelbase / 2;
const REAR = -FRONT;
const { radius: TYRE } = spec.tyres;

await MeshoptSimplifier.ready;
/**
 * The same shape without the triangles that it can do without, where it hardly
 * bends. No surface moves by more than `error` metres, and no reflection turns by
 * more than `error` / 0.012 radians.
 */
function thin(shape: BufferGeometry, error: number): BufferGeometry {
  const plain = shape.clone();
  plain.deleteAttribute("uv");
  const whole = mergeVertices(plain, 1e-5);
  const [fewer] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(whole.index?.array ?? []),
    new Float32Array(whole.getAttribute("position").array),
    3,
    new Float32Array(whole.getAttribute("normal").array),
    3,
    [0.012, 0.012, 0.012],
    null,
    0,
    error,
    ["ErrorAbsolute"],
  );
  return whole.setIndex(new BufferAttribute(fewer, 1));
}

/** Everything that goes on the body is thinned on its way. */
class Light extends Part {
  /** How far a surface may move, m. More for what is hard to see. */
  error = 0.0002;
  override add(colour: Colour, ...shapes: BufferGeometry[]) {
    return super.add(colour, ...shapes.map((one) => thin(one, this.error)));
  }
  override both(colour: Colour, ...shapes: BufferGeometry[]) {
    // Mirrored after thinning, so that both halves meet in the middle.
    const few = shapes.map((one) => thin(one, this.error));
    return super.add(colour, ...few, ...few.map(mirrored));
  }
}
const body = new Light();

const [SIDE, INWARDS] = [new Vector3(0, 1, 0), new Vector3(0, -1, 0)];
const [UP, DOWN] = [new Vector3(0, 0, 1), new Vector3(0, 0, -1)];
const [AHEAD, BACK] = [new Vector3(1, 0, 0), new Vector3(-1, 0, 0)];

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);
const steps = (from: number, to: number, count: number) =>
  Array.from({ length: count + 1 }, (_, i) => mix(from, to, i / count));
const spots = (points: Vector3[]) =>
  points.map((point) => point.toArray() as Point3);

// ---------------------------------------------------------------- the shell

/**
 * The left half of the body as a net of points, from the nose to the tail. Each
 * row goes from the sill up the side, over the wing and the glass to the middle.
 * The skin is pulled towards the points without touching them, which is what
 * makes it smooth everywhere. Where the nose turns the corner, a point has an x of
 * its own.
 */
// biome-ignore format: a table is easier to compare in columns
const NET: [x: number, ...[y: number, z: number, x?: number][]][] = [
  // x, then the sill, three up the side, the shoulder, the belt, the glass, the rail and the roof
  [2.19, [0.885, 0.112, 1.92], [0.865, 0.108, 1.935], [0.82, 0.105], [0.74, 0.105], [0.63, 0.105], [0.5, 0.105], [0.38, 0.105], [0.25, 0.105], [0.12, 0.105], [0, 0.105]],
  [2.26, [0.918, 0.117, 1.888], [0.93, 0.165, 1.915], [0.91, 0.205, 1.958], [0.855, 0.215], [0.75, 0.215], [0.6, 0.215], [0.45, 0.215], [0.3, 0.215], [0.14, 0.215], [0, 0.215]],
  [2.275, [0.936, 0.12, 1.84], [0.955, 0.212, 1.875], [0.942, 0.3, 1.932], [0.89, 0.345], [0.79, 0.352], [0.62, 0.345], [0.46, 0.34], [0.31, 0.34], [0.15, 0.34], [0, 0.34]],
  [2.17, [0.944, 0.121, 1.775], [0.968, 0.225, 1.805], [0.96, 0.345], [0.915, 0.43], [0.82, 0.465], [0.645, 0.435], [0.475, 0.415], [0.315, 0.408], [0.15, 0.408], [0, 0.408]],
  [1.98, [0.947, 0.12], [0.975, 0.225], [0.973, 0.37], [0.94, 0.52], [0.843, 0.61], [0.655, 0.545], [0.48, 0.5], [0.32, 0.487], [0.15, 0.488], [0, 0.488]],
  [1.75, [0.95, 0.12], [0.985, 0.23], [0.99, 0.41], [0.97, 0.62], [0.855, 0.748], [0.655, 0.63], [0.48, 0.565], [0.32, 0.55], [0.15, 0.555], [0, 0.555]],
  [1.45, [0.95, 0.12], [0.99, 0.24], [1.01, 0.46], [1.0, 0.7], [0.86, 0.855], [0.665, 0.718], [0.49, 0.618], [0.32, 0.6], [0.15, 0.606], [0, 0.606]],
  [1.15, [0.95, 0.12], [0.985, 0.24], [1.0, 0.45], [0.985, 0.69], [0.85, 0.855], [0.69, 0.73], [0.56, 0.668], [0.39, 0.672], [0.17, 0.69], [0, 0.69]],
  [0.85, [0.94, 0.12], [0.955, 0.24], [0.945, 0.44], [0.925, 0.65], [0.835, 0.8], [0.735, 0.755], [0.67, 0.775], [0.52, 0.826], [0.22, 0.852], [0, 0.852]],
  [0.5, [0.925, 0.12], [0.94, 0.24], [0.915, 0.43], [0.9, 0.62], [0.84, 0.76], [0.765, 0.77], [0.7, 0.87], [0.56, 1.0], [0.24, 1.035], [0, 1.035]],
  [0.15, [0.925, 0.12], [0.94, 0.24], [0.915, 0.43], [0.9, 0.62], [0.85, 0.765], [0.77, 0.785], [0.69, 0.92], [0.555, 1.08], [0.25, 1.12], [0, 1.12]],
  [-0.2, [0.93, 0.12], [0.95, 0.24], [0.935, 0.44], [0.92, 0.65], [0.865, 0.79], [0.775, 0.805], [0.69, 0.93], [0.55, 1.095], [0.24, 1.135], [0, 1.135]],
  [-0.55, [0.94, 0.12], [0.965, 0.24], [0.965, 0.45], [0.955, 0.67], [0.89, 0.835], [0.775, 0.835], [0.66, 0.93], [0.51, 1.07], [0.23, 1.105], [0, 1.105]],
  [-0.95, [0.95, 0.12], [0.99, 0.24], [1.01, 0.47], [1.005, 0.74], [0.915, 0.92], [0.75, 0.87], [0.6, 0.915], [0.44, 1.005], [0.21, 1.035], [0, 1.035]],
  [-1.35, [0.95, 0.12], [1.0, 0.24], [1.03, 0.48], [1.025, 0.76], [0.92, 0.96], [0.73, 0.875], [0.55, 0.875], [0.37, 0.925], [0.18, 0.95], [0, 0.95]],
  [-1.75, [0.95, 0.125], [0.995, 0.25], [1.02, 0.48], [1.01, 0.72], [0.9, 0.9], [0.71, 0.84], [0.53, 0.84], [0.35, 0.86], [0.18, 0.875], [0, 0.875]],
  [-2.05, [0.92, 0.16], [0.97, 0.28], [0.985, 0.48], [0.97, 0.68], [0.87, 0.82], [0.7, 0.82], [0.52, 0.825], [0.35, 0.83], [0.18, 0.835], [0, 0.835]],
  [-2.24, [0.89, 0.19], [0.925, 0.32], [0.935, 0.49], [0.92, 0.66], [0.84, 0.78], [0.68, 0.8], [0.51, 0.81], [0.34, 0.815], [0.17, 0.815], [0, 0.815]],
];

/** Two points close together pull the skin into a tighter curve. */
const TIGHT = [4, 5, 7];
const tightened = (row: Vector3[]) =>
  row.flatMap((point, i) => {
    if (!TIGHT.includes(i)) return [point];
    const towards = (k: number) => point.clone().lerp(row[k] as Vector3, 0.22);
    return [towards(i - 1), towards(i + 1)];
  });

/** Seen from above, the nose and the tail are arcs too. */
const swept = (x: number, y: number) =>
  x -
  0.36 * clamp((x - 1.2) / 0.9) * y ** 2 +
  0.16 * clamp((-x - 1.6) / 0.6) * y ** 2;
let points = NET.map(([x, ...row]) =>
  tightened(
    row.map(([y, z, own], i) => {
      // Level next to the middle, or the two halves would meet in a ridge.
      const isNext = i === row.length - 2;
      return new Vector3(own ?? swept(x, isNext ? 0 : y), y, z);
    }),
  ),
);
// Takes the waves out of the net along the car, which would show as lumps in what
// it reflects. Each point goes a little towards the curve through its neighbours.
for (let round = 0; round < 6; round++) {
  const old = points;
  points = old.map((row, i) =>
    row.map((point, j) => {
      const near = [i - 2, i - 1, i + 1, i + 2].map((k) => old[k]?.[j]);
      if (i < 4 || near.some((one) => !one)) return point;
      const [a, b, c, d] = near as [Vector3, Vector3, Vector3, Vector3];
      const curve = b.clone().add(c).multiplyScalar(4).sub(a).sub(d);
      return point.clone().lerp(curve.divideScalar(6), 0.25);
    }),
  );
}
const POINTS = points;
const LAST_T = POINTS.length - 3;
const LAST_U = (POINTS[0]?.length ?? 0) - 3;

/**
 * How hard four neighbouring points pull, for a cubic B-spline that starts on the
 * first point and ends on the last. The pull goes over to the next point bit by
 * bit, which is worked out from flat steps up to cubic curves.
 */
function pulls(last: number, at: number): [first: number, shares: number[]] {
  const span = Math.min(Math.floor(at), last - 1);
  const knot = (i: number) => Math.min(Math.max(i, 0), last);
  let shares = [1];
  for (let degree = 1; degree <= 3; degree++) {
    const next = Array.from({ length: degree + 1 }, () => 0);
    shares.forEach((share, i) => {
      const from = knot(span + 1 - degree + i);
      const to = knot(span + 1 + i);
      const over = (share * (at - from)) / (to - from);
      next[i] = (next[i] as number) + share - over;
      next[i + 1] = (next[i + 1] as number) + over;
    });
    shares = next;
  }
  return [span, shares];
}

/**
 * Something to cut pieces out of. Its places go from the front to the back with
 * `t`, or on the back of the car from left to right, and upwards with `u`.
 */
interface Skin {
  at(t: number, u: number): Vector3;
  ts: number[];
  us: number[];
}

/** The skin of the car. `u` runs from the sill to the middle of the roof. */
const shell: Skin = {
  at(t, u) {
    const [row, along] = pulls(LAST_T, t);
    const [column, across] = pulls(LAST_U, u);
    const at = new Vector3();
    along.forEach((a, i) => {
      across.forEach((b, j) => {
        at.addScaledVector(POINTS[row + i]?.[column + j] as Vector3, a * b);
      });
    });
    return at;
  },
  // Closer together at the vent behind the wheel, which has thin tips.
  ts: [
    ...steps(0, 13.3, 168),
    ...steps(13.3, 14.6, 40).slice(1),
    ...steps(14.6, LAST_T, 6).slice(1),
  ],
  us: steps(0, LAST_U, 80),
};

/** Which way a skin faces. */
function outOf({ at, ts, us }: Skin, t: number, u: number): Vector3 {
  const h = 2e-3;
  const within = (value: number, grid: number[]) =>
    Math.min(Math.max(value, grid[0] as number), grid.at(-1) as number);
  const back = at(within(t + h, ts), u).sub(at(within(t - h, ts), u));
  const up = at(t, within(u + h, us)).sub(at(t, within(u - h, us)));
  return back.cross(up).normalize();
}

/** Above 0 where a piece of a skin stays. The skin faces `out` there. */
type Cut = (at: Vector3, out?: Vector3) => number;

/** Where a cut grows fastest, and by how much for every metre. */
function slope(cut: Cut, at: Vector3): Vector3 {
  const h = 1e-4;
  const along = (axis: Vector3) =>
    (cut(at.clone().addScaledVector(axis, h)) -
      cut(at.clone().addScaledVector(axis, -h))) /
    (2 * h);
  return new Vector3(along(AHEAD), along(SIDE), along(UP));
}

const not =
  (cut: Cut): Cut =>
  (at, out) =>
    -cut(at, out);
const all =
  (...cuts: Cut[]): Cut =>
  (at, out) =>
    Math.min(...cuts.map((cut) => cut(at, out)));
/** The same cut, `by` metres further in, measured along the skin. */
const inset =
  (cut: Cut, by: number): Cut =>
  (at, out) => {
    const steep = slope(cut, at);
    if (out) steep.addScaledVector(out, -steep.dot(out));
    return cut(at) / Math.max(steep.length(), 0.1) - by;
  };

/** A place, and which way the skin faces there. */
interface Place {
  at: Vector3;
  out: Vector3;
}
/** A place on an edge, and which way the piece is from there. */
interface Spot extends Place {
  into: Vector3;
}
/** The line where something was cut, in pairs of places. */
type Edge = [Spot, Spot][];

const withNormals = (positions: Vector3[], normals: Vector3[]) => {
  const flat = (list: Vector3[]) =>
    new BufferAttribute(
      new Float32Array(list.flatMap((one) => one.toArray())),
      3,
    );
  return new BufferGeometry()
    .setAttribute("position", flat(positions))
    .setAttribute("normal", flat(normals));
};

/**
 * A piece of a skin, cut out along the line where `keep` is 0. `lift` is how far it
 * stands out, and `isLining` turns it over, to be seen from inside. It comes with
 * its edge, for the seals and the gaps.
 */
function piece(
  keep: Cut,
  {
    on = shell,
    ts = on.ts,
    us = on.us,
    lift = 0,
    isLining = false,
  }: {
    on?: Skin;
    ts?: number[];
    us?: number[];
    lift?: number | Cut;
    isLining?: boolean;
  } = {},
): { shape: BufferGeometry; edge: Edge } {
  type Corner = { t: number; u: number; left: number } & Place;
  const positions: Vector3[] = [];
  const normals: Vector3[] = [];
  const edge: Edge = [];
  const corner = (t: number, u: number): Corner => {
    const [at, out] = [on.at(t, u), outOf(on, t, u)];
    return { t, u, at, out, left: keep(at, out) };
  };
  const place = ({ at, out }: Corner): Place => {
    const far = typeof lift === "number" ? lift : lift(at);
    return { at: at.clone().addScaledVector(out, far), out };
  };
  /** Where the cut runs between a corner that stays and one that goes. */
  const crossing = (stays: Corner, goes: Corner): Corner => {
    const between = (share: number) =>
      corner(mix(stays.t, goes.t, share), mix(stays.u, goes.u, share));
    let [low, high] = [0, 1];
    for (let i = 0; i < 14; i++) {
      const half = (low + high) / 2;
      if (between(half).left > 0) low = half;
      else high = half;
    }
    return between(low);
  };
  const cut = (triangle: Corner[]) => {
    const kept: Corner[] = [];
    const crossed: Corner[] = [];
    triangle.forEach((here, i) => {
      const next = triangle[(i + 1) % 3] as Corner;
      const stays = here.left > 0;
      if (stays) kept.push(here);
      if (stays === next.left > 0) return;
      const at = stays ? crossing(here, next) : crossing(next, here);
      kept.push(at);
      // In this order a wall on the edge faces away from the piece.
      if (stays) crossed.push(at);
      else crossed.unshift(at);
    });
    const placed = kept.map(place);
    for (let i = 1; i + 1 < placed.length; i++) {
      const three = [0, i, i + 1].map((k) => placed[k] as Place);
      for (const { at, out } of isLining ? three.toReversed() : three) {
        positions.push(at);
        normals.push(isLining ? out.clone().negate() : out);
      }
    }
    if (crossed.length === 2) {
      const ends = crossed.map((one) => {
        const { at, out } = place(one);
        const into = slope((spot) => keep(spot, out), one.at);
        into.addScaledVector(out, -into.dot(out)).normalize();
        return { at, out, into };
      });
      edge.push(ends as [Spot, Spot]);
    }
  };
  const grid = ts.map((t) => us.map((u) => corner(t, u)));
  for (let i = 0; i + 1 < ts.length; i++) {
    for (let j = 0; j + 1 < us.length; j++) {
      const at = (di: number, dj: number) => grid[i + di]?.[j + dj] as Corner;
      const four = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)] as const;
      if (four.every(({ left }) => left <= 0)) continue;
      cut([four[0], four[1], four[2]]);
      cut([four[2], four[1], four[3]]);
    }
  }
  return { shape: withNormals(positions, normals), edge };
}

/** The thickness of a piece: a wall from its edge that goes `inwards`. */
function wall(edge: Edge, inwards: (spot: Spot) => Vector3): BufferGeometry {
  const corners = edge.flatMap(([a, b]) => {
    const [c, d] = [a, b].map((spot) => spot.at.clone().add(inwards(spot)));
    return [a.at, b.at, d, a.at, d, c] as Vector3[];
  });
  const shape = mergeVertices(
    new BufferGeometry().setFromPoints(corners),
    1e-5,
  );
  shape.computeVertexNormals();
  return shape;
}

/** A strip along an edge, from one distance into the piece to another, m. */
function strip(edge: Edge, [from, to]: Point2, lift = 0): BufferGeometry {
  const [positions, normals]: [Vector3[], Vector3[]] = [[], []];
  for (const [a, b] of edge) {
    const at = ({ at, out, into }: Spot, far: number) =>
      at.clone().addScaledVector(into, far).addScaledVector(out, lift);
    // In a sharp corner of the cut a strip would turn over. It is left out there.
    const across = at(b, to)
      .sub(at(a, from))
      .cross(at(b, from).sub(at(a, to)));
    if (across.dot(a.out) < 0) continue;
    positions.push(at(a, from), at(b, to), at(b, from));
    positions.push(at(a, from), at(a, to), at(b, to));
    normals.push(a.out, b.out, b.out, a.out, a.out, b.out);
  }
  return withNormals(positions, normals);
}

/** The skin on a grid, for finding a place on it. */
const GRID = steps(0, LAST_T, 60).flatMap((t) =>
  steps(0, LAST_U, 30).map((u) => ({ t, u, at: shell.at(t, u) })),
);

/**
 * Finds the place on the shell that is seen at these two coordinates, `lift` above
 * it: "xz" from the side, "xy" from above and "yz" from the front.
 */
function seenAlong(axes: "xz" | "xy" | "yz", lift = 0, isGlass = false) {
  const [a, b] = [...axes] as ["x" | "y", "y" | "z"];
  // From the front, the back of the car is out of sight. From the side, the wing
  // over the wheel can hide the glass.
  const near = GRID.filter(
    ({ t, u, at }) =>
      (axes !== "yz" || t < 4.5) &&
      (axes !== "xz" || u > 5.2 === isGlass) &&
      (axes !== "xy" || at.z > 0.3),
  );
  return (p: number, q: number): Vector3 => {
    const off = (at: Vector3) => Math.hypot(at[a] - p, at[b] - q);
    let { t, u } = near.reduce((best, one) =>
      off(one.at) < off(best.at) ? one : best,
    );
    // Newton's method: from there, along the slopes of the skin.
    for (let i = 0; i < 6; i++) {
      const at = shell.at(t, u);
      const h = 1e-3;
      const [dt, du] = [t < 1 ? h : -h, u < 1 ? h : -h];
      const alongT = shell
        .at(t + dt, u)
        .sub(at)
        .divideScalar(dt);
      const alongU = shell
        .at(t, u + du)
        .sub(at)
        .divideScalar(du);
      const size = alongT[a] * alongU[b] - alongT[b] * alongU[a];
      const [toP, toQ] = [p - at[a], q - at[b]];
      t += (toP * alongU[b] - toQ * alongU[a]) / size;
      u += (toQ * alongT[a] - toP * alongT[b]) / size;
      t = Math.min(Math.max(t, 0), LAST_T);
      u = Math.min(Math.max(u, 0), LAST_U);
    }
    return shell.at(t, u).addScaledVector(outOf(shell, t, u), lift);
  };
}
const above = seenAlong("xy");
const fromSide = seenAlong("xz");
const fromFront = seenAlong("yz");

// ------------------------------------------------------- the lines of the car

/** A shallow arc between two points, which stands `rise` above the straight line. */
const bow =
  ([x0, z0]: Point2, [x1, z1]: Point2, rise: number) =>
  (x: number) => {
    const share = (x - x0) / (x1 - x0);
    return mix(z0, z1, share) + 4 * rise * share * (1 - share);
  };
/**
 * How far inside something between a circle and a square, m. It is `long` by `wide`
 * from its middle, and the higher `square`, the sharper its corners.
 */
const rounded = (
  [p, q]: Point2,
  [long, wide]: Point2,
  square: number,
): number =>
  Math.min(long, wide) *
  (1 -
    (Math.abs(p / long) ** square + Math.abs(q / wide) ** square) **
      (1 / square));
/** The same shape as points round it, anticlockwise. */
const roundedLine = ([long, wide]: Point2, square: number, count: number) =>
  steps(0, 2 * Math.PI, count)
    .slice(0, -1)
    .map((angle) => {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const bend = (value: number) =>
        Math.sign(value) * Math.abs(value) ** (2 / square);
      return [long * bend(cos), wide * bend(sin)] as Point2;
    });

/** How far the edge of a wheel arch is from the axle. It leaves room to steer. */
const ARCH = 0.392;
const outsideArches: Cut = ({ x, y, z }) =>
  y < 0.87
    ? 1
    : Math.min(
        Math.hypot(x - FRONT, z - TYRE),
        Math.hypot(x - REAR, z - TYRE),
      ) - ARCH;

// The arc along the side. It drops from the front wheel, curls up behind the
// door and back over itself, and air goes in where it curls.
const CURL = { x: -0.45, z: 0.6, length: 0.21, height: 0.15 };
const TIP: Point2 = [1.07, 0.7];
const lowArc = bow(TIP, [CURL.x, CURL.z - CURL.height], -0.045);
const highArc = bow(TIP, [CURL.x, CURL.z + CURL.height], -0.035);
/** Where the side is hollow: between the two arcs. */
const inHollow: Cut = ({ x, y, z }) => {
  if (y < 0.7 || x > TIP[0]) return -1;
  if (x > CURL.x) return Math.min(z - lowArc(x), highArc(x) - z);
  return rounded([x - CURL.x, z - CURL.z], [CURL.length, CURL.height], 2);
};
/** The side pushed in between the arcs. `up` goes from the lower to the upper one. */
const hollow: Skin = {
  at(t, up) {
    const x = -t;
    const along = Math.max(x, CURL.x);
    const at = fromSide(x, mix(lowArc(along), highArc(along), up));
    const back = clamp((TIP[0] - x) / (TIP[0] - CURL.x));
    // Deeper towards the back. Steep above the lower arc, level at the upper one.
    const deep = 0.15 * back ** 1.8 * 6.75 * up * (1 - up) ** 2;
    // Behind the skin it keeps clear of it.
    return at.setY(at.y - deep - 0.3 * Math.max(CURL.x - 0.01 - x, 0));
  },
  ts: steps(-TIP[0], 0.88, 60),
  // It goes on a little under the skin, so that no gap shows between them.
  us: [0, 0.04, 0.08, 0.13, 0.19, 0.26, 0.34, 0.44, 0.56, 0.7, 0.85, 1, 1.04],
};

// The glass sits inside one round line, seen from above. From the side, an arc
// over the side window and another above it leave a crescent between them.
const CABIN: Point2 = [1.2, 0.765];
const ROUND = 3.7;
const inCabin: Cut = ({ x, y }) => rounded([x, y], CABIN, ROUND);
const curved = (share: number) =>
  (1 - Math.min(Math.abs(share), 1) ** ROUND) ** (1 / ROUND);
/** Half of the width of the cabin, and where its front is. */
const cabinSide = (x: number) => CABIN[1] * curved(x / CABIN[0]);
const cowl = (y: number) => CABIN[0] * curved(y / CABIN[1]);
const glassArc = bow([1.0, 0.728], [-0.86, 0.905], 0.172);
/** Slim beside the screen, and wider behind the driver, like a crescent. */
const roofArc = (x: number) =>
  glassArc(x) + 0.016 + 0.078 * clamp((0.25 - x) / 1.1) ** 1.3;
/** Where the screen meets the roof, seen from above. */
const header = (y: number) => 0.3 - 0.22 * y ** 2;
const inSideGlass: Cut = (at) =>
  at.y < 0.3 ? -1 : Math.min(inCabin(at), glassArc(at.x) - at.z);
const inRail: Cut = (at) =>
  at.y < 0.3
    ? -1
    : Math.min(inCabin(at), at.z - glassArc(at.x), roofArc(at.x) - at.z);
const inScreen: Cut = (at) =>
  Math.min(
    inCabin(at),
    at.x - header(at.y),
    at.y < 0.3 ? 1 : at.z - roofArc(at.x),
  );
/** The pillar behind the door is this wide. The pane behind it is a black panel. */
const PILLAR: Point2 = [-0.4, -0.35];

// The hole over the engine is an ellipse, and so is the lid round it.
const ENGINE = { x: -1.2, size: [0.56, 0.36] as Point2 };
const inEngine: Cut = ({ x, y }) => rounded([x - ENGINE.x, y], ENGINE.size, 2);
const inCover: Cut = ({ x, y, z }) =>
  z < 0.7 ? -1 : rounded([x + 1.22, y], [0.76, 0.47], 2);

/** The black strip along the bottom. */
const sillArc = bow([0.95, 0.165], [-0.95, 0.165], 0.03);
const inSill: Cut = ({ x, z }) => Math.min(sillArc(x) - z, 1.2 - Math.abs(x));

// Each head lamp is a crescent between two arcs, seen from the front.
const lampArc = (rise: number) => bow([0.43, 0.42], [0.915, 0.575], rise);
const [LAMP_LOW, LAMP_HIGH] = [lampArc(0.034), lampArc(0.106)];
const inLamp: Cut = ({ x, y, z }) =>
  x < 1.5 ? -1 : Math.min(z - LAMP_LOW(y), LAMP_HIGH(y) - z);

/** A crescent behind each rear wheel lets the air out of its arch. */
const inVent: Cut = ({ x, y, z }) =>
  y < 0.8 || x > REAR
    ? -1
    : Math.min(
        0.322 - Math.hypot(x - REAR + 0.218, z - TYRE - 0.088),
        Math.hypot(x - REAR, z - TYRE) - 0.5,
      );

// The bumper has a wide mouth in the middle, and a crescent round each corner for
// the radiators and the brakes.
const MOUTH = { z: 0.18, size: [0.37, 0.052] as Point2, square: 5 };
const inMouth: Cut = ({ x, y, z }) =>
  x < 1.5 ? -1 : rounded([y, z - MOUTH.z], MOUTH.size, MOUTH.square);
/** Between two circles, seen from the front. Each is its middle and its radius. */
const DUCT = { outer: [0.615, 0.425, 0.275], inner: [0.43, 0.661, 0.493] };
const inFrontDuct: Cut = ({ x, y, z }) => {
  const from = ([cy = 0, cz = 0]: number[]) => Math.hypot(y - cy, z - cz);
  const { outer, inner } = DUCT;
  return x < 1.5
    ? -1
    : Math.min(
        (outer[2] as number) - from(outer),
        from(inner) - (inner[2] as number),
      );
};

// ------------------------------------------------------------- painted panels

/** Half of the gap between two panels, m. */
const GAP = 0.002;
const bumperTop = (y: number) =>
  y < 0.43 ? 0.4 + 0.108 * y ** 2 : lampArc(0.07)(y);
const inBumper: Cut = ({ x, y, z }) => (x < 1.5 ? -1 : bumperTop(y) - z);
/** The lid of the luggage room, up to the windscreen. */
const inLid: Cut = ({ x, y, z }) =>
  z < 0.35 || x < 0.6 ? -1 : rounded([x - 1.02, y], [0.87, 0.6], 2.8);
/** Where the front and the back of the door are at a height. */
const doorFront = bow([0.15, 0.6], [0.8, 0.85], -0.03);
const doorBack = bow([0.15, -0.2], [0.85, -0.375], -0.03);
const inDoor: Cut = ({ x, y, z }) =>
  y < 0.72 ? -1 : Math.min(doorFront(z) - x, x - doorBack(z));
/** The fuel cap. */
const inCap: Cut = ({ x, y, z }) =>
  z < 0.7 ? -1 : 0.055 - Math.hypot(x + 0.93, y - 0.83);

const outside = all(
  outsideArches,
  not(inHollow),
  not(inSideGlass),
  not(inRail),
  not(inScreen),
  not(inEngine),
  // The paint goes on a little under the sill.
  not(inset(inSill, 0.03)),
  not(inLamp),
  not(inVent),
  not(inMouth),
  not(inFrontDuct),
);
const PANELS = [inBumper, inLid, inDoor, inCover, inCap];
/** What lies in the gap round a panel, a little under the paint. */
const gapUnder = (edge: Edge, panel: Cut, on = shell) => {
  const gap = edge.filter(
    ([a]) => Math.abs(inset(panel, 0)(a.at, a.out)) < 0.004,
  );
  // Narrow where the hollow begins, or it would stick out over the crease.
  const isTight = ([a]: Edge[0]) =>
    on === shell && Math.abs(inHollow(a.at)) < 0.014;
  return [
    strip(gap.filter(isTight), [-0.008, 0.005], -0.003),
    strip(
      gap.filter((one) => !isTight(one)),
      [-0.018, 0.012],
      -0.003,
    ),
  ];
};
const openings: Edge = [];
for (const panel of PANELS) {
  const { shape, edge } = piece(all(outside, inset(panel, GAP)));
  body.both("crimson", shape);
  body.both("trim", ...gapUnder(edge, panel));
  openings.push(...edge);
}
const rest = piece(
  all(outside, ...PANELS.map((panel) => inset(not(panel), GAP))),
);
body.both("crimson", rest.shape);
openings.push(...rest.edge);

// The hollow in the side runs through the door as well.
const inside = (cut: Cut): Cut => all(cut, ({ x }) => x - CURL.x + 0.07);
const doorHollow = piece(inside(inset(inDoor, GAP)), { on: hollow });
body.both(
  "crimson",
  doorHollow.shape,
  piece(inside(inset(not(inDoor), GAP)), { on: hollow }).shape,
);
body.both("trim", ...gapUnder(doorHollow.edge, inDoor, hollow));
// It goes on behind the skin as the duct of the intake.
body.both(
  "trim",
  piece(({ x }) => CURL.x - 0.07 - x, { on: hollow }).shape,
  // The far end, and the back of the skin over it.
  facing(
    sheet([
      steps(0, 1, 6).map((up) => hollow.at(0.8, up)),
      steps(0.45, 0.75, 6).map((z) =>
        fromSide(-0.8, z).addScaledVector(SIDE, -0.012),
      ),
    ]),
    AHEAD,
  ),
);

/** The part of the edges where this cut was made. */
const edgeOf = (cut: Cut) =>
  openings.filter(([a, b]) =>
    [a, b].every(({ at, out }) => Math.abs(inset(cut, 0)(at, out)) < 0.0015),
  );
const nearAxle = ({ at }: Spot) =>
  at.y > 0.86 && Math.abs(outsideArches(at)) < 0.002;
const arches = openings.filter(([a, b]) => nearAxle(a) && nearAxle(b));
// The lips of the arches are folded inwards, and black liners go on from there.
body.both(
  "crimson",
  wall(arches, () => new Vector3(0, -0.018, 0)),
);
body.both(
  "trim",
  wall(arches, ({ at }) => new Vector3(0, 0.86 - at.y, 0)).translate(
    0,
    -0.018,
    0,
  ),
);
for (const x of [FRONT, REAR]) {
  // It goes further in at the front and the back than on top, which is where a
  // wheel that is steered needs the room.
  const rows = steps(-0.62, Math.PI + 0.62, 18).map((angle) => {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const at = (radius: number, y: number) =>
      new Vector3(x + radius * cos, y, TYRE + radius * sin);
    const inner = new Vector3(
      x + 0.25 * cos * Math.sqrt(Math.abs(cos)),
      0.705 - 0.195 * Math.abs(cos),
      TYRE + 0.35 * sin,
    );
    return [
      at(ARCH - 0.004, 0.9),
      at(ARCH - 0.004, 0.8),
      inner,
      at(0.02, 0.45),
    ];
  });
  body.both("trim", sheet(rows, true));
}

// The sill, down to the floor. Its ends follow the edges of the arches.
const sillRow = (share: number, inner = 0) =>
  (
    [
      [-0.004, 0.18],
      [0.001, 0.155],
      [0.004, 0.13],
      [0.005, 0.1],
      [-0.004, 0.077],
      [-0.04, 0.067],
    ] as Point2[]
  ).map(([out, z]) => {
    const x = share * (FRONT - Math.sqrt(ARCH ** 2 - (TYRE - z) ** 2));
    const { y } = fromSide(x, Math.max(z, 0.14));
    return new Vector3(x, y + out - inner, z);
  });
body.both(
  "trim",
  piece(all(inSill, outsideArches), { lift: 0.0015 }).shape,
  facing(sheet(steps(1, -1, 14).map((share) => sillRow(share))), SIDE),
  facing(sheet([sillRow(1), sillRow(1, 0.12)]), AHEAD),
  facing(sheet([sillRow(-1), sillRow(-1, 0.12)]), BACK),
);

// The vent behind the wheel is closed with black plastic a little way in.
body.both("trim", piece(inset(inVent, -0.004), { lift: -0.02 }).shape);
body.both(
  "trim",
  wall(edgeOf(inVent), ({ out }) => out.clone().multiplyScalar(-0.02)),
);

// ------------------------------------------------------------------ the glass

const GLASS = { us: steps(4.8, LAST_U, 40), ts: steps(3.6, LAST_T - 2, 90) };
const doorGlass = piece(
  all(inSideGlass, ({ x }) => x - PILLAR[1]),
  { ...GLASS, lift: -0.003 },
);
const screen = piece(inScreen, { ...GLASS, lift: -0.003 });
const quarter = piece(
  all(inSideGlass, ({ x }) => PILLAR[0] - x),
  { ...GLASS, lift: -0.002 },
);
const rail = piece(inRail, GLASS);
body.both("glass", doorGlass.shape, screen.shape);
body.both("chalk", rail.shape);
body.both("visor", quarter.shape);
// Rubber seals round the panes.
body.both(
  "trim",
  // A dark band is baked into the edge of the screen, just behind the glass.
  strip(screen.edge, [0.004, 0.034], -0.0015),
  strip(doorGlass.edge, [0.004, 0.016], -0.0015),
  strip(screen.edge, [-0.005, 0.006], 0.0038),
  strip(doorGlass.edge, [-0.005, 0.006], 0.0038),
  strip(quarter.edge, [-0.005, 0.004], 0.003),
  piece(
    all(inset(inSideGlass, -0.006), ({ x }) =>
      Math.min(PILLAR[1] + 0.006 - x, x - PILLAR[0] + 0.006),
    ),
    { ...GLASS, lift: 0.002 },
  ).shape,
);

// ----------------------------------------------------- openings in the bumper

/**
 * Wire mesh in an opening, in squares that stand on a corner. The outline goes round
 * a flat drawing, which `place` puts on the car.
 */
function mesh(
  outline: Point2[],
  [pitch, width]: Point2,
  place: (p: number, q: number) => Vector3,
  out: Vector3,
): BufferGeometry {
  const corners: Vector3[] = [];
  for (const [dp, dq] of [
    [Math.SQRT1_2, Math.SQRT1_2],
    [Math.SQRT1_2, -Math.SQRT1_2],
  ] as Point2[]) {
    const [across, along] = [
      ([p, q]: Point2) => q * dp - p * dq,
      ([p, q]: Point2) => p * dp + q * dq,
    ];
    const reach = Math.max(...outline.map((point) => Math.abs(across(point))));
    const count = Math.floor(reach / pitch);
    for (let i = -count; i <= count; i++) {
      // Where this wire runs into the edge of the opening.
      const ends = outline.flatMap((from, k) => {
        const to = outline[(k + 1) % outline.length] as Point2;
        const [a, b] = [across(from) - i * pitch, across(to) - i * pitch];
        return a > 0 === b > 0
          ? []
          : [mix(along(from), along(to), a / (a - b))];
      });
      ends.sort((a, b) => a - b);
      for (let k = 0; k + 1 < ends.length; k += 2) {
        const at = (far: number, side: number) => {
          const off = i * pitch + (side * width) / 2;
          return place(far * dp - off * dq, far * dq + off * dp);
        };
        const [from, to] = [ends[k] as number, ends[k + 1] as number];
        corners.push(at(from, -1), at(to, -1), at(to, 1));
        corners.push(at(from, -1), at(to, 1), at(from, 1));
      }
    }
  }
  const shape = new BufferGeometry().setFromPoints(corners);
  shape.computeVertexNormals();
  return facing(shape, out);
}
/** A flat plate in the shape of the outline. */
const plateIn = (
  outline: Point2[],
  place: (p: number, q: number) => Vector3,
  out: Vector3,
) => facing(panel(...spots(outline.map(([p, q]) => place(p, q)))), out);

{
  const line = roundedLine(MOUTH.size, MOUTH.square, 32);
  const at = (x: number) => (p: number, q: number) =>
    new Vector3(x, p, MOUTH.z + q);
  const edge = edgeOf(inMouth);
  body.both(
    "trim",
    wall(edge, (spot) => new Vector3(2.05 - spot.at.x, 0, 0)),
  );
  body.add("trim", mesh(line, [0.013, 0.0028], at(2.155), AHEAD));
  // The radiator behind it, with its fins.
  for (const q of steps(-0.044, 0.044, 9)) {
    const fin = roundedLine([0.36, 0.0013], 8, 8);
    body.add(
      "metal",
      plateIn(
        fin.map(([p, r]) => [p, q + r]),
        at(2.103),
        AHEAD,
      ),
    );
  }
  body.add("gunmetal", plateIn(line, at(2.1), AHEAD));
}
{
  /** Both edges of the crescent, from its lower tip to the upper one. */
  const [outer, inner] = [DUCT.outer, DUCT.inner].map(
    ([y = 0, z = 0, radius = 0], i) =>
      steps(...((i ? [-1.41, -0.39] : [-1.98, 0.17]) as Point2), 16).map(
        (angle): Point2 => [
          y + radius * Math.cos(angle),
          z + radius * Math.sin(angle),
        ],
      ),
  ) as [Point2[], Point2[]];
  const at = (back: number) => (y: number, z: number) =>
    fromFront(y, z).addScaledVector(AHEAD, -back);
  body.both(
    "trim",
    wall(edgeOf(inFrontDuct), () => new Vector3(-0.1, 0, 0)),
    mesh([...outer, ...inner.toReversed()], [0.013, 0.0028], at(0.035), AHEAD),
  );
  /** A strip of the radiator, between two shares of the way across the crescent. */
  const core = (from: number, to: number, back: number) =>
    facing(
      sheet(
        [from, to].map((share) =>
          outer.map(([y, z], i) => {
            const [iy, iz] = inner[i] as Point2;
            return at(back)(mix(y, iy, share), mix(z, iz, share));
          }),
        ),
      ),
      AHEAD,
    );
  body.both("gunmetal", core(0, 1, 0.07));
  body.both(
    "metal",
    ...steps(0.12, 0.88, 6).map((share) => core(share, share + 0.03, 0.068)),
  );
}
// The lip under the bumper, from the wheel round the corner to the middle.
{
  const path = [
    ...steps(2.3, 0.1, 8).map((t) => shell.at(t, 0)),
    ...steps(0, LAST_U, 22).map((u) => shell.at(0, u)),
  ];
  const rows = path.map((point, i) => {
    const along = (path[Math.min(i + 1, path.length - 1)] as Vector3)
      .clone()
      .sub(path[Math.max(i - 1, 0)] as Vector3)
      .setZ(0);
    const out = UP.clone().cross(along).normalize();
    if (i === path.length - 1) out.copy(AHEAD);
    const at = (far: number, z: number) =>
      point.clone().addScaledVector(out, far).setZ(z);
    const reach = 0.022 * clamp(i / 6);
    return [
      at(-0.003, point.z + 0.006),
      at(reach, 0.097),
      at(reach + 0.003, 0.091),
      at(reach, 0.084),
      at(-0.07, 0.07),
    ];
  });
  body.both("trim", facing(sheet(rows), new Vector3(1, 0.6, 0)));
}

// ----------------------------------------------------------------- the lamps

/** A shape turned on a lathe, with its axis pointing ahead or back from `at`. */
const lathe = (profile: Point2[], at: Vector3, count: number, ahead = 1) =>
  turned(profile, count)
    .rotateZ((-ahead * Math.PI) / 2)
    .translate(...at.toArray());
{
  const edge = edgeOf(inLamp);
  const fine = { ts: steps(0.6, 5.5, 90), us: steps(2, 9, 50) };
  const DEEP = 0.06;
  body.both(
    "trim",
    piece(inLamp, { ...fine, lift: -DEEP }).shape,
    wall(edge, ({ out }) => out.clone().multiplyScalar(-DEEP)),
    strip(edge, [-0.0035, 0.0015], 0.0006),
  );
  // Two projectors in dark shrouds, each with a thin bright ring.
  for (const [y, size] of [
    [0.665, 0.0225],
    [0.745, 0.0195],
  ] as Point2[]) {
    const middle = (LAMP_LOW(y) + LAMP_HIGH(y)) / 2 - 0.004;
    const at = fromFront(y, middle).addScaledVector(AHEAD, -0.05);
    body.both(
      "trim",
      lathe(
        [
          [size * 1.3, -0.03],
          [size * 1.3, -0.003],
          [size * 1.24, 0],
          [size * 1.12, -0.004],
        ],
        at,
        20,
      ),
    );
    body.both(
      "metal",
      lathe(
        [
          [size * 1.12, -0.004],
          [size * 1.04, -0.004],
          [size, -0.012],
        ],
        at,
        20,
      ),
    );
    body.both(
      "visor",
      lathe(
        [
          [size, -0.012],
          [size * 0.86, -0.002],
          [size * 0.6, 0.005],
          [size * 0.3, 0.0085],
          [0, 0.0095],
        ],
        at,
        20,
      ),
    );
  }
  // The running light is a thin line along the lower edge.
  const onNose = seenAlong("yz", -0.012);
  body.both(
    "light",
    facing(
      sheet(
        steps(0.485, 0.89, 18).map((y) =>
          [0.005, 0.0125].map((up) => onNose(y, LAMP_LOW(y) + up)),
        ),
      ),
      AHEAD,
    ),
  );
  body.both("lens", piece(inLamp, { ...fine, lift: -0.001 }).shape);
}

// -------------------------------------------------------------- engine cover

/** Louvres that follow circles round a point ahead of the car. */
const FOCUS = 0.5;
const LOUVRES = 6;
for (let i = 0; i < LOUVRES; i++) {
  const [from, to] = [i, i + 0.74].map(
    (n) => FOCUS - ENGINE.x - ENGINE.size[0] + 0.03 + (n * 1.08) / LOUVRES,
  ) as Point2;
  const away = ({ x, y }: Vector3) => Math.hypot(x - FOCUS, y);
  const slat = piece(
    (at) => Math.min(inEngine(at) + 0.004, away(at) - from, to - away(at)),
    {
      ts: steps(10, 14.4, 40),
      us: steps(LAST_U - 3.4, LAST_U, 12),
      // The back edge stands up, so that hot air is drawn out under it.
      lift: (at) => mix(-0.036, 0.002, (away(at) - from) / (to - from)),
    },
  );
  body.both(
    "trim",
    slat.shape,
    wall(slat.edge, () => new Vector3(0, 0, -0.01)),
  );
}
// The engine sits in a well: ten intakes in two rows on a block.
body.both(
  "trim",
  wall(edgeOf(inEngine), ({ at }) => new Vector3(0, 0, 0.6 - at.z)),
);
const flat = (x: number, y: number, z: number, half: Point2) =>
  facing(
    panel(
      [x + half[0], y + half[1], z],
      [x - half[0], y + half[1], z],
      [x - half[0], y - half[1], z],
      [x + half[0], y - half[1], z],
    ),
    UP,
  );
body.add("trim", flat(ENGINE.x, 0, 0.6, [0.6, 0.4]));
body.both("marking", box([0.62, 0.13, 0.05], [-1.15, 0.2, 0.72]));
body.add("gunmetal", flat(-1.15, 0, 0.77, [0.35, 0.12]));
for (let i = 0; i < 5; i++) {
  const x = -0.89 - i * 0.13;
  body.both(
    "metal",
    tube(
      [
        [x, 0.2, 0.74],
        [x, 0.15, 0.82],
        [x, 0.06, 0.81],
        [x, 0.0, 0.77],
      ],
      0.024,
      4,
      6,
    ),
  );
}

// ------------------------------------------------------------------ the tail

const EDGE = steps(0, LAST_U, 30).map((u) => shell.at(LAST_T, u));
/** How far out the end of the side is at this height. */
const endOfSide = (z: number) => {
  const next = Math.max(
    EDGE.findIndex((point) => point.z >= z),
    1,
  );
  const [low, high] = [EDGE[next - 1] as Vector3, EDGE[next] as Vector3];
  return mix(low.y, high.y, clamp((z - low.z) / (high.z - low.z)));
};
/** A place on the back of the car, `out` behind the line of the tail. */
const onTail = (y: number, z: number, out: number) =>
  new Vector3(swept(-2.24, y) - out, y, z);

// The skin folds in all round the opening.
body.both(
  "crimson",
  sheet([
    EDGE,
    EDGE.map(({ x, y, z }) => new Vector3(x - 0.004, y * 0.995, z - 0.004)),
    EDGE.map(({ x, y, z }) => new Vector3(x + 0.04, y * 0.985, z - 0.012)),
  ]),
);

// The bumper, with the diffuser and the number plate let into it.
const SHELF = 0.485;
const bumper: Skin = {
  at(t, u) {
    const z = mix(0.19, SHELF, Math.min(u, 1));
    const y = -t * endOfSide(z);
    // It stands out in the middle, and runs into the sides at its ends.
    const round = Math.sin(Math.PI * mix(0.16, 0.9, u));
    return onTail(y, z, 0.048 * round * (1 - (-t) ** 9));
  },
  ts: [...steps(-1, -0.8, 14), ...steps(-0.8, 0, 26).slice(1)],
  us: steps(0, 1, 16),
};
const DIFFUSER: Point2 = [0.67, 0.2];
const PLATE = { z: 0.408, size: [0.2, 0.056] as Point2 };
const inDiffuser: Cut = ({ y, z }) => rounded([y, z - 0.1], DIFFUSER, 7);
/** Black plastic below this line, where stones hit it. */
const inValance: Cut = ({ y, z }) => 0.235 + 0.092 * (1 - (y / 0.93) ** 2) - z;
const inPlate: Cut = ({ y, z }) => rounded([y, z - PLATE.z], PLATE.size, 9);
{
  const { shape, edge } = piece(all(not(inValance), not(inPlate)), {
    on: bumper,
  });
  const valance = piece(all(inValance, not(inDiffuser)), {
    on: bumper,
    lift: -0.004,
  });
  body.both("crimson", shape);
  body.both(
    "trim",
    valance.shape,
    wall([...edge, ...valance.edge], () => new Vector3(0.034, 0, 0)),
    piece(inPlate, { on: bumper, lift: -0.02 }).shape,
  );
  // The shelf on top of it, under the grille.
  const top = bumper.ts.map((t) => bumper.at(t, 1));
  body.both(
    "trim",
    facing(
      sheet([
        top,
        top.map(({ x, y, z }) => new Vector3(x + 0.09, y * 0.99, z)),
      ]),
      UP,
    ),
  );
  const at = (p: number, q: number) => onTail(p, PLATE.z + q, 0.036);
  body.add("visor", plateIn(roundedLine([0.182, 0.047], 9, 24), at, BACK));
  const scale = 0.22 / 679;
  /** The letters on the plate are the same whatever the colour of the car. */
  class Plain extends Part {
    override add(_: Colour, ...shapes: BufferGeometry[]) {
      body.add("metal", ...shapes);
      return this;
    }
  }
  logo(new Plain(), {
    out: BACK,
    at: (x, y) => onTail((339 - x) * scale, PLATE.z - (y + 85) * scale, 0.0375),
  });
}

// A grille of real mesh, with the silencer to be seen behind it.
{
  const half = EDGE.filter(({ z }) => z > SHELF).map(
    ({ y, z }) => [y * 0.985, z - 0.012] as Point2,
  );
  const left = [[endOfSide(SHELF) * 0.985, SHELF + 0.004] as Point2, ...half];
  const outline = [
    ...left,
    ...left
      .slice(0, -1)
      .toReversed()
      .map(([y, z]) => [-y, z] as Point2),
  ].map(([y, z]) => [y, z - 0.63] as Point2);
  const at = (p: number, q: number) => onTail(p, 0.63 + q, -0.035);
  body.add("trim", mesh(outline, [0.0165, 0.0036], at, BACK));
  body.add(
    "trim",
    plateIn(
      outline,
      (p, q) => new Vector3(-1.96, p * 0.95, 0.62 + q * 0.95),
      BACK,
    ),
    // Closed all round, so that no daylight comes in.
    sheet(
      [
        at,
        (p: number, q: number) => new Vector3(-1.96, p * 0.95, 0.62 + q * 0.95),
      ].map((place) =>
        [...outline, outline[0] as Point2].map(([p, q]) => place(p, q)),
      ),
    ),
  );
  body.add(
    "gunmetal",
    rod([-2.09, 0.52, 0.63], [-2.09, -0.52, 0.63], 0.08, 14),
  );
}

// A round lamp in a dark housing. Its light is a ring of segments, broken by a gap
// with the reversing lamp in it.
const RING = { y: 0.7, z: 0.637 };
const ringAt = (angle: number, radius: number, out: number) =>
  onTail(
    RING.y + radius * Math.cos(angle),
    RING.z + radius * Math.sin(angle),
    out,
  );
const round = (radius: number, out: number) =>
  steps(0, 2 * Math.PI, 24).map((angle) => ringAt(angle, radius, out));
body.both(
  "visor",
  sheet([
    round(0.119, -0.04),
    round(0.118, 0.002),
    round(0.113, 0.006),
    round(0.107, 0.002),
    round(0.104, -0.026),
  ]),
  sheet([round(0.052, -0.026), round(0.048, -0.004), round(0, 0.001)]),
);
body.both("trim", sheet([round(0.104, -0.026), round(0.052, -0.026)]));
const SEGMENTS = 11;
const GAP_AT = [-0.42, 1.5 * Math.PI - 0.62] as const;
for (let i = 0; i < SEGMENTS; i++) {
  const [from, to] = [i + 0.06, i + 0.94].map((n) =>
    mix(...GAP_AT, n / SEGMENTS),
  ) as Point2;
  const rows = steps(from, to, 2).map((angle) =>
    (
      [
        [0.062, -0.026],
        [0.064, -0.009],
        [0.08, -0.004],
        [0.096, -0.009],
        [0.098, -0.026],
      ] as Point2[]
    ).map(([radius, out]) => ringAt(angle, radius, out)),
  );
  const end = (row: Vector3[] | undefined) => panel(...spots(row ?? []));
  body.both(
    "tail",
    facing(sheet(rows), BACK),
    end(rows[0]),
    end(rows.at(-1)?.toReversed()),
  );
}
{
  const middle = (GAP_AT[0] + GAP_AT[1] - 2 * Math.PI) / 2;
  body.both(
    "metal",
    lathe(
      [
        [0.013, -0.02],
        [0.012, 0.002],
        [0, 0.006],
      ],
      ringAt(middle, 0.08, -0.016),
      12,
      -1,
    ),
  );
  body.both(
    "lens",
    sheet([round(0.107, 0.001), round(0.07, 0.009), round(0, 0.012)]),
  );
}

// The exhausts, with thick, rounded ends.
const PIPES = [0.26, -0.26].map((y) => ({
  at: [-2.278, y, 0.615] as Point3,
  out: [-1, 0, 0.1] as Point3,
}));
for (const { at } of PIPES) {
  const middle = new Vector3(...at);
  body.add(
    "metal",
    lathe(
      [
        [0.05, -0.13],
        [0.055, -0.004],
        [0.0605, 0],
        [0.063, -0.004],
        [0.062, -0.17],
      ].toReversed() as Point2[],
      middle,
      22,
      -1,
    ),
  );
  body.add(
    "trim",
    lathe(
      [
        [0, -0.06],
        [0.053, -0.06],
      ].toReversed() as Point2[],
      middle,
      14,
      -1,
    ),
    lathe(
      [
        [0.076, -0.07],
        [0.074, -0.055],
        [0.062, -0.055],
      ],
      middle,
      18,
      -1,
    ),
  );
}

// The diffuser: a roof that rises, with upright fins under it.
const RAMP = steps(-1.7, -2.2, 8).map((x) => {
  const share = (x + 1.7) / -0.5;
  return [x, 0.072 + 0.222 * share ** 1.4] as Point2;
});
const roofOf = (off: number) =>
  RAMP.map(([x, z]) => [0, 0.665].map((y) => new Vector3(x, y, z + off)));
const FIN: Point2[] = [
  ...RAMP.filter(([x]) => x < -1.9),
  [-2.216, 0.28],
  [-2.222, 0.205],
  [-2.21, 0.19],
  [-1.98, 0.125],
];
body.both(
  "trim",
  facing(sheet(roofOf(0)), DOWN),
  ...[0.1, 0.29, 0.48].map((y) => plate(FIN, y, 0.007)),
  plate(
    FIN.map(([x, z]) => [Math.max(x, -2.19), z]),
    0.655,
    0.007,
  ),
);

// The wing: low, with ends that curl down.
const WING = { x: -2.12, z: 0.955, chord: 0.27, half: 0.74, curl: 0.09 };
const SECTION: Point2[] = [
  [1, 0.075],
  [0.75, 0.035],
  [0.5, 0.015],
  [0.25, 0.018],
  [0.06, 0.03],
  [0, 0.012],
  [0.06, -0.022],
  [0.25, -0.06],
  [0.5, -0.07],
  [0.75, -0.02],
  [1, 0.06],
  [1, 0.075],
];
const wingRow = (share: number) => {
  // Straight up to `half`, then round a quarter of a circle.
  const angle = Math.max(share - 1, 0) * 1.45;
  const y =
    share < 1 ? WING.half * share : WING.half + WING.curl * Math.sin(angle);
  const z = WING.z - WING.curl * (1 - Math.cos(angle));
  const chord = WING.chord * (1 - 0.35 * Math.max(share - 1, 0));
  return SECTION.map(([back, up]) => {
    const ahead = WING.x - 0.1 * (1 - (y / 0.8) ** 2) + 0.03;
    return new Vector3(
      ahead - back * chord,
      y + up * chord * Math.sin(angle),
      z + up * chord * Math.cos(angle),
    );
  });
};
body.both(
  "carbon",
  facing(sheet([...steps(0, 1, 6), ...steps(1.14, 2, 6)].map(wingRow)), UP),
  facing(panel(...spots(wingRow(2).slice(0, -1))), DOWN),
  plate(
    [
      [-2.0, 0.8],
      [-2.2, 0.79],
      [-2.33, 0.955],
      [-2.2, 0.955],
    ],
    0.42,
    0.012,
  ),
);

// The floor faces down, so that the car also keeps the sun off the road. It is cut
// away round the wheels.
const underNose = steps(0, LAST_U, 10)
  .map((u) => shell.at(0, u))
  .map(({ x, y }): Point3 => [x - 0.03, y - 0.02, 0.07]);
for (const outline of [
  [
    [1.71, 0.9, 0.07],
    ...underNose,
    [1.05, 0, 0.066],
    [1.05, 0.5, 0.066],
    [1.71, 0.5, 0.066],
  ],
  [
    [1.05, 0, 0.066],
    [1.05, 0.9, 0.066],
    [-1.05, 0.9, 0.066],
    [-1.05, 0, 0.066],
  ],
  [
    [-1.05, 0, 0.066],
    [-1.05, 0.5, 0.066],
    [-1.75, 0.5, 0.066],
    [-1.75, 0, 0.066],
  ],
  [
    [-1.68, 0.6, 0.16],
    [-1.68, 0.92, 0.16],
    [-2.08, 0.88, 0.2],
    [-2.17, 0.6, 0.2],
  ],
] as Point3[][]) {
  body.both("trim", facing(panel(...outline), DOWN));
}

// ---------------------------------------------------- smaller things outside

/** The side of the car with the hollow in it, as it is seen from the side. */
const onSide = (lift: number): Placing => {
  const skin = seenAlong("xz", lift);
  return {
    out: SIDE,
    at: (x, z) => {
      if (inHollow(new Vector3(x, 1, z)) <= 0) return skin(x, z);
      const up = (z - lowArc(x)) / (highArc(x) - lowArc(x));
      return hollow.at(-x, up).addScaledVector(SIDE, lift);
    },
  };
};
// The name on the doors.
for (const side of [1, -1]) {
  const { at } = onSide(0.0015);
  const scale = 0.4 / 679;
  logo(body, {
    out: new Vector3(0, side, 0),
    at(x, y) {
      // It reads from left to right on both sides of the car.
      const place = at(
        0.42 - (side > 0 ? x : 679 - x) * scale,
        0.385 - y * scale,
      );
      return place.setY(place.y * side);
    },
  });
}
// A thin line of paint under the arc along the side, round the intake.
{
  const line = [...rest.edge, ...openings].filter(([a, b]) =>
    [a, b].every(
      ({ at }) =>
        Math.abs(inHollow(at)) < 0.0015 &&
        at.x < 1 &&
        at.z < 0.74 &&
        (at.x < CURL.x || at.z < lowArc(at.x) + 0.01),
    ),
  );
  body.both("marking", strip(line, [0.004, 0.0095], 0.0012));
}

/** Door mirrors: a housing with an open back, and the glass set into it. */
{
  const at = new Vector3(0.655, 0.988, 0.82);
  // Turned towards the driver. `out` is along the glass and `up` is up it.
  const back = new Vector3(-0.955, -0.29, 0.05).normalize();
  const out = UP.clone().cross(back).normalize().negate();
  const up = back.clone().cross(out).negate();
  /** Round the housing, `less` smaller all round and `deep` ahead of its back. */
  const line = (less: number, share = 1) => {
    const size: Point2 = [(0.102 - less) * share, (0.058 - less) * share];
    return roundedLine(size, 3.2, 28);
  };
  const place =
    (deep: number, drop = 0) =>
    (p: number, q: number) =>
      at
        .clone()
        .addScaledVector(out, p - 2.5 * drop)
        .addScaledVector(up, q - drop)
        .addScaledVector(back, -deep);
  const ring = (points: Point2[], deep: number, drop = 0) =>
    [...points, points[0] as Point2].map(([p, q]) => place(deep, drop)(p, q));
  body.both(
    "crimson",
    facing(
      sheet([
        ring(line(0), 0.002),
        ring(line(-0.003), 0.012),
        ring(line(-0.004), 0.03),
        ring(line(0, 0.97), 0.052, 0.0005),
        ring(line(0, 0.88), 0.074, 0.002),
        ring(line(0, 0.7), 0.093, 0.0045),
        ring(line(0, 0.4), 0.105, 0.007),
        ring(line(0, 0), 0.108, 0.008),
      ]),
      AHEAD,
    ),
  );
  // A black rim, and the glass a little way in.
  body.both(
    "trim",
    facing(
      sheet([
        ring(line(0), 0.002),
        ring(line(0.002), 0),
        ring(line(0.0095), 0),
        ring(line(0.011), 0.002),
        ring(line(0.012), 0.009),
      ]),
      back,
    ),
  );
  body.both("mirror", plateIn(line(0.0115), place(0.0075), back));
  // The arm is flat, like a small wing, and spreads out into a foot on the door.
  const foot = above(0.7, 0.795).addScaledVector(UP, -0.008);
  const bend = foot.clone().add(new Vector3(-0.004, 0.022, 0.034));
  const top = place(0.058)(-0.07, -0.028);
  const arm = (
    [
      [0, 0.056, 0.021],
      [0.14, 0.042, 0.014],
      [0.35, 0.031, 0.0095],
      [0.65, 0.028, 0.0085],
      [1, 0.03, 0.012],
    ] as Point3[]
  ).map(([share, long, thick]) => {
    // A curve that leaves the door upwards and turns out to the housing.
    const [a, b] = [
      foot.clone().lerp(bend, share),
      bend.clone().lerp(top, share),
    ];
    const flat = b.clone().sub(a).cross(AHEAD).normalize();
    const middle = a.lerp(b, share);
    return steps(0, 2 * Math.PI, 14).map((angle) =>
      middle
        .clone()
        .addScaledVector(AHEAD, long * Math.cos(angle))
        .addScaledVector(flat, thick * Math.sin(angle)),
    );
  });
  body.both("trim", facing(sheet(arm), UP));
}

// A recessed catch for each door, and pins on the luggage lid.
{
  const inCatch: Point2 = [0.06, 0.0125];
  const middle: Point2 = [-0.2, 0.775];
  const line = roundedLine(inCatch, 4, 20);
  const place = (lift: number) => {
    const on = onSide(lift).at;
    return (p: number, q: number) => on(middle[0] + p, middle[1] + q);
  };
  body.both("trim", plateIn(line, place(0.0008), SIDE));
  body.both(
    "crimson",
    plateIn(
      line.map(([p, q]) => [p * 0.94 + 0.001, q * 0.6 + 0.004]),
      place(0.0045),
      SIDE,
    ),
  );
}
{
  const at = above(1.86, 0.2);
  const pin = (profile: Point2[], count: number) =>
    turned(profile, count)
      .rotateX(Math.PI / 2)
      .translate(...at.toArray());
  body.both(
    "metal",
    pin(
      [
        [0.0125, -0.002],
        [0.0125, 0.003],
        [0, 0.004],
      ],
      14,
    ),
  );
}
// Round caps over the eyes to tow it by, one in each bumper.
{
  const cap = (radius: number, place: Placing) =>
    plateIn(roundedLine([radius, radius], 2, 20), place.at, place.out);
  const front = (lift: number): Placing => ({
    out: AHEAD,
    at: (p, q) => {
      const { x, y, z } = fromFront(0.44 + p, 0.315 + q);
      return new Vector3(x + lift, -y, z);
    },
  });
  const back = (lift: number): Placing => ({
    out: BACK,
    at: (p, q) => {
      const { x, y, z } = bumper.at(-0.66 - p, 0.62 + q / (SHELF - 0.19));
      return new Vector3(x - lift, y, z);
    },
  });
  for (const on of [front, back]) {
    body.add("trim", cap(0.03, on(0.0008)));
    body.add("crimson", cap(0.0275, on(0.0016)));
  }
}
// One wiper, lying along the bottom of the screen.
{
  const on = seenAlong("xy", 0.009);
  const blade = steps(0.4, -0.22, 8).map((y) => on(cowl(y) - 0.022, y));
  const pivot = on(cowl(-0.3) - 0.006, -0.3);
  body.add(
    "trim",
    tube(spots(blade), 0.006, 10, 4),
    tube(
      spots([pivot, on(cowl(-0.1) - 0.014, -0.1), blade[4] as Vector3]),
      0.007,
      8,
      4,
    ),
    new CylinderGeometry(0.014, 0.016, 0.02, 10)
      .rotateX(Math.PI / 2)
      .translate(...pivot.toArray()),
  );
}

// ---------------------------------------------------------------- the inside

const SEAT = 0.36;
// The pillars beside the screen have a rounded lining, and the roof a flat one.
const pillar = (
  [
    [0, -0.002],
    [0.12, -0.016],
    [0.35, -0.024],
    [0.65, -0.024],
    [0.88, -0.016],
    [1, -0.002],
  ] as Point2[]
).map(([share, lift]) => {
  const skin = seenAlong("xz", lift, true);
  return steps(0.945, -0.42, 24).map((x) =>
    skin(x, mix(glassArc(x) - 0.005, roofArc(x) + 0.005, share)),
  );
});
const lining = piece(
  ({ x, y, z }) =>
    Math.min(x + 0.42, header(y) + 0.006 - x, y < 0.3 ? 1 : z - roofArc(x)),
  {
    ts: steps(7.4, 11, 30),
    us: steps(LAST_U - 3.6, LAST_U, 16),
    lift: -0.01,
    isLining: true,
  },
);
body.both(
  "trim",
  facing(sheet(pillar), INWARDS),
  lining.shape,
  // Its front edge reaches up to the glass.
  wall(
    lining.edge.filter(([a, b]) =>
      [a, b].every(({ at }) => at.x > header(at.y) - 0.012 && at.y < 0.44),
    ),
    ({ out }) => out.clone().multiplyScalar(0.008),
  ),
);
// A sun visor folded up on each side.
body.both(
  "suit",
  piece(({ x, y }) => rounded([x - 0.165, y - 0.34], [0.07, 0.17], 6), {
    ts: steps(8, 10, 24),
    us: steps(LAST_U - 3, LAST_U, 20),
    lift: -0.014,
    isLining: true,
  }).shape,
);
// The insides of the doors: a rail on top, a panel of cloth, and a pocket.
const doorRows = steps(0.98, -0.42, 14).map((x) => {
  const y = cabinSide(x);
  const { z } = above(x, y);
  return (
    [
      [-0.002, -0.004],
      [-0.03, -0.004],
      [-0.045, -0.02],
      [-0.045, -0.06],
      [-0.032, -0.075],
      [-0.032, -0.23],
      [-0.075, -0.25],
      [-0.075, -0.3],
      [-0.04, -0.33],
      [-0.03, 0.1 - z],
    ] as Point2[]
  ).map(([across, up]) => new Vector3(x, y + across, z + up));
});
const doorPart = (from: number, to: number) =>
  facing(sheet(doorRows.map((row) => row.slice(from, to))), INWARDS);
body.both("trim", doorPart(0, 5), doorPart(5, 10));
body.both("suit", doorPart(4, 6));
// A leather strap to pull it shut with.
body.both(
  "trim",
  tube(
    [
      [0.3, 0.745, 0.7],
      [0.28, 0.705, 0.69],
      [0.18, 0.7, 0.675],
      [0.16, 0.74, 0.675],
    ],
    0.009,
    10,
    6,
  ),
);

// The dash: matt on top, with a strip of carbon and four round vents.
const DASH_X = 0.74;
const dashAt = (y: number) => DASH_X - 0.1 * y ** 2;
const dashRows = steps(-0.7, 0.7, 22).map((y) => {
  const front = cowl(y) - 0.005;
  const bulge = 0.022 * Math.exp(-(((y - SEAT) / 0.16) ** 4));
  const back = dashAt(y);
  return (
    [
      [front, above(front, Math.abs(y)).z - 0.016],
      [back + 0.12, 0.682 + bulge],
      [back + 0.03, 0.678 + bulge],
      [back + 0.006, 0.668 + bulge],
      [back, 0.65 + bulge],
      [back + 0.012, 0.625],
      [back + 0.03, 0.565],
      [back + 0.05, 0.535],
      [back + 0.16, 0.5],
    ] as Point2[]
  ).map(([x, z]) => new Vector3(x, y, z));
});
const towardsSeat = new Vector3(-1, 0, 1);
const dashPart = (from: number, to: number) =>
  facing(sheet(dashRows.map((row) => row.slice(from, to))), towardsSeat);
body.add("trim", dashPart(0, 6), dashPart(6, 9));
body.add("carbon", dashPart(5, 7));
for (const y of [0.6, 0.11, -0.11, -0.6]) {
  const at = new Vector3(dashAt(y) + 0.014, y, 0.597);
  body.add(
    "gunmetal",
    lathe(
      [
        [0.034, -0.01],
        [0.034, 0.008],
        [0.03, 0.01],
        [0.027, 0.006],
      ],
      at,
      14,
      -1,
    ),
  );
  body.add(
    "trim",
    lathe(
      [
        [0.027, 0.003],
        [0, 0.003],
      ],
      at,
      14,
      -1,
    ),
    ...[-0.012, 0, 0.012].map((up) =>
      box([0.004, 0.05 - Math.abs(up), 0.0035], [at.x - 0.007, y, at.z + up]),
    ),
  );
}
body.add(
  "visor",
  box([0.012, 0.15, 0.075], [dashAt(0) + 0.005, 0, 0.555], -0.25),
);

// The tub that the seats stand in, narrower between the front wheels, and the
// tunnel down the middle with the switches on it.
const tub = steps(1.3, -0.42, 6).map((x) => {
  const half = x > 0.95 ? 0.47 : 0.72;
  return [
    [half, 0.6],
    [half, 0.1],
    [0.14, 0.1],
  ].map(([y, z]) => new Vector3(x, y, z));
});
body.both("suit", facing(sheet(tub), UP));
const tunnel = ([x, z]: Point2) =>
  [
    [0.14, 0.1],
    [0.12, z - 0.02],
    [0.1, z],
    [0, z + 0.004],
  ].map(([y, up]) => new Vector3(x, y, up));
body.both(
  "trim",
  facing(
    sheet(
      (
        [
          [0.86, 0.53],
          [0.6, 0.45],
          [0.4, 0.4],
          [-0.42, 0.385],
        ] as Point2[]
      ).map(tunnel),
    ),
    UP,
  ),
);
for (let i = 0; i < 6; i++) {
  const [x, y] = [0.5 - 0.045 * (i % 3), i < 3 ? 0.03 : -0.03];
  body.add(
    i === 0 ? "marking" : "gunmetal",
    box([0.022, 0.03, 0.012], [x, y, 0.4 + 0.28 * (x - 0.38)], 0.27),
  );
}
body.add(
  "trim",
  facing(
    panel(
      [1.3, 0.47, 0.1],
      [1.3, -0.47, 0.1],
      [1.3, -0.47, 0.56],
      [1.3, 0.47, 0.56],
    ),
    BACK,
  ),
);
// The wall behind the seats, with a small window over the engine.
{
  const x = -0.4;
  const half: Point3[] = [
    [x, 0, 0.1],
    [x, 0.75, 0.1],
    ...[0.75, 0.73, 0.7, 0.66, 0.62, 0.56, 0.5, 0.42, 0.3, 0.15, 0].map(
      (y): Point3 => [x, y, above(x, y).z - 0.004],
    ),
  ];
  body.both("trim", facing(panel(...half), AHEAD));
  body.add(
    "visor",
    plateIn(
      roundedLine([0.36, 0.055], 5, 20),
      (p, q) => new Vector3(x + 0.004, p, 0.97 + q),
      AHEAD,
    ),
  );
}

// Two bucket seats.
const SEAT_LINE: [x: number, z: number, half: number, side: number][] = [
  [0.44, 0.27, 0.2, 0.05],
  [0.4, 0.3, 0.215, 0.075],
  [0.15, 0.235, 0.225, 0.1],
  [-0.04, 0.24, 0.23, 0.12],
  [-0.17, 0.38, 0.235, 0.13],
  [-0.27, 0.62, 0.24, 0.12],
  [-0.31, 0.76, 0.2, 0.06],
  [-0.33, 0.8, 0.12, 0.03],
  [-0.345, 0.95, 0.115, 0.025],
  [-0.36, 0.98, 0.1, 0],
];
{
  const rows = SEAT_LINE.map(([x, z, half, side], i) => {
    const [px, pz] = SEAT_LINE[Math.max(i - 1, 0)] as (typeof SEAT_LINE)[0];
    const [nx, nz] = SEAT_LINE[
      Math.min(i + 1, SEAT_LINE.length - 1)
    ] as (typeof SEAT_LINE)[0];
    // The sides stand up from the seat, towards whoever sits in it.
    const long = Math.hypot(nx - px, nz - pz);
    const [ux, uz] = [(nz - pz) / long, -(nx - px) / long];
    return (
      [
        [-1.06, -0.12],
        [-1.05, 0.8],
        [-0.93, 1],
        [-0.72, 0.35],
        [-0.45, 0],
        [0.45, 0],
        [0.72, 0.35],
        [0.93, 1],
        [1.05, 0.8],
        [1.06, -0.12],
      ] as Point2[]
    ).map(
      ([across, up]) =>
        new Vector3(x + ux * up * side, across * half, z + uz * up * side),
    );
  });
  const part = (from: number, to: number) =>
    facing(sheet(rows.map((row) => row.slice(from, to))), new Vector3(1, 0, 1));
  for (const y of [SEAT, -SEAT]) {
    const there = (shape: BufferGeometry) => shape.translate(0, y, 0);
    body.add("trim", there(part(0, 5)), there(part(5, 10)));
    body.add("suit", there(part(4, 6)));
  }
}

// The driver. Hard to see behind the glass, so with few triangles.
body.error = 0.0012;
addHelmet(body, [-0.08, SEAT, 0.945]);
body.error = 0.003;
const suit = await suitOver(
  [
    [
      [0.3, 0.07, 0.3, 0.1],
      [0.06, 0.08, 0.47, 0.115],
      [-0.09, 0.085, 0.66, 0.085],
    ],
    [
      [-0.1, 0, 0.69, 0.075],
      [-0.09, 0, 0.8, 0.058],
    ],
    [
      [-0.09, 0.155, 0.655, 0.062],
      [0, 0.2, 0.6, 0.051],
      [0.1, 0.225, 0.55, 0.043],
    ],
    [
      [0.3, 0.09, 0.3, 0.08],
      [0.66, 0.12, 0.41, 0.065],
      [0.88, 0.11, 0.33, 0.056],
      [1.08, 0.1, 0.2, 0.045],
    ],
  ],
  0.08,
);
// It is made for the middle of the car, and goes over to the seat.
body.add("suit", suit.translate(0, SEAT, 0));

// ------------------------------------------------------------------- wheels

/** Five pairs of spokes, as they would be milled out of one piece of aluminium. */
const makeOwnWheel = () =>
  makeWheel(spec.tyres, (wheel, { radius, face }) => {
    for (let i = 0; i < 10; i++) {
      const pair = (Math.floor(i / 2) / 5) * 2 * Math.PI;
      const side = i % 2 ? 1 : -1;
      const rows = steps(0, 1, 4).map((share) => {
        const r = mix(0.042, radius + 0.003, share);
        // They spread out towards the rim, and get wider where they meet it.
        const angle = pair + side * mix(0.2, 0.225, share);
        const half = 0.0115 + 0.0035 * (1 - share) + 0.011 * share ** 6;
        const y = face - 0.046 + 0.05 * share ** 1.7;
        return (
          [
            [-1, 0.036 - 0.012 * share],
            [-1, 0.0035],
            [-0.68, 0],
            [0.68, 0],
            [1, 0.0035],
            [1, 0.036 - 0.012 * share],
          ] as Point2[]
        ).map(
          ([across, sunk]) =>
            new Vector3(
              r * Math.cos(angle) - across * half * Math.sin(angle),
              y - sunk,
              r * Math.sin(angle) + across * half * Math.cos(angle),
            ),
        );
      });
      const part = (from: number, to: number) =>
        facing(sheet(rows.map((row) => row.slice(from, to))), SIDE);
      wheel.add("metal", part(1, 5));
      wheel.add("gunmetal", part(0, 2), part(4, 6));
    }
    wheel.add(
      "metal",
      turned(
        [
          [0.062, face - 0.085],
          [0.062, face - 0.05],
          [0.057, face - 0.044],
          [0.028, face - 0.044],
          [0.026, face - 0.05],
        ],
        20,
      ),
    );
    wheel.add(
      "trim",
      turned(
        [
          [0.026, face - 0.05],
          [0.022, face - 0.036],
          [0, face - 0.034],
        ],
        16,
      ),
    );
    for (let i = 0; i < 5; i++) {
      const angle = ((i + 0.5) / 5) * 2 * Math.PI;
      wheel.add(
        "gunmetal",
        new CylinderGeometry(0.0075, 0.0085, 0.014, 6).translate(
          0.043 * Math.cos(angle),
          face - 0.038,
          0.043 * Math.sin(angle),
        ),
      );
    }
  });

await finishCar(
  "Perigee",
  "road-perigee.glb",
  body,
  spec,
  makeOwnWheel,
  {
    column: [0.42, SEAT, 0.68],
    lean: 0.35,
    eyes: [-0.02, SEAT, 0.965],
    elbow: [0.1, 0.225, 0.55],
  },
  PIPES,
);
