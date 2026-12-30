// Builds Perigee, the mid-engined road car, and writes it to
// assets/cars/road-perigee.glb. Run it with `node tools/make-perigee.ts`.
//
// It is an original design, drawn out of arcs like the paths of satellites: one
// from the nose over the cabin to the tail, and one along each side that curls
// into the air intake.
import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  SphereGeometry,
  Vector3,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import spec from "../../cars/road-perigee.json" with { type: "json" };
import {
  addHelmet,
  arc,
  ball,
  box,
  facing,
  logo,
  mix,
  Part,
  type Placing,
  type Point2,
  type Point3,
  panel,
  plate,
  sheet,
  stroke,
  tube,
} from "./build.ts";
import { suitOver } from "./glove.ts";
import { finishCar, makeWheel } from "./road.ts";

const FRONT = spec.chassis.wheelbase / 2;
const REAR = -FRONT;
const { radius: TYRE } = spec.tyres;

const body = new Part();

// ---------------------------------------------------------------- the shell

/**
 * The left half of the body as a net of points, from the nose to the tail. Each
 * row goes from the sill up the side, over the wing and the glass to the middle.
 * The skin is pulled towards the points without touching them, which is what
 * makes it smooth everywhere.
 */
// biome-ignore format: a table is easier to compare in columns
const NET: [x: number, ...Point2[]][] = [
  // x, then the sill, three up the side, the shoulder, the belt, the glass, the rail and the roof
  [2.24, [0.86, 0.12], [0.83, 0.15], [0.78, 0.185], [0.71, 0.21], [0.62, 0.23], [0.5, 0.245], [0.38, 0.255], [0.25, 0.262], [0.12, 0.265], [0, 0.265]],
  [2.24, [0.91, 0.12], [0.915, 0.19], [0.89, 0.28], [0.84, 0.34], [0.76, 0.365], [0.6, 0.36], [0.45, 0.36], [0.3, 0.36], [0.14, 0.36], [0, 0.36]],
  [2.02, [0.93, 0.13], [0.955, 0.22], [0.95, 0.34], [0.91, 0.46], [0.83, 0.545], [0.66, 0.51], [0.48, 0.475], [0.32, 0.465], [0.15, 0.465], [0, 0.465]],
  [1.75, [0.95, 0.12], [0.985, 0.22], [0.99, 0.4], [0.97, 0.6], [0.86, 0.73], [0.66, 0.635], [0.48, 0.58], [0.32, 0.565], [0.15, 0.57], [0, 0.57]],
  [1.45, [0.95, 0.12], [0.99, 0.24], [1.01, 0.46], [1.0, 0.7], [0.86, 0.855], [0.64, 0.7], [0.47, 0.622], [0.31, 0.61], [0.15, 0.618], [0, 0.618]],
  [1.15, [0.95, 0.12], [0.985, 0.24], [1.0, 0.45], [0.985, 0.69], [0.85, 0.855], [0.69, 0.725], [0.56, 0.68], [0.39, 0.688], [0.17, 0.705], [0, 0.705]],
  [0.85, [0.94, 0.12], [0.955, 0.24], [0.945, 0.44], [0.925, 0.65], [0.835, 0.8], [0.735, 0.76], [0.67, 0.785], [0.52, 0.838], [0.22, 0.864], [0, 0.864]],
  [0.5, [0.925, 0.12], [0.94, 0.24], [0.915, 0.43], [0.9, 0.62], [0.84, 0.76], [0.765, 0.77], [0.7, 0.87], [0.56, 1.0], [0.24, 1.035], [0, 1.035]],
  [0.15, [0.925, 0.12], [0.94, 0.24], [0.915, 0.43], [0.9, 0.62], [0.85, 0.765], [0.77, 0.785], [0.69, 0.92], [0.555, 1.08], [0.25, 1.12], [0, 1.12]],
  [-0.2, [0.93, 0.12], [0.95, 0.24], [0.935, 0.44], [0.92, 0.65], [0.865, 0.79], [0.775, 0.805], [0.69, 0.93], [0.55, 1.095], [0.24, 1.135], [0, 1.135]],
  [-0.55, [0.94, 0.12], [0.965, 0.24], [0.965, 0.45], [0.955, 0.67], [0.89, 0.835], [0.775, 0.835], [0.66, 0.93], [0.51, 1.07], [0.23, 1.105], [0, 1.105]],
  [-0.95, [0.95, 0.12], [0.99, 0.24], [1.01, 0.47], [1.005, 0.74], [0.915, 0.92], [0.75, 0.87], [0.6, 0.915], [0.44, 1.005], [0.21, 1.035], [0, 1.035]],
  [-1.35, [0.95, 0.12], [1.0, 0.24], [1.03, 0.48], [1.025, 0.76], [0.92, 0.96], [0.73, 0.875], [0.55, 0.875], [0.37, 0.925], [0.18, 0.95], [0, 0.95]],
  [-1.75, [0.95, 0.14], [0.995, 0.26], [1.02, 0.48], [1.01, 0.72], [0.9, 0.9], [0.71, 0.84], [0.53, 0.84], [0.35, 0.86], [0.18, 0.875], [0, 0.875]],
  [-2.05, [0.92, 0.22], [0.97, 0.32], [0.985, 0.5], [0.97, 0.68], [0.87, 0.82], [0.7, 0.82], [0.52, 0.825], [0.35, 0.83], [0.18, 0.835], [0, 0.835]],
  [-2.24, [0.88, 0.28], [0.92, 0.36], [0.935, 0.5], [0.92, 0.66], [0.84, 0.78], [0.68, 0.8], [0.51, 0.81], [0.34, 0.815], [0.17, 0.815], [0, 0.815]],
];

