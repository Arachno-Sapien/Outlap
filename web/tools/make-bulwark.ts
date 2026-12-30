// Builds the Bulwark GT and writes it to assets/cars/road-bulwark.glb.
// Run it with `node tools/make-bulwark.ts`.
//
// A front-engined touring-car racer with two doors, and an original design. The
// skin is a net of creases that run from the middle of the nose, round the corner,
// along the flank and round to the middle of the tail, so that the shoulder line
// is one curve. The bonnet, the glass, the roof and the boot fill in the top.
//
// What makes it look built instead of drawn: every edge is rounded, nothing is quite
// flat, and wherever two parts meet there is a gap, a seal or a row of fasteners.
import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Quaternion,
  Vector3,
} from "three";
import bulwark from "../../cars/road-bulwark.json" with { type: "json" };
import {
  addHelmet,
  arc,
  ball,
  box,
  type Colour,
  closely,
  facing,
  logo,
  mix,
  Part,
  type Placing,
  type Point2,
  type Point3,
  panel,
  plate,
  rod,
  smooth,
  stroke,
  tube,
  v,
  wing,
} from "./build.ts";
import { suitOver } from "./glove.ts";
import { finishCar, makeWheel, turned } from "./road.ts";
import { tinted } from "./steering-wheel.ts";

const { chassis, tyres } = bulwark;
const FRONT = chassis.wheelbase / 2;
const REAR = -FRONT;
const HUB = tyres.radius;

const body = new Part();

// ------------------------------------------------------------------ surfaces

/** A surface: two numbers say where on it. The first runs back, the second up. */
type Surface = (along: number, up: number) => Vector3;

const point = (at: Vector3) => at.toArray() as Point3;

/** Which way a surface faces, from how it runs close by. */
function outOf(on: Surface, along: number, up: number): Vector3 {
  const near = 1e-3;
  const back = on(along + near, up).sub(on(along - near, up));
  const across = on(along, up + near).sub(on(along, up - near));
  const out = back.cross(across);
  // The nose and the tail end in one point, where it has to look further in.
  if (out.length() < 1e-10)
    return outOf(on, along + (along > 1 ? -0.02 : 0.02), up);
  return out.normalize();
}

/** The same surface moved out by `lift` metres, or in if that is negative. */
const lifted =
  (on: Surface, lift: number): Surface =>
  (along, up) =>
    on(along, up).addScaledVector(outOf(on, along, up), lift);

/** Evenly spaced values that go through every one of `must`. */
function steps(count: number, from: number, ...must: number[]): number[] {
  const all = [from, ...must];
  const total = (all.at(-1) as number) - from;
  return [
    from,
    ...must.flatMap((to, i) => {
      const start = all[i] as number;
      const n = Math.max(1, Math.round((count * (to - start)) / total));
      return Array.from({ length: n }, (_, k) => mix(start, to, (k + 1) / n));
    }),
  ];
}

/** The ones from here to there. */
const stretch = (values: number[], [from, to]: Point2) =>
  values.filter((value) => value >= from && value <= to);

const grid = (alongs: number[], ups: number[]): Point2[][] =>
  alongs.map((along) => ups.map((up) => [along, up]));

/** Rows of corners as triangles, each turned to face the way its normals do. */
function net(
  rows: { at: Vector3; out: Vector3 }[][],
  isHole = (_row: number, _column: number) => false,
): BufferGeometry {
  const all = rows.flat();
  const across = rows[0]?.length ?? 0;
  const triangles: number[] = [];
  const add = (...abc: number[]) => {
    const [a, b, c] = abc.map((i) => all[i]) as [
      (typeof all)[number],
      (typeof all)[number],
      (typeof all)[number],
    ];
    const faces = b.at.clone().sub(a.at).cross(c.at.clone().sub(a.at));
    // Leaves out the ones that have shrunk to a line.
    if (faces.length() < 1e-9) return;
    const isBack = faces.dot(a.out.clone().add(b.out).add(c.out)) < 0;
    triangles.push(...(isBack ? abc.toReversed() : abc));
  };
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let j = 0; j + 1 < across; j++) {
      if (isHole(i, j)) continue;
      const a = i * across + j;
      add(a, a + across, a + 1);
      add(a + 1, a + across, a + across + 1);
    }
  }
  const shape = new BufferGeometry();
  for (const [name, values] of [
    ["position", all.map(({ at }) => at)],
    ["normal", all.map(({ out }) => out)],
  ] as const) {
    const flat = values.flatMap(({ x, y, z }) => [x, y, z]);
    shape.setAttribute(name, new BufferAttribute(new Float32Array(flat), 3));
  }
  return shape.setIndex(triangles);
}

/**
 * A surface as triangles, with a corner at every place in `places`. Its normals come
 * from the surface itself, so that two pieces of one surface join without a line,
 * and a few big triangles still look round.
 *
 * `lift` moves it out, or in if that is negative. It still faces the way it did
 * before, because a tight curve that is moved in too far folds over.
 */
function skin(
  on: Surface,
  places: Point2[][],
  {
    isHole,
    isInside = false,
    lift = 0,
  }: {
    isHole?: (along: number, up: number) => boolean;
    isInside?: boolean;
    lift?: number;
  } = {},
): BufferGeometry {
  const rows = places.map((row) =>
    row.map(([a, u]) => {
      const out = outOf(on, a, u);
      return {
        at: on(a, u).addScaledVector(out, lift),
        out: out.multiplyScalar(isInside ? -1 : 1),
      };
    }),
  );
  return net(rows, (i, j) => {
    const [low, high] = [places[i]?.[j], places[i + 1]?.[j + 1]] as [
      Point2,
      Point2,
    ];
    return !!isHole?.((low[0] + high[0]) / 2, (low[1] + high[1]) / 2);
  });
}

/** A closed shape round `middle`, facing away from it or, inside, towards it. */
function hull(
  on: Surface,
  places: Point2[][],
  middle: Vector3,
  isInside = false,
): BufferGeometry {
  const [along, up] = (places[1] as Point2[])[1] as Point2;
  const away = on(along, up).sub(middle);
  const isOut = outOf(on, along, up).dot(away) > 0;
  return skin(on, places, { isInside: isOut === isInside });
}

/** A ribbon between two lines, one pair of places after the other. */
function ribbon(pairs: (readonly [Vector3, Vector3])[], out: Vector3) {
  const corners = pairs.slice(1).flatMap(([c, d], i) => {
    const [a, b] = pairs[i] as readonly [Vector3, Vector3];
    return [a, c, b, b, c, d];
  });
  const shape = facing(new BufferGeometry().setFromPoints(corners), out);
  shape.computeVertexNormals();
  return shape;
}

/**
 * A patch of a surface moved from one height to another, with walls round it: a
 * pocket if it goes in and a pad if it comes out.
 */
function moved(
  on: Surface,
  alongs: number[],
  ups: number[],
  from: number,
  to: number,
): { face: BufferGeometry; walls: BufferGeometry[] } {
  const [a0, a1] = [alongs[0] as number, alongs.at(-1) as number];
  const [u0, u1] = [ups[0] as number, ups.at(-1) as number];
  const middle = lifted(on, from)((a0 + a1) / 2, (u0 + u1) / 2);
  const edges: Point2[][] = [
    alongs.map((a) => [a, u0]),
    alongs.map((a) => [a, u1]),
    ups.map((u) => [a0, u]),
    ups.map((u) => [a1, u]),
  ];
  const [top, bottom] = [lifted(on, from), lifted(on, to)];
  const walls = edges.map((edge) => {
    const [a, u] = edge[Math.floor(edge.length / 2)] as Point2;
    const out = top(a, u).sub(middle);
    return ribbon(
      edge.map(([a, u]) => [top(a, u), bottom(a, u)]),
      to > from ? out : out.negate(),
    );
  });
  return { face: skin(on, grid(alongs, ups), { lift: to }), walls };
}

/** A thin piece with this surface through the middle of it. */
function leaf(on: Surface, alongs: number[], ups: number[], thick: number) {
  const { face, walls } = moved(on, alongs, ups, -thick / 2, thick / 2);
  const back = skin(on, grid(alongs, ups), {
    lift: -thick / 2,
    isInside: true,
  });
  return [face, back, ...walls];
}

/**
 * A strip that follows a path on a surface, from one distance beside it to another.
 * Round an opening, more than 0 is outside it. `lean` tips its light sideways, which
 * makes a flat strip look like a rounded edge.
 */
function band(
  on: Surface,
  path: Point2[],
  [from, to]: Point2,
  lift = 0.001,
  lean = 0,
): BufferGeometry {
  const points = path.map(([a, u]) => lifted(on, lift)(a, u));
  const last = points.length - 1;
  const isLoop =
    (points[0] as Vector3).distanceTo(points[last] as Vector3) < 1e-6;
  const rows = points.map((at, i) => {
    const [a, u] = path[i] as Point2;
    const before = points[i > 0 ? i - 1 : isLoop ? last - 1 : 0] as Vector3;
    const after = points[i < last ? i + 1 : isLoop ? 1 : last] as Vector3;
    const out = outOf(on, a, u);
    const side = after.clone().sub(before).cross(out).normalize();
    const facingTo = out.clone().addScaledVector(side, lean).normalize();
    return [from, to].map((far) => ({
      at: at.clone().addScaledVector(side, far),
      out: facingTo,
    }));
  });
  return net(rows);
}

/** Where two parts of the body meet: a dark gap 4 mm wide between rounded edges. */
function gap(on: Surface, corners: Point2[]) {
  const path = corners.flatMap((here, i): Point2[] => {
    const next = corners[i + 1];
    if (!next) return [here];
    const count = Math.max(
      1,
      Math.ceil(on(...here).distanceTo(on(...next)) / 0.03),
    );
    return Array.from({ length: count }, (_, n) => [
      mix(here[0], next[0], n / count),
      mix(here[1], next[1], n / count),
    ]);
  });
  body.both("trim", band(on, path, [-0.0021, 0.0021], 0.002));
  for (const side of [1, -1]) {
    body.both(
      "crimson",
      band(on, path, [side * 0.0021, side * 0.0052], 0.0015, -0.7 * side),
    );
  }
}

// ------------------------------------------------------------------ openings

/**
 * A hole in a surface, with round corners. The hole itself is square with the grid,
 * and the paint fills in what lies between that and its real `shape`.
 */
interface Opening {
  alongs: Point2;
  ups: Point2;
  /** Its corners if it isn't square: front and back at the bottom, back and front. */
  shape?: [Point2, Point2, Point2, Point2];
  /** How far the corners are cut, along and up. */
  round: Point2;
  /** Which side is the middle of the car, where the other half carries on. */
  open?: "start" | "end" | "top";
}

const isIn =
  ({ alongs, ups }: Opening) =>
  (along: number, up: number) =>
    along > alongs[0] && along < alongs[1] && up > ups[0] && up < ups[1];

