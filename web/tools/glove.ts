// What the driver wears. A hand has no flat sides to build from, so it is
// described by how far any point is from its bones, and then a skin is pulled over
// that. The bones are those of a left hand closed round the rim of the wheel.
//
// The rim runs along x, which is up. y is to the left and z towards the driver.
import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { MeshoptSimplifier } from "three/addons/libs/meshopt_simplifier.module.js";
import type { Part, Point3 } from "./build.ts";

type Field = (at: Vector3) => number;

const clamp = (value: number, low = 0, high = 1) =>
  Math.min(Math.max(value, low), high);
const ease = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** Joins two shapes with a fillet of about this size between them. */
function join(a: number, b: number, fillet: number): number {
  const near = Math.max(fillet - Math.abs(a - b), 0) / fillet;
  return Math.min(a, b) - (near * near * fillet) / 4;
}

type Joint = [...Point3, thick: number];

/** A row of bones, each with how thick the flesh is round its ends. */
function limb(...joints: Joint[]): Field {
  const ends = joints.map(([x, y, z, thick]) => ({
    at: new Vector3(x, y, z),
    thick,
  }));
  return (point) => {
    let nearest = 1;
    ends.slice(1).forEach((to, i) => {
      const from = ends[i] as (typeof ends)[number];
      const bone = to.at.clone().sub(from.at);
      const away = point.clone().sub(from.at);
      const along = clamp(away.dot(bone) / bone.lengthSq());
      const thick = from.thick + (to.thick - from.thick) * along;
      nearest = Math.min(
        nearest,
        away.addScaledVector(bone, -along).length() - thick,
      );
    });
    return nearest;
  };
}

/** Where each finger is along the rim, and its size next to the middle one. */
const FINGERS: [x: number, size: number][] = [
  [0.0305, 0.96],
  [0.0108, 1],
  [-0.0088, 0.97],
  [-0.0275, 0.86],
];

/** Everything about a hand whose arm goes off in this direction. */
function handTo(elbow: Vector3) {
  const wrist = elbow.clone().multiplyScalar(0.062);
  const fingers = FINGERS.map(([x, size]) =>
    limb(
      [x * 0.94, 0.0292, -0.001, 0.0109 * size],
      [x, 0.0138, -0.0275, 0.0101 * size],
      [x, -0.0122, -0.0268, 0.0094 * size],
      [x * 0.97, -0.0262, -0.0088, 0.0083 * size],
    ),
  );
  const palm = FINGERS.map(([x, size]) =>
    limb(
      [wrist.x + x * 0.55, wrist.y + 0.006, wrist.z - 0.004, 0.0135],
      [x * 0.8, 0.0318, 0.024, 0.0128 * size],
      [x * 0.94, 0.0292, -0.001, 0.0115 * size],
    ),
  );
  const thumb = limb(
    [wrist.x + 0.006, wrist.y - 0.004, wrist.z - 0.006, 0.0165],
    [0.012, 0.008, 0.0345, 0.0142],
    [0.03, -0.002, 0.029, 0.0116],
    [0.0475, -0.0085, 0.0252, 0.0108],
    [0.063, -0.0115, 0.0215, 0.0088],
  );
  const cuffEnd = elbow.clone().multiplyScalar(0.098);
  const cuff = limb(
    [wrist.x, wrist.y, wrist.z, 0.0265],
    [cuffEnd.x, cuffEnd.y, cuffEnd.z, 0.0315],
  );
  // Pads that guard the fingers where they stick out most.
  const pads = FINGERS.map(([x, size]) =>
    limb(
      [x * 0.97, 0.0318, -0.0125, 0.0066 * size],
      [x * 0.99, 0.0225, -0.0262, 0.006 * size],
    ),
  );
  const guard: Field = (at) => Math.min(...pads.map((pad) => pad(at)));
  const along: Field = (at) => at.dot(elbow);

  const skin: Field = (at) => {
    const closed = fingers.reduce((sum, one) => join(sum, one(at), 0.0016), 1);
    const back = palm.reduce((sum, one) => join(sum, one(at), 0.015), 1);
    let all = join(closed, back, 0.007);
    all = join(all, thumb(at), 0.009);
    all = join(all, cuff(at), 0.016);
    all = join(all, guard(at), 0.0022);
    // The strap goes round the wrist, and the end of the cuff is hemmed.
    const place = along(at);
    all -= 0.0016 * ease(0.0655, 0.067, place) * ease(0.0805, 0.079, place);
    all -= 0.0013 * ease(0.0955, 0.097, place);
    // Cut off square, with nothing inside, because a sleeve comes out there.
    return Math.max(all, place - 0.1005);
  };
  return { skin, guard, along };
}