/** Two points close together pull the skin into a tighter curve. */
const TIGHT = [4, 5, 7];
const tightened = (row: Vector3[]) =>
  row.flatMap((point, i) => {
    if (!TIGHT.includes(i)) return [point];
    const towards = (k: number) => point.clone().lerp(row[k] as Vector3, 0.22);
    return [towards(i - 1), towards(i + 1)];
  });

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);

/** Seen from above, the nose and the tail are arcs too. */
const swept = (x: number, y: number) =>
  x -
  0.36 * clamp((x - 1.2) / 0.9) * y ** 2 +
  0.16 * clamp((-x - 1.6) / 0.6) * y ** 2;
const POINTS = NET.map(([x, ...row]) =>
  tightened(
    row.map(([y, z], i) => {
      // Level next to the middle, or the two halves would meet in a ridge.
      const isNext = i === row.length - 2;
      return new Vector3(swept(x, isNext ? 0 : y), y, z);
    }),
  ),
);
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

/** The skin. `t` runs from the nose to the tail, `u` from the sill to the middle. */
const shell = (t: number, u: number) => {
  const [row, along] = pulls(LAST_T, t);
  const [column, across] = pulls(LAST_U, u);
  const at = new Vector3();
  along.forEach((a, i) => {
    across.forEach((b, j) => {
      at.addScaledVector(POINTS[row + i]?.[column + j] as Vector3, a * b);
    });
  });
  return at;
};

/** Which way the skin faces. */
function outOf(t: number, u: number): Vector3 {
  const h = 2e-3;
  const back = shell(Math.min(t + h, LAST_T), u);
  const up = shell(t, Math.min(u + h, LAST_U));
  back.sub(shell(Math.max(t - h, 0), u));
  up.sub(shell(t, Math.max(u - h, 0)));
  return back.cross(up).normalize();
}

/** Above 0 where a piece of the skin stays. */
type Cut = (at: Vector3) => number;

const steps = (from: number, to: number, count: number) =>
  Array.from({ length: count + 1 }, (_, i) => mix(from, to, i / count));

interface Piece {
  ts?: number[];
  us?: number[];
  /** How far it stands out, m. */
  lift?: number | Cut;
  /** Turns it over, for a lining that is seen from inside. */
  isLining?: boolean;
}

// Closer together where the lamps, the arches, the intakes and the shoulder are.
const FINE_T = [
  ...steps(0, 1.4, 11),
  ...steps(1.4, 2.4, 9).slice(1),
  ...steps(2.4, 5, 14).slice(1),
  ...steps(5, 8.3, 11).slice(1),
  ...steps(8.3, 9.5, 10).slice(1),
  ...steps(9.5, 11.2, 7).slice(1),
  ...steps(11.2, 12.4, 9).slice(1),
  ...steps(12.4, LAST_T, 2).slice(1),
];
const FINE_U = [
  ...steps(0, 1.6, 4),
  ...steps(1.6, 3.4, 10).slice(1),
  ...steps(3.4, 5.4, 5).slice(1),
  ...steps(5.4, 7.8, 9).slice(1),
  ...steps(7.8, LAST_U, 4).slice(1),
];

/** A place, and which way the skin faces there. */
interface Spot {
  at: Vector3;
  out: Vector3;
}
/** The line where something was cut, in pairs of places. */
type Edge = [Spot, Spot][];

/**
 * A piece of the skin, cut out along the line where `keep` is 0. It comes with its
 * edge, for giving the metal a thickness.
 */