/** Which corners lie in the middle of the car. The last of them comes first. */
const OPEN = { start: [3, 0], end: [1, 2], top: [2, 3], none: [] };
/** The way round an opening, and beside each place the edge of the square hole. */
function outlineOf(opening: Opening): { at: Point2; edge: Point2 }[] {
  const { alongs, ups, round, open } = opening;
  const [[a0, a1], [u0, u1]] = [alongs, ups];
  const square: Point2[] = [
    [a0, u0],
    [a1, u0],
    [a1, u1],
    [a0, u1],
  ];
  const corners = opening.shape ?? square;
  const middle: number[] = OPEN[open ?? "none"];
  /** The nearest place on a side of the square, counted like its corners. */
  const onto = ([a, u]: Point2, side: number): Point2 =>
    side % 2 === 0 ? [a, side ? u1 : u0] : [side === 1 ? a1 : a0, u];
  const between = (a: Point2, b: Point2, share: number): Point2 => [
    mix(a[0], b[0], share),
    mix(a[1], b[1], share),
  ];
  const places: { at: Point2; edge: Point2 }[] = [];
  for (let k = 0; k < 4; k++) {
    const i = ((middle[1] ?? 0) + k) % 4;
    const here = corners[i] as Point2;
    const edge = square[i] as Point2;
    if (middle.includes(i)) {
      places.push({ at: here, edge });
      continue;
    }
    /** Where the curve starts, on the way to the next corner on this side. */
    const near = (to: Point2, side: number) => {
      const axis = side % 2;
      const far = Math.abs((to[axis] as number) - (here[axis] as number));
      return between(here, to, (round[axis] as number) / far);
    };
    const from = near(corners[(i + 3) % 4] as Point2, (i + 3) % 4);
    const to = near(corners[(i + 1) % 4] as Point2, i);
    for (let n = 0; n <= 6; n++) {
      const share = n / 6;
      const at = between(
        between(from, here, share),
        between(here, to, share),
        share,
      );
      const side = n < 3 ? (i + 3) % 4 : i;
      places.push({ at, edge: n === 3 ? edge : onto(at, side) });
    }
  }
  if (!open) places.push(places[0] as (typeof places)[number]);
  // Close enough together to follow the surface.
  return places.flatMap((place, i) => {
    const next = places[i + 1];
    if (!next) return [place];
    const count = Math.ceil(
      Math.max(
        Math.abs(next.at[0] - place.at[0]) / 0.04,
        Math.abs(next.at[1] - place.at[1]) / 0.2,
      ),
    );
    return Array.from({ length: Math.max(count, 1) }, (_, n) => ({
      at: between(place.at, next.at, n / count),
      edge: between(place.edge, next.edge, n / count),
    }));
  });
}
const roundOf = (opening: Opening) => outlineOf(opening).map(({ at }) => at);
/**
 * The paint between the square hole and the shape of an opening. It laps a little
 * over the panel round it, or light would show through where their corners differ.
 */
const fillOf = (on: Surface, opening: Opening) => {
  const middle = [mix(...opening.alongs, 0.5), mix(...opening.ups, 0.5)];
  return skin(
    on,
    outlineOf(opening).map(({ at, edge }) => [
      at,
      [
        edge[0] + 0.004 * Math.sign(edge[0] - (middle[0] as number)),
        edge[1] + 0.012 * Math.sign(edge[1] - (middle[1] as number)),
      ],
    ]),
    { lift: 0.0003 },
  );
};

/** A small patch of another colour with round corners. */
function patch(on: Surface, opening: Opening, lift: number) {
  const { alongs, ups } = opening;
  const middle: Point2 = [mix(...alongs, 0.5), mix(...ups, 0.5)];
  return skin(
    on,
    roundOf(opening).map((place) => [middle, place]),
    { lift },
  );
}

// -------------------------------------------------------------- other shapes

/** A flat sheet with these corners, facing this way. */
const facet = (out: Point3, ...points: Point3[]) =>
  facing(panel(...points), v(out));

/** A drawing with its corners rounded off, `radius` metres from each. */
const softened = (corners: Point2[], radius: number): Point2[] =>
  corners.flatMap((here, i) => {
    const near = (to: Point2): Point2 => {
      const far = Math.hypot(to[0] - here[0], to[1] - here[1]);
      const share = Math.min(radius / far, 0.5);
      return [mix(here[0], to[0], share), mix(here[1], to[1], share)];
    };
    const from = near(corners.at(i - 1) as Point2);
    const to = near(corners[(i + 1) % corners.length] as Point2);
    return [0, 0.25, 0.5, 0.75, 1].map((share): Point2 => {
      const [a, b] = [0, 1].map((axis) =>
        mix(
          mix(from[axis] as number, here[axis] as number, share),
          mix(here[axis] as number, to[axis] as number, share),
          share,
        ),
      ) as Point2;
      return [a, b];
    });
  });

/** A flat plate seen from above, `thick` thick and centred on height `z`. */
const slab = (outline: Point2[], z: number, thick: number) =>
  plate(outline, -z, thick).rotateX(-Math.PI / 2);

/** Something made on a lathe or drawn flat, moved to `at` and turned to `out`. */
const aimed = (
  shape: BufferGeometry,
  at: Vector3,
  out: Vector3,
  from = new Vector3(0, 1, 0),
) =>
  shape
    .applyQuaternion(new Quaternion().setFromUnitVectors(from, out))
    .translate(at.x, at.y, at.z);

/** The flat head of a fastener on a surface. */
const stud = (on: Surface, [along, up]: Point2, radius = 0.0055) =>
  aimed(
    new CircleGeometry(radius, 7),
    lifted(on, 0.0016)(along, up),
    outOf(on, along, up),
    new Vector3(0, 0, 1),
  );

/** Places round a circle on a surface, however its grid is stretched there. */
function circleOn(on: Surface, [along, up]: Point2, radius: number): Point2[] {
  const near = 1e-3;
  const back = on(along + near, up).sub(on(along - near, up));
  const rise = on(along, up + near).sub(on(along, up - near));
  back.divideScalar(2 * near);
  rise.divideScalar(2 * near);
  // Two directions at right angles, and how much of each way along the grid they are.
  const first = back.clone().normalize();
  const second = rise.clone().addScaledVector(first, -rise.dot(first));
  const lean = rise.dot(first) / back.length();
  return arc(0, 0, radius, 0, 2 * Math.PI).map(([x, y]) => {
    const share = y / second.length();
    return [along + x / back.length() - lean * share, up + share];
  });
}

/** A smooth line through these places. */
const through = (points: Point3[], count: number) =>
  new CatmullRomCurve3(points.map(v), false, "centripetal").getPoints(count);

const ease = (from: number, to: number, x: number) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ the net

/**
 * Where the creases are, from the middle of the nose to the middle of the tail:
 * the bottom edge, the top of the sill, the waist, the shoulder and the edge of
 * the bonnet, which carries on as the line under the windows.
 *
 * The waist is the widest. Above it the doors lean in and reflect the sky, and
 * below it they turn under and go dark, as on any real car.
 */
const [BOTTOM, SILL, WAIST, SHOULDER, EDGE] = [0, 1, 2, 3, 4];
/** One place along the net: x, y and z for each crease, from the bottom up. */
const station = (x: number[], y: number[], z: number[]): Point3[] =>
  z.map((up, j) => [x[j] ?? (x[0] as number), y[j] ?? 0, up]);
const half = [
  station(
    [2.215, 2.232, 2.252, 2.212, 2.13],
    [],
    [0.1, 0.165, 0.468, 0.638, 0.696],
  ),
  station(
    [2.207, 2.223, 2.242, 2.2, 2.117],
    [0.34, 0.34, 0.34, 0.34, 0.33],
    [0.1, 0.165, 0.469, 0.641, 0.7],
  ),
  station(
    [2.15, 2.165, 2.182, 2.137, 2.05],
    [0.62, 0.63, 0.635, 0.622, 0.58],
    [0.1, 0.165, 0.473, 0.652, 0.718],
  ),
  station(
    [2.025, 2.04, 2.048, 2.005, 1.935],
    [0.765, 0.785, 0.797, 0.772, 0.705],
    [0.1, 0.17, 0.478, 0.676, 0.748],
  ),
  station(
    [1.84],
    [0.8, 0.835, 0.858, 0.834, 0.738],
    [0.1, 0.175, 0.482, 0.708, 0.78],
  ),
  station(
    [1.36],
    [0.81, 0.85, 0.88, 0.858, 0.758],
    [0.1, 0.185, 0.49, 0.782, 0.838],
  ),
  station(
    [0.5],
    [0.81, 0.852, 0.887, 0.866, 0.762],
    [0.1, 0.19, 0.5, 0.805, 0.87],
  ),
  station(
    [-0.3],
    [0.81, 0.852, 0.889, 0.869, 0.766],
    [0.1, 0.19, 0.508, 0.815, 0.882],
  ),
  station(
    [-0.95],
    [0.81, 0.852, 0.889, 0.869, 0.761],
    [0.1, 0.19, 0.512, 0.826, 0.891],
  ),
  station(
    [-1.45],
    [0.81, 0.85, 0.885, 0.863, 0.748],
    [0.105, 0.195, 0.52, 0.836, 0.897],
  ),
  station(
    [-1.84],
    [0.79, 0.828, 0.862, 0.838, 0.73],
    [0.14, 0.23, 0.53, 0.843, 0.902],
  ),
  station(
    [-2.03, -2.05, -2.08, -2.075, -2.085],
    [0.74, 0.77, 0.797, 0.77, 0.695],
    [0.165, 0.285, 0.545, 0.848, 0.907],
  ),
  station(
    [-2.12, -2.145, -2.19, -2.2, -2.222],
    [0.6, 0.622, 0.635, 0.618, 0.572],
    [0.17, 0.335, 0.555, 0.852, 0.912],
  ),
  station(
    [-2.15, -2.18, -2.235, -2.248, -2.275],
    [0.33, 0.34, 0.34, 0.34, 0.325],
    [0.325, 0.37, 0.56, 0.855, 0.916],
  ),
  station(
    [-2.16, -2.19, -2.248, -2.26, -2.288],
    [],
    [0.33, 0.375, 0.56, 0.856, 0.917],
  ),
];
/** One step past each end on the other side, so that the middle has no ridge. */
const across = (points: Point3[] | undefined) =>
  (points ?? []).map(([x, y, z]): Point3 => [x, -y, z]);
const stations = [across(half[1]), ...half, across(half.at(-2))];

/** How far along the shoulder each station is, with 0 in the middle of the nose. */
const knots = stations.map(() => 0);
for (let i = 1; i < stations.length; i++) {
  const [a, b] = [stations[i - 1]?.[SHOULDER], stations[i]?.[SHOULDER]];
  knots[i] =
    (knots[i - 1] as number) + v(a as Point3).distanceTo(v(b as Point3));
}
const start = knots[1] as number;
for (const i of knots.keys()) knots[i] = (knots[i] as number) - start;
const TAIL = knots.at(-2) as number;

const lines = [0, 1, 2, 3, 4].map((j) =>
  [0, 1, 2].map((axis) =>
    stations.map((points) => points[j]?.[axis] as number),
  ),
);
/** A place on one of the creases. */
const crease = (j: number, along: number) =>
  new Vector3(
    ...((lines[j] as number[][]).map((values) =>
      smooth(knots, values, along),
    ) as Point3),
  );