/** Which way is straight out of a shape. */
function outOf(field: Field, at: Vector3): Vector3 {
  const step = 0.0004;
  const slope = (axis: Vector3) =>
    field(at.clone().addScaledVector(axis, step)) -
    field(at.clone().addScaledVector(axis, -step));
  return new Vector3(
    slope(new Vector3(1, 0, 0)),
    slope(new Vector3(0, 1, 0)),
    slope(new Vector3(0, 0, 1)),
  ).normalize();
}

type Triangle = [Vector3, Vector3, Vector3];

/**
 * Pulls a skin over a shape: a point in every little cube that its surface goes
 * through, joined to the points in the cubes next to it.
 */
function skinOver(field: Field, low: Vector3, high: Vector3, size: number) {
  const count = high.clone().sub(low).divideScalar(size).ceil().addScalar(1);
  const key = (x: number, y: number, z: number) =>
    (z * count.y + y) * count.x + x;
  const cornerAt = (x: number, y: number, z: number) =>
    new Vector3(x, y, z).multiplyScalar(size).add(low);
  const values = new Float32Array(count.x * count.y * count.z);
  for (let z = 0; z < count.z; z++) {
    for (let y = 0; y < count.y; y++) {
      for (let x = 0; x < count.x; x++) {
        values[key(x, y, z)] = field(cornerAt(x, y, z));
      }
    }
  }
  const valueAt = (x: number, y: number, z: number) =>
    values[key(x, y, z)] ?? 1;
  const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [
    i & 1,
    (i >> 1) & 1,
    i >> 2,
  ]) as Point3[];
  const points = new Map<number, Vector3>();
  for (let z = 0; z + 1 < count.z; z++) {
    for (let y = 0; y + 1 < count.y; y++) {
      for (let x = 0; x + 1 < count.x; x++) {
        const crossed: Vector3[] = [];
        CORNERS.forEach((a, i) => {
          for (const step of [1, 2, 4]) {
            const b = CORNERS[i | step];
            if (i & step || !b) continue;
            const from = valueAt(x + a[0], y + a[1], z + a[2]);
            const to = valueAt(x + b[0], y + b[1], z + b[2]);
            if (from < 0 === to < 0) continue;
            crossed.push(
              cornerAt(x + a[0], y + a[1], z + a[2]).lerp(
                cornerAt(x + b[0], y + b[1], z + b[2]),
                from / (from - to),
              ),
            );
          }
        });
        if (crossed.length === 0) continue;
        const point = crossed
          .reduce((sum, one) => sum.add(one), new Vector3())
          .divideScalar(crossed.length);
        // From the middle of the cube onto the surface itself.
        for (let i = 0; i < 2; i++) {
          point.addScaledVector(outOf(field, point), -field(point));
        }
        points.set(key(x, y, z), point);
      }
    }
  }
  const triangles: Triangle[] = [];
  const AXES: Point3[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let z = 1; z + 1 < count.z; z++) {
    for (let y = 1; y + 1 < count.y; y++) {
      for (let x = 1; x + 1 < count.x; x++) {
        AXES.forEach(([ax, ay, az], i) => {
          const here = valueAt(x, y, z) < 0;
          if (here === valueAt(x + ax, y + ay, z + az) < 0) return;
          const [ux, uy, uz] = AXES[(i + 1) % 3] as Point3;
          const [wx, wy, wz] = AXES[(i + 2) % 3] as Point3;
          const round = [
            key(x - ux - wx, y - uy - wy, z - uz - wz),
            key(x - wx, y - wy, z - wz),
            key(x, y, z),
            key(x - ux, y - uy, z - uz),
          ].map((place) => points.get(place));
          const [a, b, c, d] = here ? round : round.toReversed();
          if (a && b && c && d) triangles.push([a, b, c], [a, c, d]);
        });
      }
    }
  }
  return triangles;
}