function piece(
  keep: Cut,
  { ts = FINE_T, us = FINE_U, lift = 0, isLining }: Piece = {},
): { shape: BufferGeometry; edge: Edge } {
  type Corner = { t: number; u: number; left: number };
  const positions: number[] = [];
  const normals: number[] = [];
  const edge: Edge = [];
  const corner = (t: number, u: number): Corner => ({
    t,
    u,
    left: keep(shell(t, u)),
  });
  const place = ({ t, u }: Corner): Spot => {
    const [at, out] = [shell(t, u), outOf(t, u)];
    const far = typeof lift === "number" ? lift : lift(at);
    return { at: at.addScaledVector(out, far), out };
  };
  /** Where the cut runs between a corner that stays and one that goes. */
  const crossing = (stays: Corner, goes: Corner): Corner => {
    const between = (share: number) =>
      corner(mix(stays.t, goes.t, share), mix(stays.u, goes.u, share));
    let [low, high] = [0, 1];
    for (let i = 0; i < 16; i++) {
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
      const three = [0, i, i + 1].map((k) => placed[k] as Spot);
      for (const { at, out } of isLining ? three.toReversed() : three) {
        positions.push(...at.toArray());
        normals.push(...out.toArray());
      }
    }
    if (crossed.length === 2) {
      edge.push(crossed.map(place) as [Spot, Spot]);
    }
  };
  const grid = ts.map((t) => us.map((u) => corner(t, u)));
  for (let i = 0; i + 1 < ts.length; i++) {
    for (let j = 0; j + 1 < us.length; j++) {
      const at = (di: number, dj: number) => grid[i + di]?.[j + dj] as Corner;
      cut([at(0, 0), at(1, 0), at(0, 1)]);
      cut([at(0, 1), at(1, 0), at(1, 1)]);
    }
  }
  const lit = isLining ? normals.map((value) => -value) : normals;
  const shape = new BufferGeometry()
    .setAttribute(
      "position",
      new BufferAttribute(new Float32Array(positions), 3),
    )
    .setAttribute("normal", new BufferAttribute(new Float32Array(lit), 3));
  return { shape, edge };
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

/** The skin on a grid, for finding a place on it. */
const GRID = steps(0, LAST_T, 52).flatMap((t) =>
  steps(0, LAST_U, 30).map((u) => ({ t, u, at: shell(t, u) })),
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
    ({ t, u }) =>
      (axes !== "yz" || t < 3) && (axes !== "xz" || u > 5.2 === isGlass),
  );
  return (p: number, q: number): Vector3 => {
    const off = (at: Vector3) => Math.hypot(at[a] - p, at[b] - q);
    let { t, u } = near.reduce((best, one) =>
      off(one.at) < off(best.at) ? one : best,
    );
    // Newton's method: from there, along the slopes of the skin.
    for (let i = 0; i < 6; i++) {
      const at = shell(t, u);
      const h = 1e-3;
      const [dt, du] = [t < 1 ? h : -h, u < 1 ? h : -h];
      const alongT = shell(t + dt, u)
        .sub(at)
        .divideScalar(dt);
      const alongU = shell(t, u + du)
        .sub(at)
        .divideScalar(du);
      const size = alongT[a] * alongU[b] - alongT[b] * alongU[a];
      const [toP, toQ] = [p - at[a], q - at[b]];
      t += (toP * alongU[b] - toQ * alongU[a]) / size;
      u += (toQ * alongT[a] - toP * alongT[b]) / size;
      t = Math.min(Math.max(t, 0), LAST_T);
      u = Math.min(Math.max(u, 0), LAST_U);
    }
    return shell(t, u).addScaledVector(outOf(t, u), lift);
  };
}

const [SIDE, INWARDS] = [new Vector3(0, 1, 0), new Vector3(0, -1, 0)];
const [UP, DOWN] = [new Vector3(0, 0, 1), new Vector3(0, 0, -1)];
const [AHEAD, BACK] = [new Vector3(1, 0, 0), new Vector3(-1, 0, 0)];

// ------------------------------------------------------- the lines of the car

/** A shallow arc between two points, which stands `rise` above the straight line. */
const bow =
  ([x0, z0]: Point2, [x1, z1]: Point2, rise: number) =>
  (x: number) => {
    const share = (x - x0) / (x1 - x0);
    return mix(z0, z1, share) + 4 * rise * share * (1 - share);
  };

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
  const round = Math.hypot(
    (x - CURL.x) / CURL.length,
    (z - CURL.z) / CURL.height,
  );
  return CURL.height * (1 - round);
};
const fromSide = seenAlong("xz");
/** The side pushed in between the arcs. `up` goes from the lower to the upper one. */
const hollow = (x: number, up: number) => {
  const along = Math.max(x, CURL.x);
  const at = fromSide(x, mix(lowArc(along), highArc(along), up));
  const back = clamp((TIP[0] - x) / (TIP[0] - CURL.x));
  // Deeper towards the back. Steep above the lower arc, level at the upper one.
  const deep = 0.15 * back ** 1.8 * 6.75 * up * (1 - up) ** 2;
  // Behind the skin it keeps clear of it.
  return at.setY(at.y - deep - 0.3 * Math.max(CURL.x - 0.01 - x, 0));
};

// The glass sits inside one round line, seen from above. From the side, an arc
// over the side window and another above it leave a crescent between them.
const CABIN = { length: 1.2, width: 0.765 };
/** A circle that is nearly a square, from 1 in the middle to 0 at the end. */
const ROUND = 3.7;
const rounded = (share: number) =>
  (1 - Math.min(Math.abs(share), 1) ** ROUND) ** (1 / ROUND);
/** Half of the width of the cabin, and where its front is. */
const cabinSide = (x: number) => CABIN.width * rounded(x / CABIN.length);
const cowl = (y: number) => CABIN.length * rounded(y / CABIN.width);
const inCabin: Cut = ({ x, y }) =>
  CABIN.width *
  (1 -
    Math.hypot(
      ...[x / CABIN.length, y / CABIN.width].map(
        (share) => Math.abs(share) ** (ROUND / 2),
      ),
    ) **
      (2 / ROUND));
const glassArc = bow([1.0, 0.728], [-0.86, 0.905], 0.167);
const roofArc = bow([1.08, 0.708], [-1.12, 0.93], 0.213);
/** Where the screen meets the roof, seen from above. */
const header = (y: number) => 0.38 - 0.3 * y ** 2;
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

// The hole over the engine is an ellipse.
const ENGINE = { x: -1.2, length: 0.56, width: 0.36 };
const inEngine: Cut = ({ x, y }) =>
  ENGINE.width *
  (1 - Math.hypot((x - ENGINE.x) / ENGINE.length, y / ENGINE.width));