/** How far the middle of each panel stands out, m. */
const CROWN = [0, 0.007, 0.007, 0.004];
/** The flank with sharp creases. `t` counts them, with the panels in between. */
function sharp(along: number, t: number): Vector3 {
  const j = Math.min(Math.max(Math.floor(t), BOTTOM), SHOULDER);
  const up = t - j;
  const back = crease(j, along + 1e-3).sub(crease(j, along - 1e-3));
  const out = back.cross(new Vector3(0, 0, 1)).normalize();
  return crease(j, along)
    .lerp(crease(j + 1, along), up)
    .addScaledVector(out, (CROWN[j] as number) * 4 * up * (1 - up));
}
/** A curve from `a` to `c` that is pulled towards `b`. */
const bend = (a: Vector3, b: Vector3, c: Vector3, share: number) =>
  a.clone().lerp(b, share).lerp(b.clone().lerp(c, share), share);

/** How much of the panel below and above each crease goes into rounding it. */
const ROUNDING: Record<number, Point2> = {
  [SILL]: [0.1, 0.02],
  [WAIST]: [0.16, 0.14],
  [SHOULDER]: [0.05, 0.16],
};
/** The panel between a crease and the next one up. */
const flank =
  (j: number): Surface =>
  (along, up) => {
    const t = j + up;
    const near = Math.round(t);
    const [below, above] = ROUNDING[near] ?? [0, 0];
    const off = t - near;
    if (off <= -below || off >= above) return sharp(along, t);
    return bend(
      sharp(along, near - below),
      crease(near, along),
      sharp(along, near + above),
      0.5 + (0.5 * off) / (off < 0 ? below : above),
    );
  };

/** How far along the net the flank is at `x`. */
function alongAt(x: number): number {
  let [low, high] = [0, TAIL];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (crease(SHOULDER, middle).x > x) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}
/** How far up a panel is at height `z`. */
function upAt(j: number, along: number, z: number): number {
  const [low, high] = [crease(j, along).z, crease(j + 1, along).z];
  return (z - low) / (high - low);
}
/** The outside of the body at `x` and height `z`. */
function flankAt(x: number, z: number, lift = 0): Vector3 {
  const along = alongAt(x);
  let j = BOTTOM;
  while (j < SHOULDER && crease(j + 1, along).z < z) j++;
  return lifted(flank(j), lift)(along, upAt(j, along, z));
}

// -------------------------------------------------------------- bonnet and top

/** From the edge to the middle of the car the top flattens out. */
const flatter = (up: number) => 1 - (1 - up) ** 2;
/** Heights and places along the car, for `smooth`. */
const line = (...pairs: Point2[]) => {
  const sorted = pairs.toSorted((a, b) => a[0] - b[0]);
  const [xs, ys] = [sorted.map(([x]) => x), sorted.map(([, y]) => y)];
  return (x: number) => smooth(xs, ys, x);
};

const COWL = alongAt(0.5);
const BOOT = alongAt(-1.76);
/** Where the bulge on the bonnet starts to rise, and where it is flat on top. */
const BULGE: Point2 = [0.5, 0.63];
const bonnetTop = line(
  [2.13, 0.696],
  [2.05, 0.731],
  [1.9, 0.772],
  [1.36, 0.866],
  [0.5, 0.91],
);
const bonnet: Surface = (along, up) => {
  const edge = crease(EDGE, along);
  const share = flatter(up);
  // The back edge follows the foot of the windscreen, which is curved.
  const x = edge.x + 0.17 * ease(1.6, 0.5, edge.x) * share;
  const bulge =
    0.03 * ease(...BULGE, up) * ease(2.0, 1.72, x) * ease(0.67, 0.83, x);
  const z = mix(edge.z, bonnetTop(edge.x), share) + bulge;
  return new Vector3(x, edge.y * (1 - up), z);
};
const boot: Surface = (along, up) => {
  const edge = crease(EDGE, along);
  const share = flatter(up);
  const near = ease(-2.2, -1.76, edge.x);
  // It dips a little before the lip at its end.
  const dip = 0.007 * ease(-1.8, -2.0, edge.x) * ease(-2.27, -2.15, edge.x);
  return new Vector3(
    edge.x - 0.13 * near * share,
    edge.y * (1 - up),
    edge.z + (0.03 * near - dip) * share,
  );
};

/** How much the edge of the bonnet and the boot is rounded, 0 beside the cabin. */
const roundedAt = (along: number) =>
  ease(COWL, COWL - 0.2, along) + ease(BOOT, BOOT + 0.2, along);
const BROW: Point2 = [0.13, 0.025];
/** The rounded edge between the flank and the bonnet or the boot. */
const brow: Surface = (along, share) => {
  const size = roundedAt(along);
  const top = along < (COWL + BOOT) / 2 ? bonnet : boot;
  return bend(
    sharp(along, EDGE - BROW[0] * size),
    crease(EDGE, along),
    top(along, BROW[1] * size),
    share,
  );
};

/** A row across the car, given by its edge and its middle. */
const row = (edge: Point3, middle: Point2, up: number) => {
  const share = flatter(up);
  return new Vector3(
    mix(edge[0], middle[0], share),
    edge[1] * (1 - up),
    mix(edge[2], middle[1], share),
  );
};
const railX = line([0, -0.17], [1, -1.0]);
const railY = line([0, 0.594], [0.45, 0.604], [1, 0.556]);
const railZ = line([0, 1.208], [0.45, 1.232], [1, 1.203]);
const spineX = line([0, -0.06], [1, -1.07]);
const spineZ = line([0, 1.262], [0.4, 1.292], [1, 1.258]);
const roof: Surface = (along, up) =>
  row(
    [railX(along), railY(along), railZ(along)],
    [spineX(along), spineZ(along)],
    up,
  );
const windscreen: Surface = (along, up) =>
  bonnet(COWL, up)
    .lerp(roof(0, up), along)
    .add(new Vector3(0.42, 0, 0.9).multiplyScalar(0.12 * along * (1 - along)));
const rearGlass: Surface = (along, up) =>
  roof(1, up)
    .lerp(boot(BOOT, up), along)
    .add(
      new Vector3(-0.36, 0, 0.93).multiplyScalar(0.12 * along * (1 - along)),
    );
/** Between the line under the windows and the roof, with both screens at its ends. */
const cabinSide: Surface = (along, up) => {
  const [low, high] = [crease(EDGE, mix(COWL, BOOT, along)), roof(along, 0)];
  const [ahead, behind] = [windscreen(up, 0), rearGlass(1 - up, 0)];
  const corner = (a: number, u: number) =>
    (u ? roof(a, 0) : crease(EDGE, a ? BOOT : COWL)).multiplyScalar(
      (a ? along : 1 - along) * (u ? up : 1 - up),
    );
  return low
    .multiplyScalar(1 - up)
    .addScaledVector(high, up)
    .addScaledVector(ahead, 1 - along)
    .addScaledVector(behind, along)
    .sub(corner(0, 0))
    .sub(corner(1, 0))
    .sub(corner(0, 1))
    .sub(corner(1, 1))
    .add(
      new Vector3(0, 0.88, 0.47).multiplyScalar(
        0.32 * up * (1 - up) * along * (1 - along),
      ),
    );
};

// ------------------------------------------------------------------ the flank

/** The body stops this far from the axle, out of sight behind the arches. */
const CUT = 0.41;
const arches = [FRONT, REAR].map((x) => ({
  x,
  from: alongAt(x + CUT),
  to: alongAt(x - CUT),
}));
const [ahead, behind] = arches as [
  (typeof arches)[number],
  (typeof arches)[number],
];

/** The mouth is one wide opening low down, with a painted bar across it. */
const MOUTH_END = 0.7;
const MOUTH: Opening[] = [
  {
    alongs: [0, MOUTH_END],
    ups: [0.1, 0.42],
    shape: [
      [0, 0.1],
      [0.63, 0.1],
      [0.665, 0.42],
      [0, 0.42],
    ],
    round: [0.025, 0.07],
    open: "start",
  },
  {
    alongs: [0, MOUTH_END],
    ups: [0.56, 0.84],
    shape: [
      [0, 0.56],
      [0.675, 0.56],
      [0.7, 0.84],
      [0, 0.84],
    ],
    round: [0.025, 0.07],
    open: "start",
  },
];
/** The lamps are low beside the mouth and rise towards the corner. */
const LAMP_SHAPE: [Point2, Point2, Point2, Point2] = [
  [0.49, 0.25],
  [0.93, 0.15],
  [0.955, 0.9],
  [0.47, 0.64],
];
const LAMP: Opening = {
  alongs: [0.47, 0.955],
  ups: [0.15, 0.9],
  shape: LAMP_SHAPE,
  round: [0.025, 0.12],
};
/** The pipes come out of the sill, ahead of the rear wheel. */
const PIPES: Opening = {
  alongs: [alongAt(-0.56), alongAt(-0.8)],
  ups: [0.04, 0.4],
  round: [0.03, 0.09],
};
/** Where the flank starts to turn round the corner of the tail. */
const CORNER = alongAt(-1.99);
/** Air that has been round the back wheels leaves at the corners of the tail. */
const OUTLET: Opening = {
  alongs: [CORNER, TAIL - 0.6],
  ups: [0.2, 0.8],
  round: [0.02, 0.07],
};
/** The rear lamps are at the ends of one dark strip across the tail. */
const STRIP: Opening = {
  alongs: [CORNER, TAIL],
  ups: [0.5, 0.79],
  shape: [
    [CORNER + 0.045, 0.5],
    [TAIL, 0.5],
    [TAIL, 0.79],
    [CORNER, 0.79],
  ],
  round: [0.02, 0.06],
  open: "end",
};
const PLATE: Opening = {
  alongs: [TAIL - 0.27, TAIL],
  ups: [0.06, 0.42],
  round: [0.015, 0.05],
  open: "end",
};
const openings: Record<number, Opening[]> = {
  [SILL]: [...MOUTH, PIPES, OUTLET],
  [WAIST]: [LAMP, STRIP, PLATE],
};

const VENT: Opening = {
  alongs: [alongAt(1.74), alongAt(1.42)],
  ups: [0.68, 1],
  round: [0.025, 0.035],
  open: "top",
};
const WINDOW: Opening = {
  alongs: [0.05, 0.8],
  ups: [0.06, 0.9],
  round: [0.02, 0.14],
};
const noseSteps = steps(
  28,
  0,
  LAMP.alongs[0],
  MOUTH_END,
  LAMP.alongs[1],
  ahead.from,
);
const [windowFrom, windowTo] = WINDOW.alongs.map((a) =>
  mix(COWL, BOOT, a),
) as Point2;
const doorSteps = steps(
  20,
  ahead.to,
  COWL,
  windowFrom,
  ...PIPES.alongs,
  behind.from,
);
const tailSteps = steps(26, behind.to, CORNER, TAIL - 0.6, TAIL - 0.27, TAIL);
const overSteps = [
  steps(14, ahead.from, ...VENT.alongs, ahead.to),
  steps(14, behind.from, windowTo, BOOT, behind.to),
];
/**
 * Every place along the flank that has corners. The bonnet, the windows and the boot
 * have theirs at the same places, or daylight would show between them.
 */
