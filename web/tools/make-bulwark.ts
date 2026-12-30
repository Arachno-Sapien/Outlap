// Builds the Bulwark GT and writes it to assets/cars/road-bulwark.glb.
// Run it with `node tools/make-bulwark.ts`.
//
// A front-engined touring-car racer with two doors, and an original design. The
// skin is a net of creases that run from the middle of the nose, round the corner,
// along the flank and round to the middle of the tail, so that the shoulder line
// is one curve. The bonnet, the glass, the roof and the boot fill in the top.
import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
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
  dot,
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
/** Takes shapes for the body, and changes each one before it goes on. */
class Onto extends Part {
  readonly #change: (shape: BufferGeometry) => BufferGeometry;
  constructor(change: (shape: BufferGeometry) => BufferGeometry) {
    super();
    this.#change = change;
  }
  override add(colour: Colour, ...shapes: BufferGeometry[]) {
    body.add(colour, ...shapes.map(this.#change));
    return this;
  }
}
/** For drawings. `facing` can turn them over without turning their light round. */
const drawn = new Onto((shape) => {
  shape.computeVertexNormals();
  return shape;
});

// ------------------------------------------------------------------ surfaces

/** A surface: two numbers say where on it. The first runs back, the second up. */
type Surface = (along: number, up: number) => Vector3;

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

const point = (at: Vector3) => at.toArray() as Point3;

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

/**
 * A surface as triangles, with a corner at every place in `places`. Its normals come
 * from the surface itself, so that two pieces of one surface join without a line.
 */
function skin(
  on: Surface,
  places: Point2[][],
  {
    isHole,
    isInside = false,
  }: {
    isHole?: (along: number, up: number) => boolean;
    isInside?: boolean;
  } = {},
): BufferGeometry {
  const points = places.flat();
  const across = places[0]?.length ?? 0;
  const corners = points.map(([a, u]) => on(a, u));
  const normals = points.map(([a, u]) =>
    outOf(on, a, u).multiplyScalar(isInside ? -1 : 1),
  );
  const triangles: number[] = [];
  const add = (...abc: [number, number, number]) => {
    const [a, b, c] = abc.map((i) => corners[i] as Vector3) as [
      Vector3,
      Vector3,
      Vector3,
    ];
    // Leaves out the ones that have shrunk to a line.
    const size = b.clone().sub(a).cross(c.clone().sub(a)).length();
    if (size > 1e-9) triangles.push(...(isInside ? abc.toReversed() : abc));
  };
  for (let i = 0; i + 1 < places.length; i++) {
    for (let j = 0; j + 1 < across; j++) {
      const a = i * across + j;
      const [b, c, d] = [a + 1, a + across, a + across + 1];
      const [low, high] = [points[a] as Point2, points[d] as Point2];
      if (isHole?.((low[0] + high[0]) / 2, (low[1] + high[1]) / 2)) continue;
      add(a, c, b);
      add(b, c, d);
    }
  }
  const shape = new BufferGeometry();
  for (const [name, values] of [
    ["position", corners],
    ["normal", normals],
  ] as const) {
    const flat = values.flatMap(({ x, y, z }) => [x, y, z]);
    shape.setAttribute(name, new BufferAttribute(new Float32Array(flat), 3));
  }
  return shape.setIndex(triangles);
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
  return { face: skin(bottom, grid(alongs, ups)), walls };
}

/** A thin line along a surface, through these places on it. */
function seam(
  on: Surface,
  path: Point2[],
  width = 0.004,
  lift = 0.0012,
): BufferGeometry {
  const points = path.map(([a, u]) => lifted(on, lift)(a, u));
  const pairs = points.map((point, i) => {
    const [a, u] = path[i] as Point2;
    const before = points[Math.max(i - 1, 0)] as Vector3;
    const after = points[Math.min(i + 1, points.length - 1)] as Vector3;
    const side = after
      .clone()
      .sub(before)
      .normalize()
      .cross(outOf(on, a, u));
    side.multiplyScalar(width / 2);
    return [point.clone().sub(side), point.clone().add(side)] as const;
  });
  const [a, u] = path[Math.floor(path.length / 2)] as Point2;
  return ribbon(pairs, outOf(on, a, u));
}

/** A thin piece with this surface through the middle of it. */
function leaf(on: Surface, alongs: number[], ups: number[], thick: number) {
  const { face, walls } = moved(on, alongs, ups, -thick / 2, thick / 2);
  const back = skin(lifted(on, -thick / 2), grid(alongs, ups), {
    isInside: true,
  });
  return [face, back, ...walls];
}

/** A flat sheet with these corners, facing this way. */
const facet = (out: Point3, ...points: Point3[]) =>
  facing(panel(...points), v(out));

/** A flat plate seen from above, `thick` thick and centred on height `z`. */
const slab = (outline: Point2[], z: number, thick: number) =>
  plate(outline, -z, thick).rotateX(-Math.PI / 2);

/** A box with its edges rounded off. */
function pod(at: Point3, size: Point3, power = 4): BufferGeometry {
  const shape = ball([0, 0, 0], [1, 1, 1], 16);
  const places = shape.getAttribute("position") as BufferAttribute;
  for (let i = 0; i < places.count; i++) {
    const place = new Vector3().fromBufferAttribute(places, i);
    const { x, y, z } = place;
    const far =
      (Math.abs(x) ** power + Math.abs(y) ** power + Math.abs(z) ** power) **
      (-1 / power);
    places.setXYZ(i, ...(place.multiplyScalar(far).toArray() as Point3));
  }
  shape.scale(...size).translate(...at);
  shape.computeVertexNormals();
  return shape;
}

const ease = (from: number, to: number, x: number) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ the net

/**
 * Where the creases are, from the middle of the nose to the middle of the tail:
 * the bottom edge, the top of the sill, the waist, the shoulder and the edge of
 * the bonnet, which carries on as the line under the windows.
 */
const [BOTTOM, SILL, WAIST, SHOULDER, EDGE] = [0, 1, 2, 3, 4];
/** One place along the net: x, y and z for each crease, from the bottom up. */
const station = (x: number[], y: number[], z: number[]): Point3[] =>
  z.map((up, j) => [x[j] ?? (x[0] as number), y[j] ?? 0, up]);
const half = [
  station(
    [2.22, 2.235, 2.252, 2.215, 2.135],
    [],
    [0.1, 0.165, 0.455, 0.615, 0.665],
  ),
  station(
    [2.212, 2.226, 2.242, 2.203, 2.122],
    [0.34, 0.34, 0.34, 0.34, 0.33],
    [0.1, 0.165, 0.456, 0.617, 0.668],
  ),
  station(
    [2.155, 2.168, 2.182, 2.14, 2.055],
    [0.62, 0.63, 0.635, 0.625, 0.585],
    [0.1, 0.165, 0.462, 0.63, 0.688],
  ),
  station(
    [2.03, 2.04, 2.045, 2.01, 1.94],
    [0.765, 0.78, 0.79, 0.775, 0.71],
    [0.1, 0.17, 0.468, 0.66, 0.728],
  ),
  station(
    [1.84],
    [0.81, 0.835, 0.846, 0.846, 0.742],
    [0.1, 0.175, 0.468, 0.702, 0.768],
  ),
  station(
    [1.36],
    [0.815, 0.845, 0.858, 0.872, 0.758],
    [0.1, 0.185, 0.47, 0.788, 0.838],
  ),
  station(
    [0.5],
    [0.81, 0.842, 0.86, 0.882, 0.76],
    [0.1, 0.19, 0.48, 0.812, 0.872],
  ),
  station(
    [-0.3],
    [0.81, 0.842, 0.862, 0.886, 0.765],
    [0.1, 0.19, 0.49, 0.828, 0.888],
  ),
  station(
    [-0.95],
    [0.81, 0.842, 0.864, 0.888, 0.762],
    [0.1, 0.19, 0.5, 0.844, 0.906],
  ),
  station(
    [-1.45],
    [0.81, 0.842, 0.862, 0.884, 0.752],
    [0.105, 0.195, 0.52, 0.86, 0.926],
  ),
  station(
    [-1.84],
    [0.795, 0.826, 0.846, 0.852, 0.74],
    [0.16, 0.24, 0.56, 0.876, 0.942],
  ),
  station(
    [-2.05, -2.065, -2.085, -2.1, -2.11],
    [0.74, 0.77, 0.79, 0.772, 0.715],
    [0.25, 0.32, 0.59, 0.882, 0.95],
  ),
  station(
    [-2.16, -2.18, -2.21, -2.235, -2.25],
    [0.6, 0.62, 0.63, 0.62, 0.585],
    [0.3, 0.36, 0.6, 0.888, 0.958],
  ),
  station(
    [-2.195, -2.215, -2.25, -2.28, -2.298],
    [0.33, 0.34, 0.34, 0.34, 0.325],
    [0.315, 0.375, 0.605, 0.89, 0.962],
  ),
  station(
    [-2.205, -2.225, -2.26, -2.29, -2.308],
    [],
    [0.32, 0.38, 0.605, 0.89, 0.963],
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
const CROWN = [0, 0.006, -0.014, 0.004];
/** The panel between a crease and the next one up. */
const flank =
  (j: number): Surface =>
  (along, up) => {
    const back = crease(j, along + 1e-3).sub(crease(j, along - 1e-3));
    const out = back.cross(new Vector3(0, 0, 1)).normalize();
    return crease(j, along)
      .lerp(crease(j + 1, along), up)
      .addScaledVector(out, (CROWN[j] as number) * 4 * up * (1 - up));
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
const BULGE: Point2 = [0.53, 0.61];
const bonnetTop = line(
  [2.135, 0.665],
  [2.05, 0.71],
  [1.9, 0.752],
  [1.36, 0.856],
  [0.5, 0.908],
);
const bonnet: Surface = (along, up) => {
  const edge = crease(EDGE, along);
  const share = flatter(up);
  // The back edge follows the foot of the windscreen, which is curved.
  const x = edge.x + 0.17 * ease(1.6, 0.5, edge.x) * share;
  const bulge =
    0.034 * ease(...BULGE, up) * ease(2.0, 1.72, x) * ease(0.67, 0.83, x);
  const z = mix(edge.z, bonnetTop(edge.x), share) + bulge;
  return new Vector3(x, edge.y * (1 - up), z);
};
const boot: Surface = (along, up) => {
  const edge = crease(EDGE, along);
  const share = flatter(up);
  const near = ease(-2.25, -1.76, edge.x);
  return new Vector3(
    edge.x - 0.13 * near * share,
    edge.y * (1 - up),
    edge.z + 0.028 * near * share,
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
const railZ = line([0, 1.212], [0.45, 1.238], [1, 1.212]);
const spineX = line([0, -0.06], [1, -1.07]);
const spineZ = line([0, 1.262], [0.4, 1.296], [1, 1.264]);
const roof: Surface = (along, up) =>
  row(
    [railX(along), railY(along), railZ(along)],
    [spineX(along), spineZ(along)],
    up,
  );
const windscreen: Surface = (along, up) =>
  bonnet(COWL, up)
    .lerp(roof(0, up), along)
    .add(new Vector3(0.42, 0, 0.9).multiplyScalar(0.1 * along * (1 - along)));
const rearGlass: Surface = (along, up) =>
  roof(1, up)
    .lerp(boot(BOOT, up), along)
    .add(new Vector3(-0.36, 0, 0.93).multiplyScalar(0.1 * along * (1 - along)));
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
        0.2 * up * (1 - up) * along * (1 - along),
      ),
    );
};

/** Is it between these? */
const within = (x: number, [low, high]: Point2) => x > low && x < high;
const hole = (alongs: Point2, ups: Point2) => (along: number, up: number) =>
  within(along, alongs) && within(up, ups);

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

// The intake: one wide mouth, as low as it can be.
const MOUTH_END = 0.66;
const mouth: Point2 = [0.12, 0.84];
// The lamps wrap round the corner of the nose.
const LAMP: Point2 = [0.52, 0.92];
const lampUp: Point2 = [0.2, 0.84];
// The pipes come out of the sill, ahead of the rear wheel.
const PIPES: Point2 = [alongAt(-0.56), alongAt(-0.8)];
const pipesUp: Point2 = [0, 0.4];
// The light bar goes from one side of the tail to the other.
const BAR_START = alongAt(-2.07);
const bar: Point2 = [0.6, 0.78];
// Air that has been round the back wheels leaves at the corners of the tail.
const OUTLET: Point2 = [alongAt(-1.99), alongAt(-2.17)];
const outletUp: Point2 = [0.12, 0.84];
/** Lower down in the middle there is a grille. */
const GRILLE = TAIL - 0.47;
const grilleUp: Point2 = [0.12, 0.62];

const panelUps = {
  [BOTTOM]: [0, 1],
  [SILL]: [0, 0.12, 0.4, 0.62, 0.84, 1],
  [WAIST]: [0, 0.13, 0.26, 0.46, 0.6, 0.78, 0.86, 1],
  [SHOULDER]: [0, 0.35, 0.7, 1],
} as Record<number, number[]>;
const noseSteps = steps(22, 0, 0.3, LAMP[0], MOUTH_END, LAMP[1], ahead.from);
const doorSteps = steps(18, ahead.to, ...PIPES, behind.from);
const tailSteps = steps(
  22,
  behind.to,
  OUTLET[0],
  BAR_START,
  OUTLET[1],
  GRILLE,
  TAIL,
);

const holes: Record<number, (along: number, up: number) => boolean> = {
  [SILL]: (along, up) =>
    hole([-1, MOUTH_END], mouth)(along, up) ||
    hole(PIPES, pipesUp)(along, up) ||
    hole(OUTLET, outletUp)(along, up) ||
    hole([GRILLE, 9], grilleUp)(along, up),
  [WAIST]: (along, up) =>
    hole(LAMP, lampUp)(along, up) || hole([BAR_START, 9], bar)(along, up),
};
for (const j of [BOTTOM, SILL, WAIST, SHOULDER]) {
  const colour = j === BOTTOM ? "carbon" : "crimson";
  const ups = panelUps[j] as number[];
  for (const alongs of [noseSteps, doorSteps, tailSteps]) {
    body.both(colour, skin(flank(j), grid(alongs, ups), { isHole: holes[j] }));
  }
  // Over the wheels only what is above the arch is left.
  for (const { x, from, to } of arches) {
    const over = steps(16, from, to).map((along) => {
      const off = crease(j, along).x - x;
      const high = HUB + Math.sqrt(Math.max(CUT ** 2 - off ** 2, 0));
      const low = Math.min(Math.max(upAt(j, along, high), 0), 1);
      return ups.map((up): Point2 => [along, mix(low, 1, up)]);
    });
    body.both(colour, skin(flank(j), over));
  }
}

// ------------------------------------------------------------------ the arches

interface Arch {
  x: number;
  /** How far the flat face reaches ahead of the axle, behind it and up, m. */
  reach: { ahead: number; behind: number; up: number };
  /** How much further it reaches where it meets the body. */
  foot: { ahead: number; behind: number; up: number };
  /** How far in the wheel needs room, m from the middle of the car. */
  inside: number;
  /** How high it ends ahead of the wheel and behind it, m. */
  ends: Point2;
}
const OPENING = 0.378;
const FACE = 0.988;

/** Once round an arch, from the ground ahead of the wheel to the ground behind it. */
const LEG = 0.13;
const archSteps = [
  ...steps(2, 0, LEG),
  ...steps(44, LEG, 1 - LEG).slice(1),
  ...steps(2, 1 - LEG, 1).slice(1),
];
/** A place on a loop that is round, or squarer the higher `power` is. */
function loop(
  t: number,
  { ahead, behind, up }: Arch["reach"],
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
const round = (radius: number) => ({
  ahead: radius,
  behind: radius,
  up: radius,
});

function addArch({ x, reach, foot, inside, ends }: Arch) {
  const place = grid(archSteps, [0, 1]);
  const on = (t: number, shape: Arch["reach"], power: number, y: number) => {
    const [off, z] = loop(t, shape, power, ends);
    return new Vector3(x + off, y, z);
  };
  const between =
    (from: (t: number) => Vector3, to: (t: number) => Vector3): Surface =>
    (t, up) =>
      from(t).lerp(to(t), up);
  const wide = {
    ahead: reach.ahead + foot.ahead,
    behind: reach.behind + foot.behind,
    up: reach.up + foot.up,
  };
  const edge = (t: number) => on(t, round(OPENING + 0.008), 2, FACE);
  const lip = (t: number) => on(t, round(OPENING), 2, FACE - 0.01);
  const corner = (t: number) => on(t, reach, 8, FACE - 0.008);
  const join = (t: number) => {
    const [off, z] = loop(t, wide, 8, ends);
    // Its height doesn't count, or the arch would copy every crease of the body.
    const { y } = flankAt(x + off, 0.3);
    // Where the nose drops away the arch goes down with it.
    const top = crease(SHOULDER, alongAt(x + off)).z - 0.012;
    return new Vector3(x + off, y - 0.004, Math.min(z, top));
  };
  body.both(
    "crimson",
    skin(between(edge, corner), place),
    skin(between(corner, join), grid(archSteps, [0, 0.5, 1])),
    skin(between(lip, edge), place),
  );
  body.both(
    "carbon",
    skin(
      between((t) => on(t, round(OPENING + 0.01), 2, 0.84), lip),
      place,
    ),
  );
  // The dark tub that the wheel sits in.
  const tub = (t: number, y: number) => on(t, round(CUT - 0.004), 2, y);
  body.both(
    "suit",
    skin(
      between(
        (t) => tub(t, inside),
        (t) => tub(t, 0.87),
      ),
      place,
    ),
    facet([0, 1, 0], ...archSteps.map((t) => point(tub(t, inside)))),
  );
}
addArch({
  x: FRONT,
  reach: { ahead: 0.43, behind: 0.45, up: 0.412 },
  foot: { ahead: 0.12, behind: 0.035, up: 0.05 },
  inside: 0.48,
  ends: [0.08, 0.08],
});
addArch({
  x: REAR,
  reach: { ahead: 0.45, behind: 0.44, up: 0.43 },
  foot: { ahead: 0.035, behind: 0.12, up: 0.065 },
  inside: 0.62,
  ends: [0.08, 0.13],
});

// ------------------------------------------------------------------- the face

{
  const on = flank(SILL);
  const alongs = stretch(noseSteps, [0, MOUTH_END]);
  const ups = stretch(panelUps[SILL] as number[], mouth);
  const { face, walls } = moved(on, alongs, ups, 0, -0.09);
  // The wall in the middle of the car would stand across the mouth.
  body.both("carbon", ...walls.filter((_, i) => i !== 2));
  body.both("suit", face);
}

{
  const alongs = stretch(noseSteps, LAMP);
  const on = flank(WAIST);
  const { face, walls } = moved(on, alongs, [...lampUp], 0, -0.05);
  body.both("carbon", ...walls);
  body.both("visor", face);
  // Two courses of blocks, laid like bricks. That is the face of this car.
  const [from, to] = LAMP;
  const course = (up: number, ...ends: number[]) => {
    for (let i = 0; i + 1 < ends.length; i += 2) {
      const block = [ends[i], ends[i + 1]].map((share) =>
        mix(from, to, share as number),
      ) as Point2;
      const alongs = steps(4, block[0], block[1]);
      const lamp = moved(on, alongs, [up, up + 0.225], -0.045, -0.014);
      body.both("light", lamp.face);
      body.both("gunmetal", ...lamp.walls);
    }
  };
  course(0.555, 0.05, 0.56, 0.61, 0.8);
  course(0.265, 0.17, 0.36, 0.41, 0.93);
}

// ------------------------------------------------------------------ the bonnet

const VENT: Point2 = [alongAt(1.74), alongAt(1.42)];
const ventUp = 0.68;
const bonnetSteps = steps(34, 0, 0.4, 0.75, ...VENT, COWL);
const bonnetUps = [
  0, 0.05, 0.2, 0.36, 0.48, 0.53, 0.55, 0.57, 0.59, 0.61, 0.68, 0.84, 1,
];
body.both(
  "crimson",
  skin(bonnet, grid(bonnetSteps, bonnetUps), {
    isHole: hole(VENT, [ventUp, 1]),
  }),
);
{
  const alongs = stretch(bonnetSteps, VENT);
  const { face, walls } = moved(bonnet, alongs, [ventUp, 0.84, 1], 0, -0.06);
  body.both("carbon", ...walls.filter((_, i) => i !== 1));
  body.both("suit", face);
}
const bootSteps = steps(16, BOOT, TAIL);
body.both("crimson", skin(boot, grid(bootSteps, [0, 0.15, 0.4, 0.7, 1])));

// ------------------------------------------------------------------- the cabin

const SCREEN: [Point2, Point2] = [
  [0.05, 0.93],
  [0.055, 1.01],
];
const WINDOW: [Point2, Point2] = [
  [0.06, 0.8],
  [0.09, 0.88],
];
const BACK: [Point2, Point2] = [
  [0.1, 0.84],
  [0.12, 1.01],
];
const paned = (
  on: Surface,
  [alongs, ups]: [Point2, Point2],
  countAlong: number,
  countUp: number,
) => {
  const all = grid(
    steps(countAlong, 0, ...alongs, 1),
    steps(countUp, 0, ups[0], ...(ups[1] < 1 ? [ups[1], 1] : [1])),
  );
  const isHole = hole(alongs, ups);
  body.both("crimson", skin(on, all, { isHole }));
  body.both(
    "visor",
    skin(lifted(on, -0.003), all, { isHole: (a, u) => !isHole(a, u) }),
  );
  // The driver sees a dark lining on the frame.
  body.both("suit", skin(lifted(on, -0.02), all, { isHole, isInside: true }));
};
paned(windscreen, SCREEN, 12, 12);
paned(cabinSide, WINDOW, 20, 6);
paned(rearGlass, BACK, 8, 8);
const roofPlaces = grid(steps(12, 0, 1), steps(8, 0, 1));
body.both("crimson", skin(roof, roofPlaces));
body.both("suit", skin(lifted(roof, -0.02), roofPlaces, { isInside: true }));

// ------------------------------------------------------------ what a racer adds

/** A smooth line through these places. */
const through = (points: Point3[], count: number) =>
  new CatmullRomCurve3(points.map(v), false, "centripetal").getPoints(count);

// The splitter follows the nose, a hand's width ahead of it.
const LOW = 0.071;
const splitterEdge = through(
  [
    [2.312, 0, 0],
    [2.304, 0.35, 0],
    [2.25, 0.66, 0],
    [2.13, 0.87, 0],
    [1.95, 0.965, 0],
    [1.78, 0.986, 0],
  ],
  24,
).map(({ x, y }): Point2 => [x, Math.max(y, 0)]);
body.both(
  "carbon",
  slab([[1.78, 0], ...splitterEdge], LOW, 0.018),
  // A fence on each end keeps the air on top of it.
  plate(
    [
      [2.04, LOW],
      [2.0, 0.15],
      [1.8, 0.17],
      [1.8, LOW],
    ],
    0.975,
    0.008,
  ),
);
for (const y of [0.24, 0.52]) {
  body.both("metal", rod([2.27, y, LOW], [2.19, y, 0.18], 0.005, 8));
}

/** A blade that stands out of the corner of the nose and turns the air up. */
const divePlane =
  (low: number, high: number, wide: number): Surface =>
  (along, up) => {
    const x = mix(2.075, 1.885, along);
    const z = mix(low, high, Math.max(along, 0) ** 1.7);
    const foot = flankAt(x, z, -0.01);
    const out = flankAt(x, z, 0.1).sub(foot).setZ(0).normalize();
    // It starts narrow, and its edge is turned up.
    const reach = wide * ease(-0.12, 0.6, along) * up;
    return foot
      .addScaledVector(out, reach)
      .add(new Vector3(0, 0, 0.16 * reach));
  };
for (const blade of [
  divePlane(0.225, 0.3, 0.12),
  divePlane(0.345, 0.425, 0.1),
]) {
  body.both("carbon", ...leaf(blade, steps(8, 0, 1), [0, 0.5, 1], 0.006));
}

// The bar across the mouth, and the fins of the radiators behind it.
{
  const on = flank(SILL);
  const alongs = stretch(noseSteps, [0, MOUTH_END]);
  const blade = moved(on, alongs, [0.44, 0.55], -0.07, 0.006);
  body.both("chalk", blade.face, ...blade.walls.slice(0, 2));
  const fin = lifted(on, -0.075);
  for (let along = 0.035; along < MOUTH_END; along += 0.052) {
    body.both(
      "gunmetal",
      seam(
        fin,
        [0.13, 0.3, 0.5, 0.7, 0.83].map((up) => [along, up]),
        0.007,
      ),
    );
  }
}

// The vent in the bonnet has blades that lean back.
{
  const [from, to] = VENT;
  for (let i = 0; i < 5; i++) {
    const at = mix(from, to, (i + 0.25) / 5);
    const blade: Surface = (along, up) => {
      const place = lifted(bonnet, mix(-0.022, 0.002, along));
      return place(at + 0.024 * along, mix(ventUp, 1, up));
    };
    const [face, back, ...walls] = leaf(blade, [0, 1], [0, 0.5, 1], 0.005);
    body.both(
      "carbon",
      face as BufferGeometry,
      back as BufferGeometry,
      ...walls.slice(0, 3),
    );
  }
}
body.both(
  "carbon",
  seam(
    bonnet,
    [
      [VENT[0], 1],
      [VENT[0], ventUp],
      ...steps(3, VENT[0] + 0.001, VENT[1]).map((a): Point2 => [a, ventUp]),
      [VENT[1] + 0.001, 1],
    ],
    0.016,
    0.002,
  ),
);
// Pins hold the bonnet down.
for (const [x, up] of [
  [1.98, 0.32],
  [0.78, 0.13],
] as Point2[]) {
  const along = alongAt(x);
  const at = lifted(bonnet, 0.004)(along, up);
  const out = outOf(bonnet, along, up);
  const [low, high] = [-0.01, 0.012].map((far) =>
    point(at.clone().addScaledVector(out, far)),
  ) as [Point3, Point3];
  body.both(
    "metal",
    rod(low, point(at), 0.021, 16),
    rod(point(at), high, 0.006, 8),
  );
}

// Skirts between the arches.
body.both(
  "carbon",
  slab(
    [
      [0.94, 0.78],
      [0.94, 0.975],
      [-0.94, 0.975],
      [-0.94, 0.78],
    ],
    LOW + 0.01,
    0.016,
  ),
  plate(
    [
      [0.92, LOW + 0.01],
      [0.92, 0.17],
      [0.8, 0.125],
      [-0.94, 0.125],
      [-0.94, LOW + 0.01],
    ],
    0.972,
    0.008,
  ),
);

// Two pipes on each side come out ahead of the rear wheel.
const GAS = new Vector3(-0.3, 1, 0.06).normalize();
const PIPE_ENDS = [-0.632, -0.728].map((x) => new Vector3(x, 0.918, 0.246));
{
  const alongs = stretch(doorSteps, PIPES);
  const { face, walls } = moved(flank(SILL), alongs, [0, 0.12, 0.4], 0, -0.1);
  body.both("gunmetal", ...walls);
  body.both("suit", face);
  for (const at of PIPE_ENDS) {
    const pipe = turned(
      [
        [0.034, -0.2],
        [0.037, -0.004],
        [0.035, 0],
        [0.031, -0.004],
        [0.029, -0.12],
        [0, -0.12],
      ],
      20,
    );
    pipe
      .applyQuaternion(
        new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), GAS),
      )
      .translate(at.x, at.y, at.z);
    body.both("metal", pipe);
  }
}

// The light bar.
{
  const on = flank(WAIST);
  const alongs = stretch(tailSteps, [BAR_START, TAIL]);
  const { face, walls } = moved(on, alongs, [...bar], 0, -0.035);
  body.both("carbon", ...walls.slice(0, 3));
  body.both("visor", face);
  const lamp = moved(
    on,
    [BAR_START + 0.02, ...alongs.slice(1)],
    [0.645, 0.735],
    -0.03,
    -0.008,
  );
  body.both("tail", lamp.face);
  body.both("gunmetal", ...lamp.walls.slice(0, 3));
}

// The vents behind the wheels and the grille, with fins in them.
{
  const on = flank(SILL);
  const inside = (places: Point2) => stretch(tailSteps, places);
  const outlet = moved(
    on,
    inside(OUTLET),
    stretch(panelUps[SILL] as number[], outletUp),
    0,
    -0.06,
  );
  body.both("carbon", ...outlet.walls);
  body.both("suit", outlet.face);
  const grille = moved(on, inside([GRILLE, TAIL]), [0.12, 0.4, 0.62], 0, -0.05);
  body.both("carbon", ...grille.walls.slice(0, 3));
  body.both("suit", grille.face);
  const fin = (alongs: number[], up: number, thick: number) =>
    leaf(
      (along, out) => lifted(on, mix(-0.055, -0.006, out))(along, up),
      alongs,
      [0, 1],
      thick,
    ).slice(0, 4);
  for (const up of [0.3, 0.48, 0.66]) {
    body.both("crimson", ...fin(inside(OUTLET), up, 0.007));
  }
  for (const up of [0.28, 0.45]) {
    body.both("carbon", ...fin(inside([GRILLE, TAIL]), up, 0.006));
  }
}
// Towing straps, one low in the nose and one in the tail.
body.add(
  "marking",
  box([0.1, 0.034, 0.012], [2.262, -0.38, 0.14]),
  box([0.09, 0.034, 0.012], [-2.255, -0.52, 0.345]),
);

// The floor, and the ramp behind it that lets the air out from under the car.
const RAMP_SIDE = 0.61;
const rampOn: Surface = (along, up) =>
  new Vector3(
    mix(-1.72, -2.24, along),
    up * RAMP_SIDE,
    0.09 + 0.225 * Math.max(along, 0) ** 1.5,
  );
const ramp = steps(10, 0, 1).map((along): Point2 => {
  const { x, z } = rampOn(along, 0);
  return [x, z];
});
const underside = (x0: number, x1: number, y: number) =>
  panel([x0, 0, 0.09], [x1, 0, 0.09], [x1, y, 0.09], [x0, y, 0.09]);
body.both(
  "carbon",
  underside(1.8, 1.76, 0.8),
  underside(1.76, 0.96, 0.48),
  underside(0.96, -0.96, 0.82),
  underside(-0.96, -1.72, 0.62),
);
body.both(
  "carbon",
  ...leaf(rampOn, steps(10, 0, 1), [0, 1], 0.008).slice(0, 4),
);
for (const y of [0.1, 0.27, 0.44, RAMP_SIDE]) {
  const isEnd = y === RAMP_SIDE;
  body.both(
    "carbon",
    plate(
      [
        ...ramp,
        [-2.295, isEnd ? 0.31 : 0.3],
        [-2.295, isEnd ? 0.19 : 0.22],
        [-2.05, isEnd ? 0.085 : 0.115],
        [-1.76, 0.082],
      ],
      y,
      0.007,
    ),
  );
}

// ------------------------------------------------------------------- the wing

const SPAN = 0.79;
const MAIN = { x: -2.06, z: 1.235, chord: 0.31, angle: 0.1 };
const FLAP = { x: -2.35, z: 1.292, chord: 0.125, angle: 0.52, camber: 0.05 };
body.add("carbon", ...wing(MAIN, -SPAN, SPAN), ...wing(FLAP, -SPAN, SPAN));
const END_PLATE: Point2[] = [
  [-2.02, 1.12],
  [-2.02, 1.27],
  [-2.13, 1.375],
  [-2.49, 1.375],
  [-2.49, 1.24],
  [-2.36, 1.09],
];
body.both("crimson", plate(END_PLATE, SPAN, 0.01));
for (const [from, to] of [
  [-2.15, -2.235],
  [-2.262, -2.29],
] as Point2[]) {
  body.both(
    "chalk",
    plate(
      [
        [from, 1.112],
        [to, 1.105],
        [to - 0.09, 1.372],
        [from - 0.09, 1.372],
      ],
      SPAN + 0.0055,
      0.002,
    ),
  );
}
body.both(
  "marking",
  rod([-2.13, SPAN, 1.375], [-2.49, SPAN, 1.375], 0.0065, 6),
  rod([-2.49, SPAN, 1.375], [-2.49, SPAN, 1.24], 0.0065, 6),
);
// It hangs from two necks that reach over it, so that the air under it is clean.
body.both(
  "carbon",
  plate(
    [
      [-1.88, 0.93],
      [-1.9, 1.09],
      [-1.955, 1.235],
      [-2.035, 1.31],
      [-2.13, 1.325],
      [-2.25, 1.29],
      [-2.25, 1.24],
      [-2.12, 1.25],
      [-2.13, 1.282],
      [-2.065, 1.27],
      [-2.01, 1.2],
      [-1.985, 1.09],
      [-2.05, 0.93],
    ],
    0.36,
    0.014,
  ),
);

// ----------------------------------------------------------------- the details

// Mirrors on thin arms.
body.both("crimson", pod([0.2, 1.0, 0.985], [0.062, 0.1, 0.05]));
body.both("visor", box([0.004, 0.146, 0.056], [0.137, 1.0, 0.985]));
body.both(
  "carbon",
  ...leaf(
    (along, up) =>
      new Vector3(
        mix(0.29, 0.2, along) - 0.05 * up,
        mix(0.77, 0.93, up),
        mix(0.905, 0.965, up),
      ),
    [0, 1],
    [0, 1],
    0.012,
  ),
);

// A dark strip and a wiper at the foot of the windscreen.
body.both(
  "carbon",
  skin(
    lifted(windscreen, 0.002),
    grid([0.004, 0.03, 0.055], steps(10, 0.05, 1)),
  ),
);
body.add(
  "gunmetal",
  tube(
    [
      [0.02, 0.86],
      [0.05, 0.8],
      [0.075, 0.36],
    ].map(([along = 0, up = 0]) => point(lifted(windscreen, 0.014)(along, up))),
    0.007,
    12,
    6,
  ),
);
// A hatch in the roof lets fresh air in, and there is an aerial behind it.
{
  const scoop: Surface = (along, up) =>
    roof(mix(0.1, 0.34, along), mix(0.8, 1, up)).add(
      new Vector3(0, 0, 0.034 * (1 - along) * ease(-0.1, 0.35, up) + 0.001),
    );
  body.both("carbon", skin(scoop, grid(steps(5, 0, 1), steps(5, 0, 1))));
  const lip = steps(5, 0, 1).map((up) => {
    const at = scoop(0, up);
    return [at, at.clone().setZ(at.z - 0.036)] as const;
  });
  body.both("visor", ribbon(lip, new Vector3(1, 0, 0)));
  const at = roof(0.8, 1);
  body.add(
    "carbon",
    rod([at.x, 0, at.z - 0.01], [at.x - 0.05, 0, at.z + 0.13], 0.003, 6),
  );
}

// Where the doors, the bonnet and the boot open.
{
  const ups = [0, 0.25, 0.5, 0.75, 1];
  for (const [x, lean] of [
    [0.4, -0.05],
    [-0.8, -0.1],
  ] as Point2[]) {
    for (const j of [SILL, WAIST, SHOULDER]) {
      const z = (up: number) =>
        crease(j, alongAt(x)).lerp(crease(j + 1, alongAt(x)), up).z;
      const places = ups
        .filter((up) => j > SILL || up > 0)
        .map((up): Point2 => [alongAt(x + lean * (z(up) - 0.2)), up]);
      body.both("visor", seam(flank(j), places));
    }
  }
  const low = steps(10, alongAt(0.4), alongAt(-0.8));
  body.both(
    "visor",
    seam(
      flank(SILL),
      low.map((a) => [a, 0.24]),
    ),
  );
  const front = alongAt(2.03);
  body.both(
    "visor",
    seam(bonnet, [
      ...steps(20, COWL - 0.005, front).map((a): Point2 => [a, 0.045]),
      ...steps(8, 0.12, 1).map((up): Point2 => [front, up]),
    ]),
  );
  const lid = alongAt(-1.93);
  body.both(
    "visor",
    seam(
      boot,
      steps(6, 0.09, 1).map((up) => [lid, up]),
    ),
  );
  body.both(
    "visor",
    seam(
      boot,
      steps(8, lid, alongAt(-2.2), TAIL - 0.55).map((a) => [a, 0.09]),
    ),
  );
}

// Latches for the doors, the line where the window slides open, and the filler for
// the fuel in the pillar on the left.
{
  const at = (x: number, z: number): Point2 => {
    const along = alongAt(x);
    return [along, upAt(WAIST, along, z)];
  };
  const latch = [-0.6, -0.72].map((x) => [at(x, 0.735), at(x, 0.77)]);
  body.both("visor", skin(lifted(flank(WAIST), 0.003), latch));
  const pull = [-0.62, -0.655].map((x) => [at(x, 0.742), at(x, 0.763)]);
  body.both("marking", skin(lifted(flank(WAIST), 0.006), pull));
  body.both(
    "gunmetal",
    seam(
      cabinSide,
      steps(4, WINDOW[1][0], WINDOW[1][1]).map((up) => [0.5, up]),
      0.012,
    ),
  );
  const cap: Placing = {
    out: new Vector3(0, 1, 0.5),
    at: (x, y) => lifted(cabinSide, 0.003)(0.895 + 0.019 * x, 0.3 + 0.11 * y),
  };
  const ring = arc(0, 0, 1, 0, 2 * Math.PI).filter((_, i) => i % 2 === 0);
  drawn.add("metal", stroke(ring.slice(0, -1), 0.3, cap, true));
  drawn.add("visor", dot(0, 0, 0.8, cap));
}

// ------------------------------------------------------------------- the paint

/** A slash across the doors, leaning back like the ones on the other cars. */
const slash = (from: number, to: number, colour: Colour, lift = 0.002) => {
  for (const j of [SILL, WAIST]) {
    // They overlap at the waist, where paint would show between them.
    const ups = j === SILL ? [0.27, 0.6, 1.02] : [-0.02, 0.25, 0.5, 0.75, 1];
    const rows = steps(8, 0, 1).map((share) =>
      ups.map((up): Point2 => {
        const z = mix(crease(j, 3).z, crease(j + 1, 3).z, up);
        return [alongAt(mix(from, to, share) - 0.35 * (z - 0.5)), up];
      }),
    );
    body.both(colour, skin(lifted(flank(j), lift), rows));
  }
};
slash(0.32, -0.24, "chalk");
slash(-0.3, -0.42, "chalk");
slash(-0.47, -0.51, "marking");

/** Drawing on the flank, reading from left to right on both sides. */
const onDoor = (
  side: number,
  x: number,
  z: number,
  size: number,
  lift = 0.004,
): Placing => ({
  out: new Vector3(0, side, 0),
  at(right, up) {
    const height = z + up * size;
    const place = flankAt(x - side * right * size, height, lift);
    return new Vector3(place.x, place.y * side, place.z);
  },
});
for (const side of [1, -1]) {
  const place = onDoor(side, 0.0, 0.53, 0.235);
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
    drawn.add("crimson", stroke(points, 0.155, place));
  }
}
// The name on the nose, between the lamps, and on the tail under the light bar.
for (const [end, z, wide] of [
  [1, 0.538, 0.36],
  [-1, 0.692, 0.4],
] as const) {
  const scale = wide / 679;
  logo(drawn, {
    out: new Vector3(end, 0, 0),
    at(x, y) {
      const off = (x - 340) * scale;
      const along = end > 0 ? Math.abs(off) : TAIL - Math.abs(off);
      const up = upAt(WAIST, along, z - (y + 60) * scale);
      return lifted(flank(WAIST), 0.003)(along, up).setY(end * off);
    },
  });
}

// ------------------------------------------------------------------ the wheels

function makeOwnWheel(): Part {
  return makeWheel(tyres, (wheel, { radius, face }) => {
    const lip = turned([
      [radius + 0.006, face - 0.05],
      [radius - 0.014, face - 0.03],
      [radius - 0.012, face + 0.004],
      [radius + 0.002, face + 0.012],
      [radius + 0.01, face + 0.004],
    ]);
    wheel.add("metal", lip);
    // Six spokes that fork on their way out to the rim.
    const place = (r: number, turn: number, y: number) =>
      new Vector3(r * Math.cos(turn), y, r * Math.sin(turn));
    const limb = (
      from: [number, number, number, number],
      to: [number, number, number, number],
    ) => {
      const on: Surface = (along, up) => {
        const [r, turn, y, wide] = from.map((value, i) =>
          mix(value, to[i] as number, along),
        ) as [number, number, number, number];
        return place(r, turn + (wide * (0.5 - up)) / r, y);
      };
      const { face: front, walls } = moved(on, [0, 1], [0, 1], -0.022, 0);
      wheel.add("gunmetal", front, ...walls);
    };
    for (let i = 0; i < 6; i++) {
      const turn = (i / 6) * 2 * Math.PI;
      limb([0.045, turn, 0.078, 0.052], [0.13, turn, face - 0.018, 0.036]);
      for (const fork of [-1, 1]) {
        limb(
          [0.122, turn + fork * 0.055, face - 0.02, 0.022],
          [radius - 0.008, turn + fork * 0.27, face - 0.006, 0.026],
        );
      }
    }
    wheel.add(
      "gunmetal",
      turned(
        [
          [0.062, 0.03],
          [0.06, 0.075],
          [0.052, 0.086],
          [0, 0.086],
        ],
        24,
      ),
    );
    // One big nut holds it on.
    wheel.add(
      "marking",
      turned(
        [
          [0.034, 0.08],
          [0.031, 0.112],
          [0.02, 0.116],
          [0.018, 0.1],
          [0, 0.1],
        ],
        6,
      ),
    );
  });
}

// ---------------------------------------------------------- the driver's place

const SEAT = 0.36;
const EYES: Point3 = [-0.54, SEAT, 1.09];
const COLUMN: Point3 = [-0.14, SEAT, 0.82];
const FLOOR = 0.13;

/** The inside of the door at `x`: under the windows, and at the floor. */
const doorTop = (x: number) =>
  crease(EDGE, alongAt(x)).add(new Vector3(0, -0.035, 0.004));
const BULKHEAD = -1.12;
const doorPlaces = steps(8, 0, 1);
const doorSide: Surface = (along, up) => {
  const x = mix(0.5, BULKHEAD, along);
  const { y, z } = doorTop(x);
  return new Vector3(x, mix(0.74, y, up), mix(FLOOR, z, up));
};
body.both(
  "carbon",
  skin(doorSide, grid(doorPlaces, [0, 1]), { isInside: true }),
);
body.add(
  "suit",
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
  facet(
    [1, 0, 0],
    [BULKHEAD, -0.78, FLOOR],
    [BULKHEAD, 0.78, FLOOR],
    [BULKHEAD, 0.6, 1.2],
    [BULKHEAD, -0.6, 1.2],
  ),
);

// The dash: a shelf under the windscreen and a face towards the driver.
const dash: Point2[] = [
  [0.3, 0.878],
  [0.17, 0.872],
  [0.145, 0.862],
  [0.14, 0.84],
  [0.17, 0.7],
  [0.21, 0.62],
  [0.49, 0.62],
];
const dashAt = (y: number): Vector3[] => [
  // Its front edge follows the foot of the windscreen.
  bonnet(COWL, 1 - Math.abs(y) / 0.76)
    .setY(y)
    .add(new Vector3(-0.01, 0, -0.012)),
  ...dash.map(([x, z]) => new Vector3(x, y, z)),
];
for (const i of dash.keys()) {
  const isUnderneath = i === dash.length - 1;
  body.add(
    "carbon",
    ribbon(
      steps(10, -0.755, 0, 0.755).map((y) => {
        const row = dashAt(y);
        return [row[i] as Vector3, row[i + 1] as Vector3];
      }),
      isUnderneath ? new Vector3(0, 0, -1) : new Vector3(-1, 0, 1),
    ),
  );
}
// The column, and a switch panel in the middle.
body.add(
  "gunmetal",
  rod(
    [COLUMN[0] + 0.035, SEAT, COLUMN[2] - 0.015],
    [0.2, SEAT, 0.7],
    0.024,
    12,
  ),
);
body.add("suit", box([0.02, 0.24, 0.13], [0.147, 0, 0.77], -0.2));
for (const [i, colour] of [
  "#e33b2e",
  "#e8e4d8",
  "#e8e4d8",
  "#2f9e54",
  "#e8b21e",
  "#3b7dd8",
  "#e8e4d8",
  "#e8e4d8",
].entries()) {
  const y = 0.084 - 0.056 * (i % 4);
  const z = i < 4 ? 0.8 : 0.748;
  // The panel leans back.
  const x = 0.136 + 0.2 * (z - 0.77);
  body.add(
    "switches",
    tinted(colour, box([0.018, 0.03, 0.03], [x, y, z], -0.2)),
  );
}
// The tunnel and the lever for the gears.
body.add(
  "carbon",
  box([1.55, 0.2, 0.2], [-0.32, 0, FLOOR + 0.1]),
  box([0.3, 0.13, 0.14], [-0.1, 0, FLOOR + 0.26]),
);
body.add("metal", rod([-0.1, 0.02, 0.44], [-0.16, 0.05, 0.74], 0.011, 10));
body.add("marking", ball([-0.163, 0.052, 0.755], [0.024, 0.024, 0.03], 14));

body.both("marking", box([0.13, 0.012, 0.02], [-0.12, 0.735, 0.7], -0.15));

// The roll cage.
const railIn = (along: number, inward: number): Point3 => {
  const { x, y, z } = roof(along, 0);
  return [x, y - inward, z - 0.035];
};
const HOOP = -0.86;
const pillar = [0, 0.33, 0.66, 1].map((share): Point3 => {
  const { x, y, z } = windscreen(share, 0);
  return [x - 0.05, y - 0.045, z - 0.03];
});
body.both(
  "gunmetal",
  tube(
    [
      [0.42, 0.7, FLOOR],
      ...pillar,
      railIn(0.3, 0.05),
      railIn(0.6, 0.05),
      railIn(0.83, 0.05),
    ],
    0.02,
    40,
    10,
  ),
  // Bars across the door.
  rod([0.42, 0.7, 0.62], [HOOP, 0.7, 0.3], 0.018, 10),
  rod([0.42, 0.7, 0.28], [HOOP, 0.7, 0.62], 0.018, 10),
);
body.add(
  "gunmetal",
  // Over the windscreen, and the hoop behind the seats.
  rod(
    [pillar[3]?.[0] ?? 0, 0.55, pillar[3]?.[2] ?? 0],
    [pillar[3]?.[0] ?? 0, -0.55, pillar[3]?.[2] ?? 0],
    0.02,
    10,
  ),
  tube(
    [
      [HOOP, -0.7, FLOOR],
      [HOOP, -0.69, 0.8],
      [HOOP, -0.55, 1.16],
      [HOOP, -0.4, 1.195],
      [HOOP, 0.4, 1.195],
      [HOOP, 0.55, 1.16],
      [HOOP, 0.69, 0.8],
      [HOOP, 0.7, FLOOR],
    ],
    0.02,
    40,
    10,
  ),
  rod([HOOP, 0.66, 0.95], [HOOP, -0.68, 0.25], 0.018, 10),
);
// A fire extinguisher where the other seat would be.
body.add("marking", rod([0.12, -0.42, 0.2], [-0.32, -0.42, 0.2], 0.065, 18));
body.add("metal", rod([0.12, -0.42, 0.2], [0.17, -0.42, 0.2], 0.025, 12));

/** For the driver, who is made in the middle of the car and moved over. */
const seat = new Onto((shape) => shape.translate(0, SEAT, 0));
seat.both(
  "carbon",
  plate(
    [
      [-0.16, 0.2],
      [-0.12, 0.36],
      [-0.42, 0.42],
      [-0.55, 0.62],
      [-0.6, 0.9],
      [-0.56, 1.0],
      [-0.56, 1.14],
      [-0.72, 1.16],
      [-0.8, 0.9],
      [-0.72, 0.2],
    ],
    0.235,
    0.02,
  ),
);
seat.add(
  "suit",
  box([0.6, 0.45, 0.06], [-0.42, 0, 0.21]),
  box([0.05, 0.45, 0.95], [-0.735, 0, 0.68], -0.1),
);
addHelmet(seat, [EYES[0] - 0.06, 0, EYES[2] - 0.02]);
const ELBOW: Point3 = [-0.39, 0.215, 0.71];
seat.add(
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
    0.08,
  ),
);
seat.both("crimson", ball([0.29, 0.11, 0.25], [0.075, 0.04, 0.05], 12));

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
  {
    column: COLUMN,
    lean: 0.42,
    eyes: EYES,
    elbow: [-0.39, 0.215, 0.71],
  },
  pipes,
);