/** The dark strip along the bottom. */
const sillArc = bow([0.95, 0.16], [-0.95, 0.16], 0.035);
const inSill: Cut = ({ x, z }) => Math.min(sillArc(x) - z, 1.2 - Math.abs(x));

// Each head lamp is a crescent between two arcs, seen from the front.
const lampArc = (rise: number) => bow([0.44, 0.42], [0.915, 0.575], rise);
const [LAMP_LOW, LAMP_HIGH] = [lampArc(0.026), lampArc(0.092)];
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

const not =
  (cut: Cut): Cut =>
  (at) =>
    -cut(at);
/** A little more, for what lies under the edge of something else. */
const wider =
  (cut: Cut): Cut =>
  (at) =>
    cut(at) + 0.012;
const all =
  (...cuts: Cut[]): Cut =>
  (at) =>
    Math.min(...cuts.map((cut) => cut(at)));

// --------------------------------------------------------------- the outside

const paint = piece(
  all(
    outsideArches,
    not(inHollow),
    not(inSideGlass),
    not(inRail),
    not(inScreen),
    not(inEngine),
    not(inSill),
    not(inLamp),
    not(inVent),
  ),
);
body.both("crimson", paint.shape);
const rail = piece(inRail);
body.both("chalk", rail.shape);
body.both(
  "carbon",
  piece(all(inSill, outsideArches), { lift: 0.004 }).shape,
  piece(wider(inVent), { lift: -0.015 }).shape,
);
const glass = {
  ts: steps(3, 11, 34),
  us: steps(4.8, LAST_U, 10),
  lift: -0.004,
};
body.both(
  "visor",
  piece(wider(inSideGlass), glass).shape,
  piece(wider(inScreen), glass).shape,
);
const nearAxle = ({ at }: Spot) =>
  Math.min(Math.abs(at.x - FRONT), Math.abs(at.x - REAR)) < ARCH + 0.01 &&
  at.y > 0.86 &&
  at.z < 0.75;
const nearHollow = ({ at }: Spot) =>
  at.x > CURL.x && Math.abs(inHollow(at)) < 0.001;
const nearEngine = ({ at }: Spot) => Math.abs(inEngine(at)) < 0.01;
body.both(
  "carbon",
  wall(
    paint.edge.filter(([a]) => nearAxle(a)),
    ({ at }) => new Vector3(0, 0.86 - at.y, 0),
  ),
  wall(
    paint.edge.filter(
      ([a]) => !nearAxle(a) && !nearEngine(a) && !nearHollow(a),
    ),
    ({ out }) => out.clone().multiplyScalar(-0.016),
  ),
  // The engine sits in a well.
  wall(
    paint.edge.filter(([a]) => nearEngine(a)),
    ({ at }) => new Vector3(0, 0, 0.56 - at.z),
  ),
  wall(rail.edge, ({ out }) => out.clone().multiplyScalar(-0.012)),
);

for (const x of [FRONT, REAR]) {
  // It goes further in at the front and the back than on top, which is where a
  // wheel that is steered needs the room.
  const rows = steps(-0.62, Math.PI + 0.62, 24).map((angle) => {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const at = (radius: number, y: number) =>
      new Vector3(x + radius * cos, y, TYRE + radius * sin);
    const inner = new Vector3(
      x + 0.25 * cos * Math.sqrt(Math.abs(cos)),
      0.7 - 0.2 * Math.abs(cos),
      TYRE + 0.355 * sin,
    );
    return [
      at(ARCH - 0.002, 0.9),
      at(ARCH - 0.002, 0.8),
      inner,
      at(0.02, 0.45),
    ];
  });
  body.both("carbon", sheet(rows, true));
}

// The hollow in the side, which goes on behind the skin as the duct of the intake.
// It goes on a little under the skin, so that no gap shows between them.
const HEIGHTS = [0, 0.04, 0.1, 0.18, 0.28, 0.4, 0.55, 0.75, 1, 1.04];
const hollowRows = (from: number, to: number, count: number) =>
  steps(from, to, count).map((x) => HEIGHTS.map((up) => hollow(x, up)));
body.both(
  "crimson",
  facing(sheet(hollowRows(TIP[0], CURL.x - 0.06, 28)), SIDE),
);
body.both(
  "carbon",
  facing(sheet(hollowRows(CURL.x - 0.06, -0.88, 6)), SIDE),
  // The far end, and the back of the skin over it.
  facing(
    sheet([
      HEIGHTS.map((up) => hollow(-0.8, up)),
      HEIGHTS.map((up) => {
        const at = fromSide(-0.8, mix(0.45, 0.75, up));
        return at.setY(at.y - 0.012);
      }),
    ]),
    AHEAD,
  ),
);

// ----------------------------------------------------------------- the lamps

const onNose = (lift: number): Placing => ({
  at: seenAlong("yz", lift),
  out: AHEAD,
});
/** The skin between two arcs, seen from the front. */
const crescent = (
  low: (y: number) => number,
  high: (y: number) => number,
  [from, to]: Point2,
  lift: number,
) => {
  const { at, out } = onNose(lift);
  const rows = steps(from, to, 20).map((y) =>
    steps(low(y), high(y), 2).map((z) => at(y, z)),
  );
  return facing(sheet(rows), out);
};
body.both(
  "visor",
  piece(all(wider(inLamp), outsideArches), { lift: -0.014 }).shape,
);
body.both(
  "light",
  crescent(lampArc(0.047), lampArc(0.077), [0.475, 0.895], -0.007),
);