const allSteps = [
  ...new Set([noseSteps, ...overSteps, doorSteps, tailSteps].flat()),
].toSorted((a, b) => a - b);
/** The same for whatever crosses the car: both screens, the roof and the boot. */
const ACROSS = [0, 0.045, 0.1, 0.2, 0.31, 0.42, 0.53, 0.64, 0.76, 0.88, 1];
/** Where the ramp under the car starts in the tail. */
const RAMP_EDGE = TAIL - 0.59;
/** How finely each panel is cut upwards: at its rounded edges and its openings. */
const FEW: Record<number, number[]> = {
  [BOTTOM]: [0, 0.9, 1],
  [SILL]: [0, 0.01, 0.02, 0.28, 0.56, 0.84, 0.89, 0.94, 1],
  [WAIST]: [0, 0.05, 0.09, 0.14, 0.34, 0.54, 0.74, 0.95, 0.967, 0.984, 1],
  [SHOULDER]: [0, 0.05, 0.1, 0.16, 0.4, 0.62, 0.84, 1],
};
const zones: [alongs: number[], ups: Record<number, number[]>][] = [
  [
    noseSteps,
    {
      ...FEW,
      [SILL]: [0, 0.02, 0.1, 0.26, 0.42, 0.56, 0.7, 0.84, 0.89, 0.94, 1],
      [WAIST]: [0, 0.05, 0.1, 0.15, 0.4, 0.65, 0.9, 0.95, 0.967, 0.984, 1],
    },
  ],
  [
    doorSteps,
    { ...FEW, [SILL]: [0, 0.02, 0.04, 0.22, 0.4, 0.62, 0.84, 0.89, 0.94, 1] },
  ],
  [
    tailSteps,
    {
      ...FEW,
      [SILL]: [0, 0.02, 0.2, 0.4, 0.6, 0.8, 0.87, 0.94, 1],
      [WAIST]: [
        0, 0.03, 0.06, 0.1, 0.14, 0.28, 0.42, 0.5, 0.65, 0.79, 0.95, 0.967,
        0.984, 1,
      ],
    },
  ],
];
for (const j of [BOTTOM, SILL, WAIST, SHOULDER]) {
  const colour = j === BOTTOM ? "trim" : "crimson";
  // Along the bonnet and the boot the top panel stops where its edge is rounded.
  const placed = (along: number, up: number): Point2 => [
    along,
    j === SHOULDER ? Math.min(up, 1 - BROW[0] * roundedAt(along)) : up,
  ];
  const holes = openings[j] ?? [];
  for (const [all, ups] of zones) {
    // Under the tail the ramp comes out, so the lowest panel stops at its side.
    const alongs = j === BOTTOM ? all.filter((a) => a < RAMP_EDGE) : all;
    body.both(
      colour,
      skin(
        flank(j),
        alongs.map((along) =>
          (ups[j] as number[]).map((up) => placed(along, up)),
        ),
        { isHole: (along, up) => holes.some((one) => isIn(one)(along, up)) },
      ),
    );
  }
  for (const one of holes) body.both(colour, fillOf(flank(j), one));
  // Over the wheels only what is above the arch is left.
  for (const [i, { x }] of arches.entries()) {
    const over = (overSteps[i] as number[]).map((along) => {
      const off = crease(j, along).x - x;
      const high = HUB + Math.sqrt(Math.max(CUT ** 2 - off ** 2, 0));
      const low = Math.min(Math.max(upAt(j, along, high), 0), 1);
      return (FEW[j] as number[]).map((up) => placed(along, mix(low, 1, up)));
    });
    body.both(colour, skin(flank(j), over));
  }
}
body.both(
  "crimson",
  skin(brow, grid(stretch(allSteps, [0, COWL]), [0, 0.25, 0.5, 0.75, 1])),
  skin(brow, grid(stretch(allSteps, [BOOT, TAIL]), [0, 0.25, 0.5, 0.75, 1])),
);

// ------------------------------------------------------------------ the arches

interface Reach {
  ahead: number;
  behind: number;
  up: number;
}
interface Arch {
  x: number;
  /** How far the flat face reaches from the axle, m. */
  reach: Reach;
  /** How far from the axle it meets the body. */
  foot: Reach;
  /** How far in the wheel needs room, m from the middle of the car. */
  inside: number;
  /** How high it ends ahead of the wheel and behind it, m. */
  ends: Point2;
}
/** Close round the tyre, which has room to steer because the lip is thin. */
const OPENING: Reach = { ahead: 0.367, behind: 0.367, up: 0.361 };
const FACE = 0.988;

/** Once round an arch, from the ground ahead of the wheel to the ground behind it. */
const LEG = 0.13;
const archSteps = [
  ...steps(2, 0, LEG),
  ...steps(60, LEG, 1 - LEG).slice(1),
  ...steps(2, 1 - LEG, 1).slice(1),
];
const grown = ({ ahead, behind, up }: Reach, by: number): Reach => ({
  ahead: ahead + by,
  behind: behind + by,
  up: up + by,
});
/** A place on a loop that is round, or squarer the higher `power` is. */
function loop(
  t: number,
  { ahead, behind, up }: Reach,
  power: number,
  ends: Point2,
): Point2 {
  if (t < LEG) return [ahead, mix(ends[0], HUB, t / LEG)];
  if (t > 1 - LEG) return [-behind, mix(ends[1], HUB, (1 - t) / LEG)];
  const angle = (Math.PI * (t - LEG)) / (1 - 2 * LEG);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const wide = cos > 0 ? ahead : behind;
  const size =
    (Math.abs(cos / wide) ** power + Math.abs(sin / up) ** power) **
    (-1 / power);
  return [cos * size, HUB + sin * size];
}

/** Roughly how far across the arch each line of its section is, 0 to 1. */
const SECTION = [0, 0.1, 0.15, 0.2, 0.42, 0.48, 0.55, 0.76, 1];
function addArch({ x, reach, foot, inside, ends }: Arch) {
  const on = (t: number, shape: Reach, power: number, y: number) => {
    const [off, z] = loop(t, shape, power, ends);
    return new Vector3(x + off, y, z);
  };
  /** From the lip folded in behind the tyre's edge, over the face, to the body. */
  const section = (t: number): Vector3[] => {
    const [off, z] = loop(t, foot, 6, ends);
    // Where the nose drops away the arch goes down with it.
    const top = crease(SHOULDER, alongAt(x + off)).z - 0.02;
    const end = flankAt(x + off, Math.min(z, top), 0.001);
    const edge = on(t, grown(reach, 0.005), 6, FACE - 0.026);
    // It runs out into the body in a hollow curve.
    const hollow = edge
      .clone()
      .lerp(end, 0.42)
      .setY(mix(edge.y, end.y, 0.8));
    return [
      on(t, grown(OPENING, 0.014), 2, FACE - 0.03),
      on(t, OPENING, 2, FACE - 0.022),
      on(t, grown(OPENING, 0.001), 2, FACE - 0.007),
      on(t, grown(OPENING, 0.008), 2, FACE),
      on(t, grown(reach, -0.012), 6, FACE - 0.002),
      on(t, reach, 6, FACE - 0.009),
      edge,
      bend(edge, hollow, end, 0.5),
      end,
    ];
  };
  const arch: Surface = (t, up) => {
    const points = section(t);
    return new Vector3(
      ...((["x", "y", "z"] as const).map((axis) =>
        smooth(
          SECTION,
          points.map((at) => at[axis]),
          up,
        ),
      ) as Point3),
    );
  };
  body.both("trim", skin(arch, grid(archSteps, SECTION.slice(0, 2))));
  body.both(
    "crimson",
    skin(
      arch,
      grid(
        archSteps,
        [
          0.1, 0.13, 0.16, 0.2, 0.3, 0.42, 0.45, 0.48, 0.51, 0.55, 0.62, 0.7,
          0.78, 0.88, 1,
        ],
      ),
    ),
  );
  // It is a part of its own, held on with a row of fasteners.
  body.both(
    "trim",
    band(
      arch,
      archSteps.map((t) => [t, 0.995]),
      [-0.002, 0.002],
      0.0008,
    ),
    // Closed underneath.
    ...[0, 1].map((t) => facet([0, 0, -1], ...section(t).map(point))),
  );
  body.both(
    "metal",
    ...steps(11, 0.1, 0.9).map((t) => stud(arch, [t, 0.88], 0.006)),
  );
  // The dark tub that the wheel sits in.
  const tub: Surface = (t, share) =>
    on(t, { ahead: CUT, behind: CUT, up: CUT }, 2, mix(inside, 0.962, share));
  const tubSteps = archSteps.filter((_, i) => i % 2 === 0);
  body.both(
    "trim",
    skin(tub, grid(tubSteps, [0, 1])),
    facet([0, 1, 0], ...tubSteps.map((t) => point(tub(t, 0)))),
  );
}
addArch({
  x: FRONT,
  reach: { ahead: 0.43, behind: 0.44, up: 0.4 },
  foot: { ahead: 0.555, behind: 0.51, up: 0.462 },
  inside: 0.48,
  ends: [0.085, 0.085],
});
addArch({
  x: REAR,
  reach: { ahead: 0.44, behind: 0.44, up: 0.408 },
  foot: { ahead: 0.51, behind: 0.57, up: 0.482 },
  inside: 0.62,
  ends: [0.085, 0.14],
});

// ------------------------------------------------------------------- the nose

/** A pocket behind an opening: dark walls, and what is at the back of it. */
function pocket(
  on: Surface,
  opening: Opening,
  alongs: number[],
  deep: number,
  back: Colour = "trim",
) {
  const { open, ups } = opening;
  const { face, walls } = moved(
    on,
    stretch(alongs, opening.alongs),
    ups,
    0,
    -deep,
  );
  // The wall in the middle of the car would stand across the opening.
  const middle = { start: 2, end: 3, top: 1, none: -1 }[open ?? "none"];
  body.both("trim", ...walls.filter((_, i) => i !== middle));
  body.both(back, face);
  // A thin rubber edge all the way round.
  body.both("trim", band(on, roundOf(opening), [-0.004, 0.0015], 0.0012));
}

/** A radiator at the back of a pocket, and a wire mesh that keeps the stones out. */
function radiator(on: Surface, opening: Opening, deep: number) {
  const [[a0, a1], [low, high]] = [opening.alongs, opening.ups];
  for (let share = 0.06; share < 1; share += 0.11) {
    const rows = steps(10, a0, a1 - 0.03).map(
      (a): Point2 => [a, mix(low, high, share)],
    );
    body.both("trim", band(on, rows, [-0.003, 0.003], 0.004 - deep));
  }
  const lean = 0.055;
  for (let along = a0 - lean; along < a1; along += 0.017) {
    for (const way of [1, -1]) {
      const at = (share: number) =>
        along + lean * (way > 0 ? share : 1 - share);
      // Only the part of the wire that is inside.
      const shares = [0, 0.5, 1].map((share) => {
        const free = (Math.min(Math.max(at(share), a0), a1) - along) / lean;
        return way > 0 ? free : 1 - free;
      }) as Point3;
      if (Math.abs(shares[2] - shares[0]) < 0.05) continue;
      const wire = shares.map(
        (share): Point2 => [at(share), mix(low, high, share)],
      );
      body.both("trim", band(on, wire, [-0.001, 0.001], -0.014));
    }
  }
}
for (const mouth of MOUTH) {
  pocket(flank(SILL), mouth, noseSteps, 0.075, "gunmetal");
  radiator(flank(SILL), mouth, 0.075);
}