/** Cuts a skin in two, along the line where a field is 0. */
function cut(triangles: Triangle[], field: Field): [Triangle[], Triangle[]] {
  const known = new Map<Vector3, number>();
  const at = (point: Vector3) => {
    const value = known.get(point) ?? field(point);
    known.set(point, value);
    return value;
  };
  const between = new Map<string, Vector3>();
  const names = new Map<Vector3, number>();
  const nameOf = (point: Vector3) => {
    if (!names.has(point)) names.set(point, names.size);
    return names.get(point) as number;
  };
  /** The same point for both triangles on an edge, so that no crack opens. */
  const middle = (a: Vector3, b: Vector3) => {
    const [first, last] = nameOf(a) < nameOf(b) ? [a, b] : [b, a];
    const name = `${nameOf(first)} ${nameOf(last)}`;
    const before = between.get(name);
    if (before) return before;
    const share = at(first) / (at(first) - at(last));
    const point = first.clone().lerp(last, share);
    known.set(point, 0);
    between.set(name, point);
    return point;
  };
  const [inside, outside]: Triangle[][] = [[], []];
  for (const triangle of triangles) {
    const isIn = triangle.map((point) => at(point) < 0);
    const count = isIn.filter(Boolean).length;
    if (count === 0) outside?.push(triangle);
    else if (count === 3) inside?.push(triangle);
    else {
      // The corner that is on its own side, and the two after it.
      const alone = isIn.indexOf(count === 1);
      const [a, b, c] = [0, 1, 2].map(
        (i) => triangle[(alone + i) % 3],
      ) as Triangle;
      const [ab, ac] = [middle(a, b), middle(a, c)];
      const [one, two] = count === 1 ? [inside, outside] : [outside, inside];
      one?.push([a, ab, ac]);
      two?.push([ab, b, c], [ab, c, ac]);
    }
  }
  return [inside ?? [], outside ?? []];
}

/** Makes a shape of a skin, with fewer triangles where it hardly bends. */
function thinned(triangles: Triangle[], share: number, field: Field) {
  const places = new Map<Vector3, number>();
  const index = triangles.flat().map((point) => {
    if (!places.has(point)) places.set(point, places.size);
    return places.get(point) as number;
  });
  const points = [...places.keys()];
  const [fewer] = MeshoptSimplifier.simplify(
    new Uint32Array(index),
    new Float32Array(points.flatMap((point) => point.toArray())),
    3,
    3 * Math.round(triangles.length * share),
    0.05,
    ["LockBorder"],
  );
  const kept = new Map<number, number>();
  const order = Array.from(fewer, (i) => {
    if (!kept.has(i)) kept.set(i, kept.size);
    return kept.get(i) as number;
  });
  const used = [...kept.keys()].map((i) => points[i] as Vector3);
  const shape = new BufferGeometry();
  const set = (name: string, values: Vector3[]) =>
    shape.setAttribute(
      name,
      new Float32BufferAttribute(
        values.flatMap((value) => value.toArray()),
        3,
      ),
    );
  set("position", used);
  set(
    "normal",
    used.map((point) => outOf(field, point)),
  );
  return shape.setIndex(order);
}

/**
 * A racing suit over a body with these limbs. Each is given for the left side, or
 * for the middle, and is mirrored if it is off to the left. `share` is how many of
 * the triangles to keep, which can be few where most of it is out of sight.
 */