// -------------------------------------------------------------- engine cover

/** Louvres that follow circles round a point ahead of the car. */
const FOCUS = 0.5;
const LOUVRES = 6;
for (let i = 0; i < LOUVRES; i++) {
  const [from, to] = [i, i + 0.74].map(
    (n) => FOCUS - ENGINE.x - ENGINE.length + 0.03 + (n * 1.08) / LOUVRES,
  ) as Point2;
  const away = ({ x, y }: Vector3) => Math.hypot(x - FOCUS, y);
  const slat = piece(
    (at) => Math.min(inEngine(at) + 0.004, away(at) - from, to - away(at)),
    {
      ts: steps(8.6, 12.2, 30),
      us: steps(LAST_U - 3.4, LAST_U, 6),
      // The back edge stands up, so that hot air is drawn out under it.
      lift: (at) => mix(-0.036, 0.003, (away(at) - from) / (to - from)),
    },
  );
  body.both("carbon", slat.shape);
  body.both(
    "carbon",
    wall(slat.edge, () => new Vector3(0, 0, -0.012)),
  );
}
// The engine under them: ten intakes in two rows on a block.
body.add("carbon", box([1.2, 0.8, 0.02], [ENGINE.x, 0, 0.56]));
body.both("marking", box([0.62, 0.13, 0.09], [-1.15, 0.2, 0.7]));
body.add("gunmetal", box([0.7, 0.24, 0.1], [-1.15, 0, 0.72]));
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
      5,
      6,
    ),
  );
}

// ------------------------------------------------------------------ the nose

const LIP = steps(0, LAST_U, 24).map((u) => shell(0, u));
/** The lip of the mouth, moved back and up. */
const behindLip = (back: number, z: number) =>
  LIP.map(({ x, y }) => new Vector3(x - back, y, z));
body.both(
  "carbon",
  sheet(
    [
      LIP,
      LIP.map(({ x, y, z }) => new Vector3(x - 0.05, y, z + 0.01)),
      LIP.map(({ x, y, z }) => new Vector3(x - 0.24, y, z)),
      behindLip(0.3, 0.12),
      behindLip(0.3, 0.07),
    ],
    true,
  ),
);
/** The front edge of something across the car: an arc with round corners. */
const bowed = (front: number, z: number, half: number) =>
  steps(0, half, 20).map((y) => {
    const corner = clamp((y / half - 0.8) / 0.2);
    return new Vector3(swept(front - 0.22 * corner ** 2, y), y, z);
  });
/** A flat blade with that front edge, as far back as `back`. */
function blade(edge: Vector3[], back: number, thick: number): BufferGeometry {
  const rows = edge.map(({ x, y, z }) =>
    [
      [swept(back, y), thick / 2],
      [x - thick, thick / 2],
      [x, 0],
      [x - thick, -thick / 2],
      [swept(back, y), -thick / 2],
    ].map(([ahead, up]) => new Vector3(ahead, y, z + (up as number))),
  );
  return sheet(rows);
}
const splitter = bowed(2.27, 0.072, 0.9);
body.both(
  "carbon",
  blade(splitter, 1.72, 0.014),
  blade(bowed(2.215, 0.165, 0.78), 1.9, 0.014),
);
body.both(
  "marking",
  tube(
    splitter.map((point) => point.toArray() as Point3),
    0.004,
    20,
    4,
  ),
);

// ------------------------------------------------------------------ the tail

const CORNER = shell(LAST_T, 0);
const TAIL = [
  ...[0, 0.35, 0.7].map(
    (share) =>
      new Vector3(swept(-2.24, CORNER.y * share), CORNER.y * share, CORNER.z),
  ),
  ...steps(0, LAST_U, 26).map((u) => shell(LAST_T, u)),
];
/** The edge of the tail, shrunk towards its middle and moved forward. */
const fascia = (share: number, ahead: number) =>
  TAIL.map(({ y, z }) => {
    const inY = y * share;
    return new Vector3(swept(-2.24, inY) + ahead, inY, mix(0.55, z, share));
  });
body.both(
  "carbon",
  sheet([TAIL, fascia(0.985, 0.05), fascia(0.6, 0.05), fascia(0, 0.05)]),
);
const onTail = (y: number, z: number, out: number) =>
  new Vector3(swept(-2.24, y) + 0.05 - out, y, z);

// A thin ring for a lamp, broken by a gap with a small lamp in it.
const RING = { y: 0.68, z: 0.585, radius: 0.088 };
const ringAt = (angle: number, radius: number, out: number) =>
  onTail(
    RING.y + radius * Math.cos(angle),
    RING.z + radius * Math.sin(angle),
    out,
  );
const round = (radius: number, out: number) =>
  steps(0, 2 * Math.PI, 28).map((angle) => ringAt(angle, radius, out));