/** Lamps point ahead, and a little outwards. */
const AHEAD = new Vector3(0.985, 0.17, -0.02).normalize();
{
  const on = flank(WAIST);
  pocket(on, LAMP, noseSteps, 0.085);
  // Two round units of different sizes, each a glass eye deep in a dark tube.
  for (const [along, up, radius, back] of [
    [0.585, 0.47, 0.027, 0.034],
    [0.735, 0.53, 0.039, 0.056],
  ] as [number, number, number, number][]) {
    const at = on(along, up).addScaledVector(AHEAD, -back);
    const unit = (colour: Colour, ...profile: Point2[]) =>
      body.both(colour, aimed(turned(profile, 28), at, AHEAD));
    unit(
      "trim",
      [radius + 0.013, -0.05],
      [radius + 0.012, 0.004],
      [radius + 0.009, 0.007],
      [radius + 0.005, 0.004],
      [radius + 0.002, -0.012],
    );
    unit(
      "metal",
      [radius + 0.002, -0.01],
      [radius - 0.001, -0.008],
      [radius - 0.005, -0.016],
      [radius * 0.76, -0.034],
    );
    unit(
      "visor",
      [radius * 0.8, -0.034],
      [radius * 0.76, -0.02],
      [radius * 0.6, -0.009],
      [radius * 0.32, -0.002],
      [0, 0],
    );
  }
  // The running light is a slim bar that follows the bottom edge.
  const inLamp: Surface = (along, up) => {
    const [a, b, c, d] = LAMP_SHAPE;
    return on(
      mix(mix(a[0], b[0], along), mix(d[0], c[0], along), up),
      mix(mix(a[1], b[1], along), mix(d[1], c[1], along), up),
    );
  };
  const bar = moved(inLamp, steps(12, 0.07, 0.93), [0.07, 0.15], -0.03, -0.012);
  body.both("light", bar.face);
  body.both("gunmetal", ...bar.walls);
  // A clear cover closes it, level with the body.
  body.both(
    "lens",
    skin(on, grid(stretch(noseSteps, LAMP.alongs), [...LAMP.ups]), {
      lift: -0.0015,
    }),
  );
}

// The splitter follows the nose, a hand's width ahead of it.
const LOW = 0.069;
const splitterEdge = through(
  [
    [2.312, 0, 0],
    [2.304, 0.35, 0],
    [2.25, 0.66, 0],
    [2.13, 0.87, 0],
    [1.95, 0.962, 0],
    [1.79, 0.98, 0],
  ],
  16,
).map(({ x, y }): Point2 => [x, Math.max(y, 0)]);
body.both("trim", slab([[1.79, 0], ...splitterEdge], LOW, 0.013));
body.both(
  "carbon",
  // A fence on each end keeps the air on top of it.
  plate(
    [
      [2.05, LOW],
      [2.0, 0.13],
      [1.95, 0.15],
      [1.8, 0.155],
      [1.8, LOW],
    ],
    0.965,
    0.005,
  ),
);
for (const y of [0.26, 0.56]) {
  body.both(
    "metal",
    rod([2.27 - y * 0.03, y, LOW], [2.225 - y * 0.09, y, 0.15], 0.004, 6),
  );
}

/** A blade that stands out of the corner of the nose and turns the air up. */
const divePlane =
  (low: number, high: number, wide: number): Surface =>
  (along, up) => {
    const x = mix(2.07, 1.89, along);
    const z = mix(low, high, Math.max(along, 0) ** 1.7);
    const foot = flankAt(x, z, -0.005);
    const out = flankAt(x, z, 0.1).sub(foot).setZ(0).normalize();
    // It starts narrow, and its edge is turned up.
    const reach = wide * ease(-0.12, 0.6, along) * up;
    return foot
      .addScaledVector(out, reach)
      .add(new Vector3(0, 0, 1.6 * reach ** 2));
  };
for (const blade of [
  divePlane(0.21, 0.275, 0.11),
  divePlane(0.32, 0.385, 0.085),
]) {
  body.both("carbon", ...leaf(blade, steps(5, 0, 1), [0, 0.6, 1], 0.004));
}

/** A loop of webbing to tow the car by. */
function strap(at: Point3, way: number) {
  const on: Surface = (along, up) => {
    const angle = mix(-1.9, 1.9, along);
    return v(at).add(
      new Vector3(
        way * 0.035 * (Math.cos(angle) + 0.3),
        way * 0.032 * (0.5 - up),
        0.024 * Math.sin(angle),
      ),
    );
  };
  body.add("marking", ...leaf(on, steps(8, 0, 1), [0, 1], 0.003).slice(0, 4));
}
strap([2.235, -0.42, 0.13], 1);
strap([-2.165, -0.5, 0.335], -1);

// ------------------------------------------------------------------ the bonnet

const bonnetSteps = stretch(allSteps, [0, COWL]);
{
  const ups = [
    0.035, 0.12, 0.24, 0.37, 0.5, 0.52, 0.54, 0.565, 0.59, 0.61, 0.63, 0.68,
    0.84, 1,
  ];
  body.both(
    "crimson",
    skin(
      bonnet,
      bonnetSteps.map((along) =>
        ups.map((up, i) => [along, i ? up : BROW[1] * roundedAt(along)]),
      ),
      { isHole: isIn(VENT) },
    ),
    fillOf(bonnet, VENT),
  );
  pocket(bonnet, VENT, bonnetSteps, 0.06);
  body.both("trim", band(bonnet, roundOf(VENT), [0.001, 0.012], 0.0018));
  radiator(bonnet, VENT, 0.06);
}
body.both(
  "crimson",
  skin(
    boot,
    stretch(allSteps, [BOOT, TAIL]).map((along) =>
      ACROSS.map((up) => [along, up || BROW[1] * roundedAt(along)]),
    ),
  ),
);
// Pins hold the bonnet down: a plate, a post and a clip through it.
for (const [x, up] of [
  [1.97, 0.3],
  [0.78, 0.13],
] as Point2[]) {
  const along = alongAt(x);
  const out = outOf(bonnet, along, up);
  const at = bonnet(along, up);
  const far = (height: number, y = 0) =>
    point(
      at
        .clone()
        .addScaledVector(out, height)
        .add(new Vector3(y * 0.4, y, 0)),
    );
  body.both(
    "metal",
    rod(far(-0.004), far(0.0035), 0.019, 14),
    rod(far(0), far(0.016), 0.005, 7),
    rod(far(0.011, -0.022), far(0.011, 0.02), 0.0017, 5),
  );
}

// ------------------------------------------------------------------- the cabin

/** A pane, its painted frame, its seal, and the lining the driver sees. */
function pane(
  on: Surface,
  opening: Opening,
  [alongs, ups]: [number[], number[]],
  /** How wide the black edge printed on the glass is, m. */
  edge: number,
) {
  const isHole = isIn(opening);
  const all = grid(alongs, ups);
  body.both("crimson", skin(on, all, { isHole }), fillOf(on, opening));
  body.both("trim", skin(on, all, { lift: -0.02, isHole, isInside: true }));
  body.both(
    "glass",
    skin(on, all, { lift: -0.004, isHole: (a, u) => !isHole(a, u) }),
  );
  const path = roundOf(opening);
  body.both(
    "trim",
    band(on, path, [-edge, 0], -0.0025),
    band(on, path, [-0.004, 0.005], 0.0016),
  );
}
const SCREEN: Opening = {
  alongs: [0.045, 0.945],
  ups: [0.045, 1],
  round: [0.05, 0.05],
  open: "top",
};
const BACK: Opening = {
  alongs: [0.08, 0.86],
  ups: [0.1, 1],
  round: [0.07, 0.07],
  open: "top",
};
pane(windscreen, SCREEN, [steps(12, 0, ...SCREEN.alongs, 1), ACROSS], 0.03);
pane(
  cabinSide,
  WINDOW,
  [
    stretch(allSteps, [COWL, BOOT]).map((a) => (a - COWL) / (BOOT - COWL)),
    steps(8, 0, ...WINDOW.ups, 1),
  ],
  0.016,
);
pane(rearGlass, BACK, [steps(10, 0, ...BACK.alongs, 1), ACROSS], 0.022);
{
  // The post behind the door, and the hatch in the window that slides open.
  const post = [0.06, 0.35, 0.65, 0.9].map((up): Point2 => [0.56, up]);
  body.both("trim", band(cabinSide, post, [-0.02, 0.02], -0.002));
  const hatch: Opening = {
    alongs: [0.2, 0.47],
    ups: [0.13, 0.66],
    round: [0.015, 0.1],
  };
  body.both("trim", band(cabinSide, roundOf(hatch), [-0.003, 0.003], -0.003));
  const places = grid(steps(16, 0, 1), ACROSS);
  body.both("crimson", skin(roof, places));
  body.both(
    "suit",
    skin(roof, grid(steps(4, 0, 1), steps(3, 0, 1)), {
      lift: -0.02,
      isInside: true,
    }),
  );
  // A thin rail rounds off the corner of the cabin, from the bonnet to the boot, and
  // inside there is a strip of trim behind it.
  const shares = [0, 0.2, 0.4, 0.6, 0.8, 1];
  const corner = [
    ...shares.map((share) => windscreen(share, 0)),
    ...steps(8, 0.06, 0.94).map((share) => roof(share, 0)),
    ...shares.map((share) => rearGlass(share, 0)),
  ];
  body.both("crimson", tube(corner.map(point), 0.0045, 40, 6));
  const inside = corner
    .slice(1, -1)
    .map(({ x, y, z }): Point3 => [x, y - 0.018, z - 0.016]);
  body.both("trim", tube(inside, 0.013, 32, 6));
}

// The strip across the top of the windscreen with the name on it.
{
  const [low, high] = [0.815, 0.925];
  body.both(
    "trim",
    skin(windscreen, grid([low, high], steps(6, 0.05, 1)), { lift: 0.0005 }),
  );
  const scale = 0.25 / 679;
  logo(body, {
    out: new Vector3(1, 0, 0.5),
    at(x, y) {
      const off = (x - 340) * scale;
      const along = (low + high) / 2 - ((y + 60) * scale) / 0.68;
      const wide = windscreen(along, 0).y;
      return lifted(windscreen, 0.002)(along, 1 - Math.abs(off) / wide).setY(
        off,
      );
    },
  });
}

// A dark tray and one long wiper at the foot of the windscreen.
body.both(
  "trim",
  skin(windscreen, grid([0.003, 0.05], steps(6, 0.05, 1)), { lift: 0.001 }),
);
{
  const over = lifted(windscreen, 0.012);
  const at = ([along, up]: Point2) => point(over(along, up));
  const [pivot, elbow, tip]: Point2[] = [
    [0.025, 0.93],
    [0.036, 0.86],
    [0.06, 0.55],
  ];
  body.add(
    "trim",
    rod(at(pivot as Point2), at(elbow as Point2), 0.007, 7),
    rod(at(elbow as Point2), at(tip as Point2), 0.0035, 6),
    // The rubber lies on the glass.
    ...leaf(
      (along, up) =>
        lifted(windscreen, mix(0.003, 0.012, up))(
          0.062 + 0.004 * Math.sin(along * Math.PI),
          mix(0.93, 0.2, along),
        ),
      steps(5, 0, 1),
      [0, 1],
      0.004,
    ).slice(0, 4),
  );
}
// A hatch in the roof lets fresh air in, and there is an aerial behind it.
{
  const scoop: Surface = (along, up) =>
    roof(mix(0.1, 0.34, along), mix(0.8, 1, up)).add(
      new Vector3(0, 0, 0.03 * (1 - along) * ease(-0.1, 0.35, up) + 0.001),
    );
  body.both("carbon", skin(scoop, grid([0, 0.5, 1], [0, 0.15, 0.35, 1])));
  const lip = [0, 0.15, 0.35, 1].map((up) => {
    const at = scoop(0, up);
    return [at, at.clone().setZ(at.z - 0.032)] as const;
  });
  body.both("trim", ribbon(lip, new Vector3(1, 0, 0)));
  const at = roof(0.8, 1);
  body.add(
    "trim",
    rod([at.x, 0, at.z], [at.x - 0.05, 0, at.z + 0.13], 0.002, 5),
  );
}