export async function suitOver(
  limbs: Joint[][],
  share = 0.3,
): Promise<BufferGeometry> {
  await MeshoptSimplifier.ready;
  const both = limbs.flatMap((joints) => [
    joints,
    ...(joints.some(([, y]) => y > 0)
      ? [joints.map(([x, y, z, thick]): Joint => [x, -y, z, thick])]
      : []),
  ]);
  const bones = both.map((joints) => limb(...joints));
  const skin: Field = (at) => {
    const flesh = bones.reduce((sum, one) => join(sum, one(at), 0.045), 1);
    // Cloth hangs in folds, mostly across the body.
    const fold = Math.sin(at.z * 74 + 2.2 * Math.sin(at.y * 17) + at.x * 31);
    return flesh - 0.0022 * fold;
  };
  const [low, high] = [new Vector3(9, 9, 9), new Vector3(-9, -9, -9)];
  for (const [x, y, z, thick] of both.flat()) {
    low.min(new Vector3(x, y, z).subScalar(thick + 0.02));
    high.max(new Vector3(x, y, z).addScalar(thick + 0.02));
  }
  return thinned(skinOver(skin, low, high, 0.0125), share, skin);
}

/** A left glove, for an arm that comes from this direction. */
export async function addGlove(
  glove: Part,
  elbow: Vector3,
  onSide: (shape: BufferGeometry) => BufferGeometry,
) {
  await MeshoptSimplifier.ready;
  const { skin, guard, along } = handTo(elbow);
  const far = elbow.clone().multiplyScalar(0.105);
  const reach = 0.045;
  const all = skinOver(
    skin,
    new Vector3(-0.06, -0.055, -0.05).min(far.clone().subScalar(reach)),
    new Vector3(0.082, 0.06, 0.055).max(far.clone().addScalar(reach)),
    0.0025,
  );
  // What touches the rim is suede, and so is the strap.
  const suede: Field = (at) => {
    const out = outOf(skin, at);
    const fromRim = new Vector3(0, at.y, at.z).normalize();
    const place = along(at);
    const grips = out.dot(fromRim) + 0.05 + 3 * ease(0.03, 0.055, place);
    const strap = Math.abs(place - 0.073) - 0.0068;
    return Math.min(grips, strap * 60);
  };
  const [pads, rest] = cut(all, (at) => guard(at) - 0.0006);
  const [dark, bright] = cut(rest, suede);
  for (const [colour, skinPart, share] of [
    ["crimson", bright, 0.19],
    ["suit", dark, 0.1],
    ["chalk", pads, 0.2],
  ] as const) {
    if (skinPart.length > 0) {
      glove.add(colour, onSide(thinned(skinPart, share, skin)));
    }
  }
}

/**
 * A sleeve along z from the elbow at 0 to where the glove goes over it. Cloth
 * gathers into folds near both ends.
 */
export function sleeve(length: number, radius: number): BufferGeometry {
  const [around, steps] = [24, 24];
  const [corners, index]: number[][] = [[], []];
  for (let i = 0; i <= steps; i++) {
    const share = i / steps;
    // The end goes into the glove, so it is thinner and smooth there.
    const tucked = ease(0.84, 0.93, share);
    // Wider at the elbow, and closed there.
    const wide =
      radius *
      (1.24 - 0.42 * ease(0, 1, share)) *
      Math.sqrt(ease(-0.14, 0.1, share));
    for (let k = 0; k < around; k++) {
      const turn = (k / around) * 2 * Math.PI;
      const slant = share * 21 + 1.3 * Math.sin(turn + 0.6);
      const folds =
        (0.35 + 0.65 * Math.abs(share - 0.45) * 2) *
        (Math.sin(slant) * (0.6 + 0.4 * Math.sin(2 * turn + share * 9)) +
          0.35 * Math.sin(slant * 2.3 + 2 * turn));
      const out = wide * (1 - 0.2 * tucked) + 0.0021 * folds * (1 - tucked);
      corners?.push(
        out * Math.cos(turn),
        out * Math.sin(turn),
        length * share + 0.0012 * folds,
      );
      if (i === steps) continue;
      const [a, b] = [i * around + k, i * around + ((k + 1) % around)];
      index?.push(a, b, a + around, b, b + around, a + around);
    }
  }
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(corners ?? [], 3));
  shape.setIndex(index ?? []);
  shape.computeVertexNormals();
  return shape;
}