body.both(
  "visor",
  facing(sheet([round(0.122, 0.004), round(0.115, 0.03)]), BACK),
  facing(
    sheet([
      round(0.115, 0.03),
      round(0.108, 0.03),
      round(0.098, 0.012),
      round(0, 0.012),
    ]),
    BACK,
  ),
);
body.both(
  "tail",
  tube(
    steps(-0.35, 1.5 * Math.PI - 0.15, 24).map(
      (angle) => ringAt(angle, RING.radius, 0.02).toArray() as Point3,
    ),
    0.0085,
    24,
    5,
  ),
);
const inGap = ringAt(-0.98, RING.radius, 0.02).toArray() as Point3;
body.both("light", ball(inGap, [0.012, 0.012, 0.012], 8));

// The exhausts, high up between the lamps.
const PIPES = [0.245, -0.245].map((y) => ({
  at: [-2.28, y, 0.595] as Point3,
  out: [-1, 0, 0.1] as Point3,
}));
for (const { at } of PIPES) {
  const [x, y, z] = at;
  const ring = (radius: number, inside: number) =>
    steps(0, 2 * Math.PI, 24).map(
      (angle) =>
        new Vector3(
          x + inside,
          y + radius * Math.cos(angle),
          z - 0.1 * inside + radius * Math.sin(angle),
        ),
    );
  body.add(
    "metal",
    sheet([
      ring(0.06, 0.16),
      ring(0.064, 0.006),
      ring(0.061, 0),
      ring(0.056, 0.006),
      ring(0.055, 0.05),
    ]),
  );
  body.add(
    "carbon",
    sheet([ring(0.055, 0.05), ring(0.052, 0.13), ring(0, 0.13)]),
  );
}

// The bumper is a crescent in the colour of the car, with the diffuser under it.
const bumperLow = bow([-0.95, 0.34], [0.95, 0.34], -0.04);
const bumperHigh = bow([-0.95, 0.41], [0.95, 0.41], 0.03);
const onBumper = (y: number, up: number) => {
  // It stands out in the middle, and runs into the body at its ends.
  const out = 0.02 + 0.055 * Math.sin(Math.PI * mix(0.12, 0.88, up));
  return onTail(
    y,
    mix(bumperLow(y), bumperHigh(y), up),
    out * (1 - (y / 0.94) ** 10),
  );
};
body.add(
  "crimson",
  facing(
    sheet(
      steps(-0.915, 0.915, 28).map((y) =>
        steps(0, 1, 5).map((up) => onBumper(y, up)),
      ),
    ),
    BACK,
  ),
);
const RAMP = steps(-1.72, -2.25, 10).map((x) => {
  const share = (x + 1.72) / -0.53;
  return [x, 0.075 + 0.2 * share ** 1.5] as Point2;
});
const ramp = (off: number) =>
  RAMP.map(([x, z]) => [0, 0.45, 0.862].map((y) => new Vector3(x, y, z + off)));