// ------------------------------------------------------------------ the mirrors

const PANE = new Vector3(0.165, 0.975, 0.975);
const EYES: Point3 = [-0.54, 0.36, 1.09];
{
  // The glass faces halfway between the driver's eyes and the road behind.
  const out = v(EYES)
    .sub(PANE)
    .normalize()
    .add(new Vector3(-1, 0, 0))
    .normalize();
  const side = new Vector3(0, 0, 1).cross(out).normalize().negate();
  const up = side.clone().cross(out).normalize();
  if (up.z < 0) up.negate();
  /** A place on a loop like a rounded box, `far` metres behind the glass's edge. */
  const ring = (turn: number, size: number, far: number) => {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const long = (Math.abs(cos) ** 4 + Math.abs(sin) ** 4) ** (-1 / 4);
    return (
      PANE.clone()
        // Its nose lies further in and lower than its open end.
        .addScaledVector(
          side,
          size * long * cos * 0.088 - 0.12 * Math.max(far, 0),
        )
        .addScaledVector(
          up,
          size * long * sin * 0.054 - 0.08 * Math.max(far, 0),
        )
        .addScaledVector(out, -far)
    );
  };
  const turns = steps(72, 0, 2 * Math.PI);
  const housing: Surface = (turn, back) => {
    const angle = Math.max(back, 0) * (Math.PI / 2);
    return ring(turn, Math.cos(angle) ** 0.75, 0.1 * Math.sin(angle));
  };
  /** Round the edge: its size, and how far behind the edge it is. */
  const [sizes, depths] = [
    [1, 0.992, 0.98, 0.968, 0.955],
    [0, -0.0025, -0.003, 0.002, 0.02],
  ];
  const lip: Surface = (turn, share) => {
    const at = [0, 0.25, 0.5, 0.75, 1];
    return ring(turn, smooth(at, sizes, share), smooth(at, depths, share));
  };
  body.both(
    "crimson",
    hull(
      housing,
      grid(turns, [0, 0.1, 0.25, 0.4, 0.55, 0.7, 0.83, 0.93, 0.998]),
      ring(0, 0, 0.03),
    ),
  );
  body.both(
    "trim",
    hull(lip, grid(turns, [1, 0.75, 0.5, 0.25, 0]), ring(0, 0, 0), true),
  );
  // The glass itself is 7 mm inside the edge.
  const glass = turns
    .slice(0, -1)
    .map((turn) => ({ at: ring(turn, 0.972, 0.007), out }));
  const centre = { at: ring(0, 0, 0.007), out };
  body.both(
    "mirror",
    net(
      [...glass, glass[0] as (typeof glass)[number]].map((at) => [centre, at]),
    ),
  );
  // One arm shaped like a wing carries it, with a foot that spreads on the door.
  const foot = flank(SHOULDER)(alongAt(0.27), 0.6);
  const top = PANE.clone()
    .addScaledVector(out, -0.045)
    .addScaledVector(side, -0.05)
    .addScaledVector(up, -0.045);
  const forward = new Vector3(1, 0, 0);
  const thick = top.clone().sub(foot).cross(forward).normalize();
  const arm: Surface = (turn, share) => {
    const spread = 1 - ease(-0.12, 0.3, share);
    return foot
      .clone()
      .lerp(top, share)
      .addScaledVector(thick, -0.014 * Math.sin(share * Math.PI))
      .addScaledVector(forward, (0.02 + 0.03 * spread) * Math.cos(turn))
      .addScaledVector(thick, (0.0065 + 0.016 * spread) * Math.sin(turn));
  };
  body.both(
    "trim",
    hull(
      arm,
      grid(steps(18, 0, 2 * Math.PI), [0, 0.08, 0.16, 0.24, 0.34, 0.5, 0.7, 1]),
      arm(0, 0.1).add(arm(Math.PI, 0.1)).multiplyScalar(0.5),
    ),
  );
}

// ------------------------------------------------------------ sills and exhaust

/** The skirt between the arches: a shelf that turns down to the ground. */
const skirt: Surface = (along, up) => {
  const share = [0, 0.18, 0.5, 0.62, 0.78, 1];
  return new Vector3(
    mix(-0.94, 0.94, 1 - along),
    smooth(share, [0.8, 0.952, 0.966, 0.958, 0.93, 0.835], up),
    smooth(share, [0.074, 0.072, 0.09, 0.128, 0.148, 0.192], up),
  );
};
body.both(
  "carbon",
  skin(skirt, grid([0, 1], [0, 0.18, 0.3, 0.5, 0.62, 0.78, 1])),
);
// Where the jacks go: a hole in the skirt with a painted ring round it.
for (const x of [0.66, -0.4]) {
  const along = mix(0, 1, (0.94 - x) / 1.88);
  body.both("marking", stud(skirt, [along, 0.5], 0.015));
  body.both(
    "trim",
    aimed(
      new CircleGeometry(0.009, 8),
      lifted(skirt, 0.0022)(along, 0.5),
      outOf(skirt, along, 0.5),
      new Vector3(0, 0, 1),
    ),
  );
}

// Two pipes on each side come out ahead of the rear wheel.
const GAS = new Vector3(-0.3, 1, 0.06).normalize();
const PIPE_ENDS = [-0.632, -0.728].map((x) => new Vector3(x, 0.918, 0.25));
pocket(flank(SILL), PIPES, doorSteps, 0.1, "gunmetal");
for (const at of PIPE_ENDS) {
  const pipe = turned(
    [
      [0.034, -0.12],
      [0.036, -0.004],
      [0.0345, 0],
      [0.032, -0.003],
      [0.03, -0.1],
    ],
    16,
  );
  body.both("metal", aimed(pipe, at, GAS));
  body.both(
    "trim",
    aimed(
      new CircleGeometry(0.031, 12),
      at.clone().addScaledVector(GAS, -0.06),
      GAS,
      new Vector3(0, 0, 1),
    ),
  );
}

// -------------------------------------------------------------------- the tail

{
  const on = flank(WAIST);
  pocket(on, STRIP, tailSteps, 0.045);
  // Each lamp has one long block over three short ones, with space round them.
  const [from, to] = [CORNER + 0.055, TAIL - 0.36];
  const block = (colour: Colour, [a, b]: Point2, [low, high]: Point2) => {
    const { face, walls } = moved(
      on,
      steps(Math.ceil((b - a) * 14), mix(from, to, a), mix(from, to, b)),
      [mix(...STRIP.ups, low), mix(...STRIP.ups, high)],
      -0.042,
      -0.012,
    );
    body.both(colour, face, ...walls);
  };
  block("tail", [0, 1], [0.56, 0.88]);
  block("tail", [0.06, 0.44], [0.14, 0.44]);
  block("metal", [0.48, 0.66], [0.14, 0.44]);
  block("tail", [0.7, 1], [0.14, 0.44]);
  body.both(
    "lens",
    skin(
      on,
      grid(
        [...stretch(tailSteps, [CORNER, TAIL - 0.36]), TAIL - 0.33],
        [...STRIP.ups],
      ),
      { lift: -0.002 },
    ),
  );
  // Between the lamps it is a smooth black panel.
  body.both(
    "visor",
    skin(
      on,
      grid(
        [TAIL - 0.33, ...stretch(tailSteps, [TAIL - 0.3, TAIL])],
        [...STRIP.ups],
      ),
      { lift: -0.006 },
    ),
  );
  // Where a number plate would go.
  pocket(on, PLATE, tailSteps, 0.018);
  const scale = 0.3 / 679;
  logo(body, {
    out: new Vector3(-1, 0, 0),
    at(x, y) {
      const off = (x - 340) * scale;
      const along = TAIL - Math.abs(off);
      const middle = crease(WAIST, TAIL).z + 0.071;
      const up = upAt(WAIST, along, middle - (y + 60) * scale);
      return lifted(on, -0.0165)(along, up).setY(-off);
    },
  });
}
{
  const on = flank(SILL);
  pocket(on, OUTLET, tailSteps, 0.05);
  for (const up of [0.35, 0.5, 0.65]) {
    const fin: Surface = (along, out) =>
      lifted(on, mix(-0.045, -0.004, out))(along, up + 0.05 * (1 - out));
    const alongs = stretch(tailSteps, OUTLET.alongs);
    body.both("trim", ...leaf(fin, alongs, [0, 1], 0.004).slice(0, 3));
  }
}

// The floor, and the ramp behind it that lets the air out from under the car.
const RAMP: Point2 = [-1.68, -2.165];
const rampZ = (along: number) => 0.088 + 0.285 * Math.max(along, 0) ** 1.4;
const RAMP_SIDE = 0.6;
const underside = (x0: number, x1: number, y: number) =>
  panel([x0, 0, 0.088], [x1, 0, 0.088], [x1, y, 0.088], [x0, y, 0.088]);
body.both(
  "trim",
  underside(1.76, 0.96, 0.48),
  underside(0.96, -0.96, 0.82),
  underside(-0.96, RAMP[0], 0.62),
  skin(
    (along, up) =>
      new Vector3(mix(...RAMP, along), up * RAMP_SIDE, rampZ(along)),
    grid(steps(6, 0, 1), [0, 1]),
  ),
);
// Upright fins, level along the bottom, that end inside the bumper.
for (const y of [0.14, 0.36, RAMP_SIDE]) {
  const top = steps(8, 0, 1).map(
    (along): Point2 => [mix(...RAMP, along), rampZ(along)],
  );
  body.both(
    "trim",
    plate(
      [...top, [-2.15, 0.215], [-2.135, 0.19], [-2.1, 0.175], [-1.82, 0.086]],
      y,
      0.006,
    ),
  );
}

// ------------------------------------------------------------------- the wing

const SPAN = 0.79;
const MAIN = { x: -2.06, z: 1.205, chord: 0.31, angle: 0.1 };
const FLAP = { x: -2.35, z: 1.262, chord: 0.125, angle: 0.52, camber: 0.05 };
body.add("carbon", ...wing(MAIN, -SPAN, SPAN), ...wing(FLAP, -SPAN, SPAN));
const END_PLATE = softened(
  [
    [-2.03, 1.1],
    [-2.03, 1.255],
    [-2.13, 1.342],
    [-2.49, 1.342],
    [-2.49, 1.2],
    [-2.37, 1.07],
  ],
  0.022,
);
body.both("crimson", plate(END_PLATE, SPAN, 0.008));
for (const [from, to] of [
  [-2.15, -2.235],
  [-2.262, -2.29],
] as Point2[]) {
  body.both(
    "chalk",
    facet(
      [0, 1, 0],
      [from, SPAN + 0.005, 1.1],
      [to, SPAN + 0.005, 1.092],
      [to - 0.09, SPAN + 0.005, 1.336],
      [from - 0.09, SPAN + 0.005, 1.336],
    ),
  );
}
body.both(
  "metal",
  ...[
    [-2.12, 1.2],
    [-2.3, 1.18],
    [-2.4, 1.27],
  ].map(([x = 0, z = 0]) =>
    aimed(
      new CircleGeometry(0.008, 8),
      new Vector3(x, SPAN + 0.0062, z),
      new Vector3(0, 1, 0),
      new Vector3(0, 0, 1),
    ),
  ),
);
// It hangs from two necks that reach over it, so that the air under it is clean.
const neck = (points: Point3[]) =>
  through(points, 9).map(({ x, y }): Point2 => [x, y]);
body.both(
  "trim",
  plate(
    [
      ...neck([
        [-1.9, 0.905, 0],
        [-1.915, 1.05, 0],
        [-1.95, 1.18, 0],
        [-2.03, 1.27, 0],
        [-2.13, 1.292, 0],
        [-2.25, 1.262, 0],
      ]),
      ...neck([
        [-2.25, 1.215, 0],
        [-2.13, 1.25, 0],
        [-2.05, 1.23, 0],
        [-1.995, 1.16, 0],
        [-1.975, 1.05, 0],
        [-2.02, 0.905, 0],
      ]),
    ],
    0.36,
    0.011,
  ),
);
body.both(
  "metal",
  ...[-1.925, -1.985].map((x) =>
    rod([x, 0.345, 0.925], [x, 0.375, 0.925], 0.008, 6),
  ),
);

// ------------------------------------------------------------- where parts meet

{
  const places = (
    j: number,
    from: number,
    to: number,
    x: (z: number) => number,
  ) =>
    steps(3, from, to).map((up): Point2 => {
      const z = mix(crease(j, 3).z, crease(j + 1, 3).z, up);
      return [alongAt(x(z)), up];
    });
  // The doors, which lean with the window posts.
  for (const x of [
    (z: number) => 0.4 - 0.05 * (z - 0.2),
    (z: number) => -0.8 - 0.1 * (z - 0.2),
  ]) {
    gap(flank(SILL), places(SILL, 0.16, 1, x));
    gap(flank(WAIST), places(WAIST, 0, 1, x));
    gap(flank(SHOULDER), places(SHOULDER, 0, 0.97, x));
  }
  const sill = steps(5, alongAt(0.4), alongAt(-0.8));
  gap(
    flank(SILL),
    sill.map((a) => [a, a > PIPES.alongs[0] - 0.03 ? 0.46 : 0.16]),
  );
  // The bonnet, from the windscreen to the nose.
  const front = alongAt(2.03);
  gap(bonnet, [
    ...steps(9, COWL - 0.004, front + 0.03).map((a): Point2 => [a, 0.06]),
    [front + 0.008, 0.075],
    ...steps(4, 0.11, 1).map((up): Point2 => [front, up]),
  ]);
  // The lid of the boot, which comes down to the plate between the lamps.
  const lid = alongAt(-1.93);
  const lidEnd = TAIL - 0.3;
  gap(boot, [
    ...steps(3, 1, 0.13).map((up): Point2 => [lid, up]),
    [lid + 0.012, 0.1],
    ...steps(4, lid + 0.04, lidEnd - 0.05).map((a): Point2 => [a, 0.09]),
    [lidEnd, 0.04],
  ]);
  gap(
    flank(SHOULDER),
    [0.84, 0.5, 0].map((up) => [lidEnd, up]),
  );
  gap(
    flank(WAIST),
    [1, 0.8].map((up) => [lidEnd, up]),
  );
  gap(flank(WAIST), [
    [CORNER, 0.455],
    ...steps(5, CORNER + 0.1, TAIL).map((a): Point2 => [a, 0.455]),
  ]);
  // The bumpers.
  gap(
    flank(WAIST),
    steps(3, LAMP.alongs[1] - 0.02, alongAt(1.9)).map((a) => [a, 0.24]),
  );
  gap(
    flank(WAIST),
    steps(3, alongAt(-1.92), CORNER).map((a) => [a, 0.455]),
  );
  body.both(
    "metal",
    ...steps(3, 0.12, 0.6).map((a) => stud(flank(SILL), [a, 0.93])),
    ...steps(4, CORNER + 0.05, TAIL - 0.33).map((a) =>
      stud(flank(WAIST), [a, 0.2]),
    ),
    ...[0.42, -0.12, -0.46].map((x) =>
      stud(flank(SILL), [alongAt(x - 0.06), 0.1]),
    ),
    ...[0.25, 0.55, 0.85].map((up) => stud(windscreen, [0.975, up])),
    ...[0.2, 0.5, 0.8].map((along) => stud(windscreen, [along, 0.022])),
  );
}

// A handle that lies flat in each door, and a filler for the fuel in each pillar.
{
  const on = flank(WAIST);
  const [front, back] = [alongAt(-0.635), alongAt(-0.765)];
  const handle: Opening = {
    alongs: [front, back],
    ups: [0.72, 0.85],
    round: [0.018, 0.05],
  };
  body.both("trim", patch(on, handle, 0.0012));
  const pull = moved(on, [front + 0.012, back - 0.05], [0.75, 0.82], 0, 0.007);
  body.both("crimson", pull.face, ...pull.walls);
  // The flap is painted like the rest, with a catch near its back edge.
  gap(cabinSide, circleOn(cabinSide, [0.885, 0.3], 0.052));
  body.both("trim", stud(cabinSide, [0.9, 0.3], 0.008));
}

// ------------------------------------------------------------------- the paint

/** A slash across the doors, leaning back like the ones on the other cars. */
const slash = (from: number, to: number, colour: Colour) => {
  for (const j of [SILL, WAIST]) {
    const ups =
      j === SILL
        ? [0.2, 0.42, 0.63, 0.84, 0.89, 0.94, 1]
        : [0, 0.05, 0.09, 0.14, 0.34, 0.54, 0.74, 0.94];
    const rows = steps(Math.ceil(Math.abs(to - from) * 20), 0, 1).map((share) =>
      ups.map((up): Point2 => {
        const z = mix(crease(j, 3).z, crease(j + 1, 3).z, up);
        return [alongAt(mix(from, to, share) - 0.35 * (z - 0.5)), up];
      }),
    );
    body.both(colour, skin(flank(j), rows, { lift: 0.0014 }));
  }
};
slash(0.32, -0.24, "chalk");
slash(-0.3, -0.42, "chalk");
slash(-0.47, -0.51, "marking");

/** Drawing on the flank, reading from left to right on both sides. */
const onDoor = (side: number, x: number, z: number, size: number): Placing => ({
  out: new Vector3(0, side, 0),
  at(right, up) {
    const place = flankAt(x - side * right * size, z + up * size, 0.0034);
    return new Vector3(place.x, place.y * side, place.z);
  },
});
for (const side of [1, -1]) {
  const place = onDoor(side, 0.0, 0.545, 0.225);
  const strokes: Point2[][] = [
    [
      [-0.2, 1],
      [-0.62, 0.32],
      [-0.02, 0.32],
    ],
    [
      [-0.2, 0.62],
      [-0.2, 0],
    ],
    [
      [0.1, 0.92],
      [0.6, 0.92],
      [0.26, 0],
    ],
  ];
  for (const points of strokes) {
    body.add("crimson", stroke(closely(points, 0.12), 0.155, place));
  }
}

// ------------------------------------------------------------------ the wheels

function makeOwnWheel(): Part {
  return makeWheel(tyres, (wheel, { radius, face }) => {
    wheel.add(
      "gunmetal",
      turned(
        [
          [radius - 0.016, face - 0.05],
          [radius - 0.01, face - 0.012],
          [radius - 0.004, face + 0.008],
          [radius + 0.006, face + 0.012],
          [radius + 0.012, face + 0.004],
        ],
        56,
      ),
    );
    // Six spokes that fork on their way out to the rim. Their edges are rounded, and
    // they bend outwards from a middle that lies deep in the wheel.
    const limb = (from: number[], to: number[]) => {
      // Across it: how far from its middle, and how far under its face, m.
      const across: Point2[] = [
        [-1, 0.026],
        [-1, 0.006],
        [-0.62, 0],
        [0.62, 0],
        [1, 0.006],
        [1, 0.026],
      ];
      const rows = [0, 1].map((share) => {
        const [r, turn, y, wide] = from.map((value, i) =>
          mix(value, to[i] as number, share),
        ) as [number, number, number, number];
        return across.map(([side, deep], i) => {
          const angle = turn + (side * wide) / 2 / r;
          const lean = [1, 0.8, 0.25, 0.25, 0.8, 1][i] as number;
          const sideways = new Vector3(-Math.sin(turn), 0, Math.cos(turn));
          return {
            at: new Vector3(r * Math.cos(angle), y - deep, r * Math.sin(angle)),
            out: new Vector3(0, 1 - lean, 0)
              .addScaledVector(sideways, Math.sign(side) * lean)
              .normalize(),
          };
        });
      });
      wheel.add("gunmetal", net(rows));
    };
    for (let i = 0; i < 6; i++) {
      const turn = (i / 6) * 2 * Math.PI;
      limb([0.04, turn, 0.068, 0.05], [0.13, turn, face - 0.02, 0.034]);
      for (const fork of [-1, 1]) {
        limb(
          [0.12, turn + fork * 0.06, face - 0.023, 0.021],
          [radius - 0.008, turn + fork * 0.27, face - 0.004, 0.024],
        );
      }
    }
    wheel.add(
      "gunmetal",
      turned(
        [
          [0.06, 0.03],
          [0.058, 0.07],
          [0.05, 0.08],
          [0.036, 0.082],
        ],
        20,
      ),
    );
    // One big nut holds it on, with a safety clip in its middle.
    wheel.add(
      "marking",
      turned(
        [
          [0.03, 0.075],
          [0.028, 0.098],
          [0.023, 0.103],
          [0.017, 0.103],
          [0.016, 0.09],
        ],
        6,
      ),
    );
    wheel.add(
      "metal",
      turned(
        [
          [0.016, 0.09],
          [0, 0.092],
        ],
        10,
      ),
    );
  });
}

// ---------------------------------------------------------- the driver's place

const SEAT = EYES[1];
const COLUMN: Point3 = [-0.14, SEAT, 0.82];
const FLOOR = 0.13;
const BULKHEAD = -1.12;