body.both("carbon", sheet(ramp(0)), sheet(ramp(0.006), true));
body.both(
  "carbon",
  // Closes the gap up to the corner of the body.
  plate(
    [
      [-1.72, 0.07],
      [-1.72, 0.2],
      [-2.2, 0.36],
      [-2.26, 0.13],
      [-2.1, 0.085],
      [-1.9, 0.064],
    ],
    0.86,
    0.008,
  ),
);
// Vanes in circles round each lamp, as far as they fit in the opening.
for (const radius of [0.17, 0.235, 0.3, 0.57, 0.625]) {
  const angles = steps(Math.PI * 0.5, Math.PI * 1.5, 40).filter((angle) => {
    const z = RING.z + radius * Math.sin(angle);
    return z > 0.44 && z < 0.735;
  });
  const row = (wider: number, out: number) =>
    angles.map((angle) => ringAt(angle, radius + wider, out));
  body.both(
    "gunmetal",
    facing(
      sheet([
        row(-0.004, 0),
        row(-0.004, 0.03),
        row(0.003, 0.03),
        row(0.003, 0),
      ]),
      BACK,
    ),
  );
}
for (const y of [0.12, 0.36, 0.6]) {
  body.both(
    "carbon",
    plate([...RAMP, [-2.26, 0.13], [-2.1, 0.085], [-1.9, 0.064]], y, 0.007),
  );
}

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
const wingShares = [...steps(0, 1, 6), ...steps(1.14, 2, 6)];
body.both(
  "carbon",
  facing(sheet(wingShares.map(wingRow)), UP),
  facing(
    panel(
      ...wingRow(2)
        .slice(0, -1)
        .map((p) => p.toArray() as Point3),
    ),
    DOWN,
  ),
);
body.both(
  "carbon",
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

// ----------------------------------------------------------------- the floor

// It faces down, so that the car also keeps the sun off the road.
for (const outline of [
  [
    [1.95, 0],
    [1.72, 0.5],
    [0.94, 0.5],
    [0.94, 0.9],
    [-0.94, 0.9],
    [-0.94, 0],
  ],
  [
    [-0.94, 0],
    [-0.94, 0.5],
    [-1.75, 0.5],
    [-1.75, 0],
  ],
]) {
  const corners = outline.map(([x, y]) => [x, y, 0.066] as Point3);
  body.both("carbon", facing(panel(...corners), DOWN));
}
body.both("carbon", box([1.8, 0.07, 0.014], [0, 0.94, 0.114]));

// ------------------------------------------------------ lines on the outside

/** The side of the car with the hollow in it, as it is seen from the side. */
const onSide = (lift: number): Placing => {
  const skin = seenAlong("xz", lift);
  return {
    out: SIDE,
    at: (x, z) => {
      if (inHollow(new Vector3(x, 1, z)) <= 0) return skin(x, z);
      const up = (z - lowArc(x)) / (highArc(x) - lowArc(x));
      return hollow(x, up).addScaledVector(SIDE, lift);
    },
  };
};
const fromAbove = (lift: number): Placing => ({
  at: seenAlong("xy", lift),
  out: UP,
});
const ellipse = (
  [x, y]: Point2,
  [long, wide]: Point2,
  from: number,
  to: number,
  count: number,
) =>
  steps(from, to, count).map(
    (angle) =>
      [x + long * Math.cos(angle), y + wide * Math.sin(angle)] as Point2,
  );

// The line along the side, which goes round the intake and back over itself.
body.both(
  "marking",
  stroke(
    [
      ...steps(TIP[0] - 0.02, CURL.x, 26).map(
        (x) => [x, lowArc(x) - 0.006] as Point2,
      ),
      ...ellipse(
        [CURL.x, CURL.z],
        [-CURL.length - 0.006, CURL.height + 0.006],
        -Math.PI / 2,
        Math.PI / 2,
        18,
      ).slice(1),
    ],
    0.008,
    onSide(0.003),
  ),
);

// The gaps round the doors, the bonnet and the engine cover, and the fuel flap.
// The skin is nearly level at the top, so the points are closer together there.
const upTo = (from: number, to: number) =>
  steps(1, 0, 22).map((left) => mix(to, from, left ** 2.5));
const doorFront = upTo(0.17, 0.765).map(
  (z) => [bow([0.17, 0.6], [0.8, 0.85], -0.03)(z), z] as Point2,
);
const doorBack = upTo(0.18, 0.822).map(
  (z) => [bow([0.17, -0.2], [0.85, -0.36], -0.03)(z), z] as Point2,
);
body.both(
  "visor",
  stroke(doorFront, 0.005, onSide(0.003)),
  stroke(doorBack, 0.005, onSide(0.003)),
  stroke(
    [
      ...ellipse([1.24, 0], [0.74, 0.62], 0, Math.PI / 2, 26),
      [1.1, 0.632],
      [0.99, 0.66],
    ],
    0.005,
    fromAbove(0.003),
  ),
  stroke(
    ellipse([-1.22, 0], [0.76, 0.47], 0, Math.PI, 40),
    0.005,
    fromAbove(0.003),
  ),
);
body.add(
  "visor",
  stroke(
    arc(-0.93, 0.83, 0.055, 0, 2 * Math.PI).slice(0, -1),
    0.004,
    fromAbove(0.003),
    true,
  ),
);

// The name on the doors.
for (const side of [1, -1]) {
  const { at } = onSide(0.002);
  const scale = 0.4 / 679;
  const out = new Vector3(0, side, 0);
  logo(body, {
    out,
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

// And on the bumper.
{
  const scale = 0.22 / 679;
  logo(body, {
    out: BACK,
    at: (x, y) => {
      const place = onBumper(
        (339 - x) * scale,
        0.4 - ((y - 110) * scale) / 0.17,
      );
      return place.setX(place.x - 0.003);
    },
  });
}

// Mirrors on thin arms.
const MIRROR: Point3 = [0.62, 1.005, 0.835];
body.both(
  "crimson",
  new SphereGeometry(1, 16, 7, 0, 2 * Math.PI, 0, Math.PI / 2)
    .rotateZ(-Math.PI / 2)
    .scale(0.11, 0.092, 0.045)
    .translate(...MIRROR),
);
body.both(
  "visor",
  new CircleGeometry(1, 20)
    .rotateY(-Math.PI / 2)
    .scale(1, 0.092, 0.045)
    .translate(...MIRROR),
);
body.both(
  "carbon",
  tube(
    [
      [0.71, 0.84, 0.755],
      [0.69, 0.89, 0.8],
      [0.66, 0.95, 0.825],
    ],
    0.012,
    8,
    6,
  ),
);

// ---------------------------------------------------------------- the inside

const SEAT = 0.36;
const above = seenAlong("xy");
const LINING = -0.024;
// The pillars beside the screen, and the lining of the roof.
const pillarSkin = seenAlong("xz", LINING, true);
body.both(
  "suit",
  facing(
    sheet(
      steps(0.97, -0.5, 18).map((x) =>
        steps(glassArc(x) - 0.012, roofArc(x) + 0.012, 2).map((z) =>
          pillarSkin(x, z),
        ),
      ),
    ),
    INWARDS,
  ),
  piece(
    ({ x, y, z }) =>
      Math.min(x + 0.5, header(y) + 0.012 - x, y < 0.3 ? 1 : z - roofArc(x)),
    {
      ts: steps(5.8, 9.2, 14),
      us: steps(LAST_U - 3.2, LAST_U, 8),
      lift: LINING,
      isLining: true,
    },
  ).shape,
);
// The insides of the doors, with a rail along the top.
const doorRows = steps(0.96, -0.5, 16).map((x) => {
  const y = cabinSide(x);
  const { z } = above(x, y);
  return [
    [y - 0.002, z - 0.004],
    [y - 0.035, z - 0.002],
    [y - 0.05, z - 0.03],
    [y - 0.025, z - 0.16],
    [y - 0.06, z - 0.22],
    [y - 0.04, 0.1],
  ].map(([across, up]) => new Vector3(x, across, up));
});
body.both(
  "carbon",
  facing(sheet(doorRows.map((row) => row.slice(0, 3))), INWARDS),
);
body.both("suit", facing(sheet(doorRows.map((row) => row.slice(2))), INWARDS));

/** The dash bulges over the steering wheel. */
const dashRows = steps(-0.7, 0.7, 28).map((y) => {
  const front = cowl(y) - 0.005;
  const bulge = 0.035 * Math.exp(-(((y - SEAT) / 0.15) ** 4));
  const back = 0.74 - 0.12 * y ** 2;
  return [
    [front, above(front, Math.abs(y)).z - 0.014],
    [back + 0.1, 0.7 + bulge],
    [back + 0.02, 0.697 + bulge],
    [back, 0.68 + bulge],
    [back + 0.012, 0.645],
    [back + 0.05, 0.56],
    [back + 0.12, 0.5],
  ].map(([x, z]) => new Vector3(x, y, z));
});
const towardsSeat = new Vector3(-1, 0, 1);
body.add(
  "suit",
  facing(sheet(dashRows.map((row) => row.slice(0, 4))), towardsSeat),
);
body.add(
  "carbon",
  facing(sheet(dashRows.map((row) => row.slice(3))), towardsSeat),
);
body.add(
  "marking",
  tube(
    dashRows.map((row) => (row[4] as Vector3).toArray() as Point3),
    0.0035,
    16,
    5,
  ),
);
// The tub that the seats stand in, narrower between the front wheels.
const tub = steps(1.3, -0.5, 8).map((x) => {
  const half = x > 0.95 ? 0.47 : 0.7;
  return [
    [half, 0.58],
    [half, 0.1],
    [0.14, 0.1],
    [0.1, 0.36],
    [0, 0.38],
  ].map(([y, z]) => new Vector3(x, y, z));
});
body.both("suit", facing(sheet(tub), UP));
body.add(
  "suit",
  facing(
    panel(
      [1.3, 0.47, 0.1],
      [1.3, -0.47, 0.1],
      [1.3, -0.47, 0.58],
      [1.3, 0.47, 0.58],
    ),
    BACK,
  ),
);

addHelmet(body, [-0.08, SEAT, 0.925]);
const suit = await suitOver(
  [
    [
      [0.3, 0.07, 0.26, 0.11],
      [0.06, 0.08, 0.46, 0.115],
      [-0.09, 0.085, 0.65, 0.085],
    ],
    [
      [-0.1, 0, 0.68, 0.075],
      [-0.09, 0, 0.78, 0.058],
    ],
    [
      [-0.09, 0.155, 0.64, 0.062],
      [0, 0.2, 0.59, 0.051],
      [0.1, 0.225, 0.55, 0.043],
    ],
    [
      [0.3, 0.09, 0.26, 0.085],
      [0.66, 0.12, 0.42, 0.068],
      [0.88, 0.11, 0.33, 0.056],
      [1.08, 0.1, 0.2, 0.045],
    ],
  ],
  0.08,
);
// It is made for the middle of the car, and goes over to the seat.
body.add("suit", suit.translate(0, SEAT, 0));

// ------------------------------------------------------------------- wheels

const makeOwnWheel = () =>
  makeWheel(spec.tyres, (wheel, { radius, face }) => {
    // Blades that swirl out from the middle, thick along their back.
    for (let i = 0; i < 9; i++) {
      const rows = steps(0, 1, 6).map((out) => {
        const r = mix(0.035, radius + 0.004, out);
        const middle = (i / 9) * 2 * Math.PI + 0.75 * out ** 1.5;
        const half = mix(0.016, 0.0125, out) / r + 0.05 * out ** 6;
        const y = face - 0.035 + 0.032 * out ** 2;
        const at = (side: number, sunk: number) =>
          new Vector3(
            r * Math.cos(middle + side * half),
            y - sunk,
            r * Math.sin(middle + side * half),
          );
        return [
          at(-1, 0.03),
          at(-1, 0.006),
          at(-0.2, 0),
          at(1, 0.012),
          at(1, 0.03),
        ];
      });
      wheel.add("metal", facing(sheet(rows), SIDE));
    }
    const flat = (y: number): Placing => ({
      at: (x, z) => new Vector3(x, y, z),
      out: SIDE,
    });
    // A ring broken by a gap, like the rear lamps.
    wheel.add(
      "marking",
      stroke(
        arc(0, 0, radius + 0.004, 0, 1.7 * Math.PI),
        0.007,
        flat(face + 0.021),
      ),
      new CylinderGeometry(0.021, 0.025, 0.02, 12).translate(0, face - 0.02, 0),
    );
    wheel.add(
      "gunmetal",
      new CylinderGeometry(0.046, 0.056, 0.05, 24).translate(0, face - 0.05, 0),
    );
  });

await finishCar(
  "Perigee",
  "road-perigee.glb",
  body,
  spec,
  makeOwnWheel,
  {
    column: [0.42, 0.36, 0.685],
    lean: 0.35,
    eyes: [-0.02, 0.36, 0.945],
    elbow: [0.1, 0.225, 0.55],
  },
  PIPES,
);