/** The inside of the door at `x`: under the windows, and at the floor. */
const doorSide: Surface = (along, up) => {
  const x = mix(0.5, BULKHEAD, along);
  const { y, z } = crease(EDGE, alongAt(x));
  return new Vector3(x, mix(0.75, y - 0.03, up), mix(FLOOR, z + 0.004, up));
};
{
  // Painted steel with a panel screwed over the hole that the window went into.
  const on = lifted(doorSide, -0.004);
  const [alongs, ups] = [
    [0.1, 0.62],
    [0.16, 0.84],
  ] as [Point2, Point2];
  body.both(
    "crimson",
    skin(doorSide, grid([0, 0.5, 1], [0, 0.93]), { isInside: true }),
  );
  body.both(
    "trim",
    skin(doorSide, grid([0, 0.5, 1], [0.93, 1]), { isInside: true }),
  );
  body.both(
    "carbon",
    skin(on, grid([...alongs], [...ups]), { isInside: true }),
  );
  const inside = lifted(doorSide, -0.006);
  const turnedRound: Surface = (along, up) => inside(-along, up);
  for (const along of [0.12, 0.24, 0.36, 0.48, 0.6]) {
    for (const up of [0.19, 0.81]) {
      body.both("metal", stud(turnedRound, [-along, up], 0.007));
    }
  }
  body.both(
    "marking",
    ...leaf(
      (along, up) => {
        const place = doorSide(mix(0.3, 0.4, along), 0.66 + 0.05 * (up - 0.5));
        place.y -= 0.004 + 0.022 * Math.sin(along * Math.PI);
        return place;
      },
      steps(5, 0, 1),
      [0, 1],
      0.002,
    ).slice(0, 2),
  );
}
body.add(
  "trim",
  // The floor, and the walls ahead of and behind the driver.
  panel(
    [0.5, -0.76, FLOOR],
    [0.5, 0.76, FLOOR],
    [BULKHEAD, 0.76, FLOOR],
    [BULKHEAD, -0.76, FLOOR],
  ),
  facet(
    [-1, 0, 0],
    [0.49, -0.78, FLOOR],
    [0.49, 0.78, FLOOR],
    [0.49, 0.78, 0.87],
    [0.49, -0.78, 0.87],
  ),
);
body.add(
  "suit",
  facet(
    [1, 0, 0],
    [BULKHEAD, -0.77, FLOOR],
    [BULKHEAD, 0.77, FLOOR],
    [BULKHEAD, 0.74, 0.86],
    [BULKHEAD, -0.74, 0.86],
  ),
  // The shelf under the rear window.
  facet(
    [0, 0, 1],
    [BULKHEAD, -0.74, 0.86],
    [BULKHEAD, 0.74, 0.86],
    [-1.9, 0.7, 0.86],
    [-1.9, -0.7, 0.86],
  ),
);

// The dash: a matt top under the windscreen and a padded face towards the driver.
const dash: Point2[] = [
  [0.3, 0.876],
  [0.17, 0.872],
  [0.148, 0.863],
  [0.14, 0.845],
  [0.165, 0.7],
  [0.21, 0.64],
];
const dashAt = (y: number): Vector3[] => [
  // Its front edge follows the foot of the windscreen.
  bonnet(COWL, 1 - Math.abs(y) / 0.76)
    .setY(y)
    .add(new Vector3(-0.01, 0, -0.012)),
  ...dash.map(([x, z]) => new Vector3(x, y, z)),
];
for (const i of dash.keys()) {
  body.add(
    "trim",
    ribbon(
      (i ? [-0.735, 0.735] : steps(16, -0.735, 0, 0.735)).map((y) => {
        const row = dashAt(y);
        return [row[i] as Vector3, row[i + 1] as Vector3];
      }),
      new Vector3(-1, 0, 1),
    ),
  );
}
/** On the face of the dash, `up` from its bottom edge. It leans away from the top. */
const onDash = (y: number, z: number, out = 0) =>
  new Vector3(mix(0.165, 0.14, (z - 0.7) / 0.145) - out, y, z);
const DASH_OUT = new Vector3(-0.985, 0, -0.17).normalize();
// A panel of switches in the middle, with a screw in each corner.
body.add(
  "carbon",
  box([0.008, 0.34, 0.125], point(onDash(0, 0.772, 0.004)), 0.17),
);
for (const [y, z] of [
  [0.155, 0.82],
  [-0.155, 0.82],
  [0.155, 0.724],
  [-0.155, 0.724],
] as Point2[]) {
  body.add(
    "metal",
    aimed(
      new CircleGeometry(0.006, 7),
      onDash(y, z, 0.0095),
      DASH_OUT,
      new Vector3(0, 0, 1),
    ),
  );
}
for (const [i, colour] of [
  "#b3261c",
  "#c9c4b6",
  "#c9c4b6",
  "#2c7a45",
  "#b98a1c",
  "#c9c4b6",
  "#c9c4b6",
  "#2f5fa3",
].entries()) {
  const at = onDash(0.096 - 0.064 * (i % 4), i < 4 ? 0.795 : 0.745, 0.008);
  // Toggles with a guard round them.
  body.add(
    "metal",
    aimed(
      turned(
        [
          [0.013, 0],
          [0.011, 0.004],
          [0, 0.004],
        ],
        10,
      ),
      at,
      DASH_OUT,
    ),
  );
  body.add(
    "switches",
    tinted(
      colour,
      rod(
        point(at),
        point(at.clone().add(new Vector3(-0.024, 0, 0.01))),
        0.0045,
        6,
      ),
    ),
  );
}
// Two vents blow air at the driver and at the windscreen.
for (const y of [0.62, -0.62, -0.42]) {
  const at = onDash(y, 0.782, 0.001);
  const ring: Point2[] = [
    [0.046, 0],
    [0.043, 0.007],
    [0.036, 0.007],
    [0.031, -0.004],
  ];
  body.add("trim", aimed(turned(ring, 16), at, DASH_OUT));
  body.add(
    "gunmetal",
    aimed(
      turned(
        [
          [0.031, 0.002],
          [0, 0.004],
        ],
        12,
      ),
      at,
      DASH_OUT,
    ),
  );
}
body.add(
  "gunmetal",
  // The column, and a bar of the cage under the dash.
  rod(
    [COLUMN[0] + 0.035, SEAT, COLUMN[2] - 0.015],
    [0.2, SEAT, 0.7],
    0.022,
    10,
  ),
  rod([0.24, 0.72, 0.63], [0.24, -0.72, 0.63], 0.019, 8),
);
// The tunnel, and the lever for the gears in its box.
body.add("suit", box([1.55, 0.2, 0.2], [-0.32, 0, FLOOR + 0.1]));
body.add("metal", rod([-0.1, 0.02, 0.4], [-0.16, 0.05, 0.735], 0.009, 8));
body.add("carbon", box([0.3, 0.13, 0.14], [-0.1, 0, FLOOR + 0.26]));
body.add("trim", ball([-0.163, 0.052, 0.752], [0.022, 0.022, 0.03], 10));

// The roll cage.
const railIn = (along: number): Point3 => {
  const { x, y, z } = roof(along, 0);
  return [x, y - 0.05, z - 0.035];
};
const HOOP = -0.86;
const pillar = [0, 0.33, 0.66, 1].map((share): Point3 => {
  const { x, y, z } = windscreen(share, 0);
  return [x - 0.05, y - 0.045, z - 0.03];
});
const corner = pillar[3] as Point3;
body.both(
  "gunmetal",
  tube(
    [[0.42, 0.7, FLOOR], ...pillar, railIn(0.3), railIn(0.6), railIn(0.83)],
    0.019,
    20,
    8,
  ),
  // Bars across the door, and stays that run back to the rear wheels.
  rod([0.42, 0.7, 0.62], [HOOP, 0.7, 0.3], 0.017, 8),
  rod([0.42, 0.7, 0.28], [HOOP, 0.7, 0.62], 0.017, 8),
  rod([HOOP, 0.5, 1.15], [-1.62, 0.56, 0.86], 0.017, 7),
);
body.add(
  "gunmetal",
  rod(
    [corner[0] - 0.005, 0.55, corner[2] + 0.012],
    [corner[0] - 0.005, -0.55, corner[2] + 0.012],
    0.016,
    8,
  ),
  tube(
    [
      [HOOP, -0.7, FLOOR],
      [HOOP, -0.69, 0.8],
      [HOOP, -0.55, 1.14],
      [HOOP, -0.4, 1.18],
      [HOOP, 0.4, 1.18],
      [HOOP, 0.55, 1.14],
      [HOOP, 0.69, 0.8],
      [HOOP, 0.7, FLOOR],
    ],
    0.019,
    26,
    7,
  ),
  rod([HOOP, 0.62, 1.0], [HOOP, -0.68, 0.25], 0.017, 7),
  rod([HOOP, 0.69, 0.8], [HOOP, -0.69, 0.8], 0.017, 7),
);
// Foam round the bar beside the driver's head.
body.add("suit", tube([0.42, 0.55, 0.7, 0.8].map(railIn), 0.029, 8, 8));
// A fire extinguisher where the other seat would be.
body.add("marking", rod([0.12, -0.42, 0.2], [-0.32, -0.42, 0.2], 0.065, 12));
body.add("metal", rod([0.12, -0.42, 0.2], [0.17, -0.42, 0.2], 0.025, 8));

/** The driver and the seat are made in the middle of the car and moved over. */
const seated = (colour: Colour, ...shapes: BufferGeometry[]) =>
  body.add(colour, ...shapes.map((shape) => shape.translate(0, SEAT, 0)));
const seatSide: Point2[] = [
  [-0.16, 0.2],
  [-0.12, 0.36],
  [-0.42, 0.42],
  [-0.55, 0.62],
  [-0.63, 0.9],
  [-0.65, 1.0],
  [-0.65, 1.13],
  [-0.76, 1.15],
  [-0.8, 0.9],
  [-0.72, 0.2],
];
seated("carbon", plate(seatSide, 0.235, 0.02), plate(seatSide, -0.235, 0.02));
seated(
  "suit",
  box([0.6, 0.45, 0.06], [-0.42, 0, 0.21]),
  box([0.05, 0.45, 0.95], [-0.735, 0, 0.68], -0.1),
);
addHelmet(body, [EYES[0] - 0.06, SEAT, EYES[2] - 0.02]);
const ELBOW: Point3 = [-0.39, 0.215, 0.71];
seated(
  "suit",
  await suitOver(
    [
      [
        [-0.52, 0.075, 0.36, 0.115],
        [-0.56, 0.075, 0.68, 0.112],
        [-0.575, 0.08, 0.8, 0.115],
        [-0.58, 0.085, 0.875, 0.085],
      ],
      [
        [-0.585, 0, 0.885, 0.075],
        [-0.595, 0, 0.975, 0.06],
      ],
      [
        [-0.58, 0.155, 0.87, 0.062],
        [-0.495, 0.195, 0.815, 0.051],
        [...ELBOW, 0.044],
      ],
      [
        [-0.5, 0.09, 0.34, 0.088],
        [-0.12, 0.13, 0.46, 0.07],
        [0.24, 0.11, 0.26, 0.052],
      ],
    ],
    0.13,
  ),
);
for (const side of [1, -1]) {
  seated("crimson", ball([0.29, side * 0.11, 0.25], [0.075, 0.04, 0.05], 8));
}

const pipes = [1, -1].flatMap((side) =>
  PIPE_ENDS.map(({ x, y, z }) => ({
    at: [x, side * y, z] as Point3,
    out: [GAS.x, side * GAS.y, GAS.z] as Point3,
  })),
);
await finishCar(
  "Bulwark_GT",
  "road-bulwark.glb",
  body,
  bulwark,
  makeOwnWheel,
  { column: COLUMN, lean: 0.42, eyes: EYES, elbow: ELBOW },
  pipes,
);
