// Builds the game's own car and writes it to assets/cars/outlap-one.glb.
// Run it with `npm run car`.
//
// The car is an original design. Like the physics, it is measured in metres with
// x forward, y left and z up, with 0, 0, 0 on the ground halfway between the
// axles. It is turned to glTF's axes (z forward, y up) as it is written out.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Path,
  Quaternion,
  Shape,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import {
  mergeGeometries,
  mergeVertices,
} from "three/addons/utils/BufferGeometryUtils.js";
import reference from "../../cars/reference-ev.json" with { type: "json" };

const { wheelbase, track_front, track_rear } = reference.chassis;
const TYRE = reference.tyres;
const FRONT = wheelbase / 2;
const REAR = -wheelbase / 2;

type Point3 = [x: number, y: number, z: number];
type Point2 = [number, number];

// ---------------------------------------------------------------- materials

const material = (color: number, roughness: number, metalness = 0) =>
  new MeshStandardMaterial({ color, roughness, metalness });

const MATERIALS = {
  crimson: material(0x8f0a1f, 0.3, 0.15),
  carbon: material(0x131518, 0.42, 0.25),
  chalk: material(0xf3f1ea, 0.45),
  marking: material(0xffc21a, 0.45),
  rubber: material(0x16171a, 0.88),
  metal: material(0xaab0b6, 0.32, 0.85),
  gunmetal: material(0x3a3e44, 0.38, 0.8),
  suit: material(0x24272c, 0.9),
  visor: material(0x08090b, 0.08, 0.5),
};
type Colour = keyof typeof MATERIALS;

/** A part of the car that moves on its own. */
class Part {
  readonly #shapes = new Map<Colour, BufferGeometry[]>();

  add(colour: Colour, ...shapes: BufferGeometry[]) {
    const list = this.#shapes.get(colour) ?? [];
    list.push(...shapes);
    this.#shapes.set(colour, list);
    return this;
  }

  /** Adds the same shape on both sides of the car. */
  both(colour: Colour, ...shapes: BufferGeometry[]) {
    return this.add(colour, ...shapes, ...shapes.map(mirrored));
  }

  /** One mesh for each colour, which is one draw call each. */
  build(name: string, toGltf: Matrix4): Group {
    const group = new Group();
    group.name = name;
    for (const [colour, shapes] of this.#shapes) {
      const plain = shapes.map((shape) => {
        const copy = shape.index ? shape.toNonIndexed() : shape.clone();
        for (const extra of ["uv", "color"]) copy.deleteAttribute(extra);
        return copy;
      });
      const merged = mergeVertices(mergeGeometries(plain), 1e-5);
      merged.applyMatrix4(toGltf);
      const mesh = new Mesh(merged, MATERIALS[colour]);
      mesh.name = `${name}_${colour}`;
      MATERIALS[colour].name = colour;
      group.add(mesh);
    }
    return group;
  }
}

// ------------------------------------------------------------------- shapes

const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const v = ([x, y, z]: Point3) => new Vector3(x, y, z);

/** The same shape on the other side of the car. */
function mirrored(shape: BufferGeometry): BufferGeometry {
  const copy = shape.index ? shape.toNonIndexed() : shape.clone();
  copy.applyMatrix4(new Matrix4().makeScale(1, -1, 1));
  // Mirroring turns every triangle inside out, so each is wound back again.
  for (const attribute of Object.values(copy.attributes)) {
    const { array, itemSize } = attribute as BufferAttribute;
    for (let i = 0; i < array.length; i += 3 * itemSize) {
      for (let k = 0; k < itemSize; k++) {
        const [b, c] = [i + itemSize + k, i + 2 * itemSize + k];
        [array[b], array[c]] = [array[c] as number, array[b] as number];
      }
    }
  }
  return copy;
}

/**
 * A sheet through rows of points. It is smooth both ways, so a crease is made by
 * starting another sheet. `flip` turns it over.
 */
function sheet(rows: Vector3[][], flip = false): BufferGeometry {
  const across = rows[0]?.length ?? 0;
  const positions = rows.flat().flatMap(({ x, y, z }) => [x, y, z]);
  const triangles: number[] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let j = 0; j + 1 < across; j++) {
      const a = i * across + j;
      const [b, c, d] = [a + 1, a + across, a + across + 1];
      triangles.push(...(flip ? [a, b, c, c, b, d] : [a, c, b, b, c, d]));
    }
  }
  const shape = new BufferGeometry();
  shape.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  shape.setIndex(triangles);
  shape.computeVertexNormals();
  return shape;
}

/** A flat many-sided panel. The points go round it, anticlockwise from outside. */
function panel(...points: Point3[]): BufferGeometry {
  const [first, ...rest] = points.map(v) as [Vector3, ...Vector3[]];
  const flat = rest
    .slice(0, -1)
    .flatMap((point, i) => [first, point, rest[i + 1] as Vector3]);
  const shape = new BufferGeometry().setFromPoints(flat);
  shape.computeVertexNormals();
  return shape;
}

/** A straight round bar. */
function rod(from: Point3, to: Point3, radius: number, sides = 8) {
  const [a, b] = [v(from), v(to)];
  const along = b.clone().sub(a);
  const shape = new CylinderGeometry(radius, radius, along.length(), sides);
  const turn = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    along.clone().normalize(),
  );
  const middle = a.add(b).multiplyScalar(0.5);
  return shape.applyMatrix4(
    new Matrix4().compose(middle, turn, new Vector3(1, 1, 1)),
  );
}

/** A bent round bar. */
const tube = (points: Point3[], radius: number, steps = 40, sides = 8) =>
  new TubeGeometry(
    new CatmullRomCurve3(points.map(v), false, "centripetal"),
    steps,
    radius,
    sides,
  );

/** A plate seen from the side, `thickness` thick and centred on `y`. */
function plate(
  outline: Point2[],
  y: number,
  thickness: number,
  holes: Point2[][] = [],
): BufferGeometry {
  const toVectors = (points: Point2[]) =>
    points.map(([x, z]) => new Vector2(x, z));
  const shape = new Shape(toVectors(outline));
  shape.holes.push(...holes.map((hole) => new Path(toVectors(hole))));
  const solid = new ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
  });
  // Drawn in x and z, and pushed out along y.
  return solid.rotateX(Math.PI / 2).translate(0, y + thickness / 2, 0);
}

/** A box with its middle at `at`, pitched nose up by `pitch`. */
function box(size: Point3, at: Point3, pitch = 0): BufferGeometry {
  const [length, width, height] = size;
  const [x, z] = [length / 2, height / 2];
  return plate(
    [
      [-x, -z],
      [x, -z],
      [x, z],
      [-x, z],
    ],
    0,
    width,
  )
    .rotateY(-pitch)
    .translate(...at);
}

/** A wing that pushes down, from `inner` to `outer` along y. */
function wing(
  {
    x,
    z,
    chord,
    angle,
    camber = 0.09,
  }: { x: number; z: number; chord: number; angle: number; camber?: number },
  inner: number,
  outer: number,
): BufferGeometry[] {
  const steps = 14;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  /** `s` runs from the front edge to the back, `side` is 1 on top. */
  const at = (s: number, side: number): Point2 => {
    const thickness =
      0.6 *
      (0.2969 * Math.sqrt(s) -
        0.126 * s -
        0.3516 * s ** 2 +
        0.2843 * s ** 3 -
        0.1036 * s ** 4);
    const bend = -camber * 4 * s * (1 - s);
    const [back, up] = [s * chord, (bend + side * thickness) * chord];
    return [x - back * cos + up * sin, z + back * sin + up * cos];
  };
  // Closer together near the front edge, where it curves most.
  const shares = Array.from({ length: steps + 1 }, (_, i) => (i / steps) ** 2);
  const ring = [
    ...shares.toReversed().map((s) => at(s, 1)),
    ...shares.slice(1).map((s) => at(s, -1)),
  ];
  const row = (y: number) => ring.map(([px, pz]) => new Vector3(px, y, pz));
  const cap = (y: number) => plate(ring, y, 0.001);
  return [
    sheet([row(inner), row(outer)], outer > inner),
    cap(inner),
    cap(outer),
  ];
}

// --------------------------------------------------------------- body panels

/** Smooth in between the given values, and never past them. */
function smooth(xs: number[], ys: number[], x: number): number {
  const last = xs.length - 1;
  let i = xs.findIndex((edge) => x <= edge) - 1;
  if (i < 0) i = x <= (xs[0] as number) ? 0 : last - 1;
  const slope = (k: number) =>
    ((ys[k + 1] as number) - (ys[k] as number)) /
    ((xs[k + 1] as number) - (xs[k] as number));
  const tangent = (k: number) => {
    if (k === 0) return slope(0);
    if (k === last) return slope(last - 1);
    const [before, after] = [slope(k - 1), slope(k)];
    // The harmonic mean keeps it from overshooting.
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  const [x0, x1] = [xs[i] as number, xs[i + 1] as number];
  const h = x1 - x0;
  const t = Math.min(Math.max((x - x0) / h, 0), 1);
  return (
    (ys[i] as number) * (1 + 2 * t) * (1 - t) ** 2 +
    tangent(i) * h * t * (1 - t) ** 2 +
    (ys[i + 1] as number) * t ** 2 * (3 - 2 * t) +
    tangent(i + 1) * h * t ** 2 * (t - 1)
  );
}

/** Half of the car's outline at one place along it, from the bottom up. */
interface Section {
  x: number;
  points: Point2[];
}

/** Panels stretched along the car, with a crease wherever two of them meet. */
class Hull {
  readonly #xs: number[];
  readonly #sections: Section[];

  constructor(sections: Section[]) {
    this.#sections = sections.toSorted((a, b) => a.x - b.x);
    this.#xs = this.#sections.map(({ x }) => x);
  }

  get from(): number {
    return this.#xs[0] as number;
  }

  get to(): number {
    return this.#xs.at(-1) as number;
  }

  /** Where crease number `index` is at `x`. */
  crease(index: number, x: number): Vector3 {
    const along = (axis: 0 | 1) =>
      smooth(
        this.#xs,
        this.#sections.map(({ points }) => points[index]?.[axis] ?? 0),
        x,
      );
    return new Vector3(x, along(0), along(1));
  }

  /** A point on a panel, `up` of the way from its lower crease, 0 to 1. */
  on(index: number, x: number, up: number): Vector3 {
    return this.crease(index, x).lerp(this.crease(index + 1, x), up);
  }

  panel(index: number, steps = 36): BufferGeometry {
    const rows = Array.from({ length: steps + 1 }, (_, i) => {
      const x = mix(this.to, this.from, i / steps);
      return [0, 0.5, 1].map((up) => this.on(index, x, up));
    });
    return sheet(rows);
  }

  /** Closes an end. `facing` is 1 for the front and -1 for the back. */
  end(x: number, facing: 1 | -1, count: number): BufferGeometry {
    const ring = Array.from({ length: count }, (_, i) => this.crease(i, x));
    const middle = new Vector3(
      x,
      0,
      mix(ring[0]?.z ?? 0, ring.at(-1)?.z ?? 0, 0.5),
    );
    const corners = ring
      .slice(1)
      .flatMap((point, i) =>
        facing > 0
          ? [middle, ring[i] as Vector3, point]
          : [middle, point, ring[i] as Vector3],
      );
    const shape = new BufferGeometry().setFromPoints(corners);
    shape.computeVertexNormals();
    return shape;
  }

  /**
   * Paint on a panel: a stripe between two places along the car, leaning by
   * `lean` metres from its lower edge to its upper one.
   */
  stripe(
    index: number,
    [from, to]: Point2,
    { lean = 0, low = 0, high = 1, lift = 0.0025 } = {},
  ): BufferGeometry {
    const rows = Array.from({ length: 13 }, (_, i) =>
      Array.from({ length: 7 }, (_, j) => {
        const up = mix(low, high, j / 6);
        const x = mix(from, to, i / 12) + lean * up;
        return this.#lifted(index, x, up, lift);
      }),
    );
    return sheet(rows, from < to);
  }

  /** Just off the panel, so that paint shows on top of it. */
  #lifted(index: number, x: number, up: number, lift: number): Vector3 {
    const at = this.on(index, x, up);
    const along = this.on(index, x + 0.01, up).sub(
      this.on(index, x - 0.01, up),
    );
    const across = this.crease(index + 1, x).sub(this.crease(index, x));
    const out = across.cross(along).normalize();
    return at.add(out.multiplyScalar(lift));
  }

  /** The panel as a flat page, for drawing on. */
  page(index: number, lift = 0.003) {
    return (x: number, up: number) => this.#lifted(index, x, up, lift);
  }
}

// --------------------------------------------------------------------- logo

/** Puts a place in a drawing, in its own units, somewhere on the car. */
interface Placing {
  at(x: number, y: number): Vector3;
  /** Roughly the direction it is seen from. */
  out: Vector3;
}

/** Turns a sheet over if it doesn't face this way. */
function facing(shape: BufferGeometry, out: Vector3): BufferGeometry {
  const flat = shape.toNonIndexed();
  const corner = (i: number) =>
    new Vector3().fromBufferAttribute(
      flat.attributes.position as BufferAttribute,
      i,
    );
  const total = new Vector3();
  for (let i = 0; i < (flat.attributes.position?.count ?? 0); i += 3) {
    const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
    total.add(b.sub(a).cross(c.sub(a)));
  }
  if (total.dot(out) >= 0) return shape;
  // Mirrored twice, once to turn it over and once to put it back.
  return mirrored(shape).applyMatrix4(new Matrix4().makeScale(1, -1, 1));
}

/** A line of the logo as a flat ribbon with sharp corners. */
function stroke(
  points: Point2[],
  width: number,
  place: Placing,
  isClosed = false,
) {
  const count = points.length;
  const at = (i: number) =>
    points[
      isClosed ? (i + count) % count : Math.min(Math.max(i, 0), count - 1)
    ] as Point2;
  const rows = Array.from({ length: isClosed ? count + 1 : count }, (_, i) => {
    const [before, here, after] = [at(i - 1), at(i), at(i + 1)];
    const direction = (a: Point2, b: Point2) => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / length, (b[1] - a[1]) / length] as Point2;
    };
    const into =
      before === here ? direction(here, after) : direction(before, here);
    const out = after === here ? into : direction(here, after);
    const normal: Point2 = [-(into[1] + out[1]), into[0] + out[0]];
    const size = Math.hypot(...normal) || 1;
    // Longer at a corner, so that the ribbon keeps its width round it.
    const reach =
      width /
      2 /
      Math.max((-normal[0] * into[1] + normal[1] * into[0]) / size, 0.4);
    const [nx, ny] = [(normal[0] / size) * reach, (normal[1] / size) * reach];
    return [
      place.at(here[0] - nx, here[1] - ny),
      place.at(here[0] + nx, here[1] + ny),
    ];
  });
  return facing(sheet(rows), place.out);
}

const arc = (
  cx: number,
  cy: number,
  radius: number,
  from: number,
  to: number,
) =>
  Array.from({ length: 33 }, (_, i) => {
    const angle = mix(from, to, i / 32);
    return [
      cx + radius * Math.cos(angle),
      cy + radius * Math.sin(angle),
    ] as Point2;
  });

/** A filled circle. */
const dot = (cx: number, cy: number, radius: number, place: Placing) =>
  stroke(
    arc(cx, cy, radius / 2, 0, 2 * Math.PI).slice(0, -1),
    radius,
    place,
    true,
  );

/** Reads the few path commands the logo uses: M, H, V, Q, L and Z. */
function readPath(path: string): Point2[][] {
  const lines: Point2[][] = [];
  for (const [, command = "", rest = ""] of path.matchAll(
    /([MHVQLZ])([^MHVQLZ]*)/g,
  )) {
    const numbers = (rest.match(/-?[\d.]+/g) ?? []).map(Number);
    const line = lines.at(-1) ?? [];
    const last = line.at(-1) ?? [0, 0];
    const [a = 0, b = 0, c = 0, d = 0] = numbers;
    if (command === "M") lines.push([[a, b]]);
    if (command === "L") {
      for (let i = 0; i < numbers.length; i += 2) {
        line.push([numbers[i] as number, numbers[i + 1] as number]);
      }
    }
    if (command === "H") line.push([a, last[1]]);
    if (command === "V") line.push([last[0], a]);
    if (command === "Q") {
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const along = (p: number, q: number, r: number) =>
          (1 - t) ** 2 * p + 2 * t * (1 - t) * q + t ** 2 * r;
        line.push([along(last[0], a, c), along(last[1], b, d)]);
      }
    }
  }
  return lines;
}

/** The same line with points no further apart than this, to follow a curve. */
const closely = (line: Point2[], gap: number): Point2[] =>
  line.flatMap((point, i) => {
    const next = line[i + 1];
    if (!next) return [point];
    const count = Math.ceil(
      Math.hypot(next[0] - point[0], next[1] - point[1]) / gap,
    );
    return Array.from({ length: count }, (_, k) => [
      mix(point[0], next[0], k / count),
      mix(point[1], next[1], k / count),
    ]) as Point2[];
  });

/** The Outlap logo from assets/brand, as shapes. It is 679 by 220. */
function logo(part: Part, place: Placing) {
  const svg = readFileSync(
    new URL("../../assets/brand/outlap-small-dark.svg", import.meta.url),
    "utf8",
  );
  const number = (tag: string, name: string) =>
    Number(new RegExp(` ${name}="([-\\d.]+)"`).exec(tag)?.[1] ?? 0);
  for (const [tag] of svg.matchAll(/<circle [^>]*>/g)) {
    const [cx, cy, r] = [
      number(tag, "cx"),
      number(tag, "cy"),
      number(tag, "r"),
    ];
    const width = number(tag, "stroke-width");
    if (width > 0) {
      const ring = arc(cx, cy, r, 0, 2 * Math.PI).slice(0, -1);
      part.add("chalk", stroke(ring, width, place, true));
    } else {
      part.add("marking", dot(cx, cy, r, place));
    }
  }
  // The letters lean over by 10 degrees.
  const lean = Math.tan((-10 * Math.PI) / 180);
  const letters = /<g transform="skewX[^>]*>(.*?)<\/g>/s.exec(svg)?.[1] ?? "";
  for (const [, path = ""] of letters.matchAll(/ d="([^"]+)"/g)) {
    for (const line of readPath(path)) {
      part.add(
        "chalk",
        stroke(closely(line, 12), 25, {
          at: (x, y) => place.at(x + lean * y, y),
          out: place.out,
        }),
      );
    }
  }
  const stem = /<\/g><path d="([^"]+)"/.exec(svg)?.[1] ?? "";
  for (const [a, b, c, d] of readPath(stem) as [
    Point2,
    Point2,
    Point2,
    Point2,
  ][]) {
    const middle = (p: Point2, q: Point2): Point2 => [
      (p[0] + q[0]) / 2,
      (p[1] + q[1]) / 2,
    ];
    part.add(
      "chalk",
      stroke(closely([middle(a, b), middle(c, d)], 12), 23.76, place),
    );
  }
}

// ----------------------------------------------------------------- the body

const body = new Part();

/** Creases of the tub: keel, floor edge, waist, shoulder, top edge and spine. */
const tubSection = (
  x: number,
  floor: Point2,
  waist: Point2,
  shoulder: Point2,
  top: Point2,
  spine: number,
): Section => ({
  x,
  points: [[0, floor[1]], floor, waist, shoulder, top, [0, spine]],
});

const nose = new Hull([
  tubSection(
    1.49,
    [0.03, 0.185],
    [0.05, 0.2],
    [0.05, 0.215],
    [0.034, 0.228],
    0.232,
  ),
  tubSection(
    1.46,
    [0.052, 0.165],
    [0.082, 0.195],
    [0.08, 0.228],
    [0.055, 0.25],
    0.256,
  ),
  tubSection(
    1.3,
    [0.085, 0.125],
    [0.128, 0.19],
    [0.122, 0.27],
    [0.082, 0.315],
    0.325,
  ),
  tubSection(
    1.05,
    [0.12, 0.095],
    [0.168, 0.2],
    [0.158, 0.335],
    [0.108, 0.395],
    0.41,
  ),
  tubSection(
    0.775,
    [0.15, 0.08],
    [0.2, 0.215],
    [0.188, 0.395],
    [0.132, 0.465],
    0.482,
  ),
  tubSection(
    0.5,
    [0.17, 0.07],
    [0.24, 0.225],
    [0.226, 0.45],
    [0.16, 0.54],
    0.56,
  ),
  tubSection(
    0.3,
    [0.18, 0.065],
    [0.275, 0.235],
    [0.262, 0.485],
    [0.195, 0.595],
    0.622,
  ),
]);
const cockpit = new Hull([
  tubSection(
    0.3,
    [0.18, 0.065],
    [0.275, 0.235],
    [0.262, 0.485],
    [0.195, 0.595],
    0.622,
  ),
  tubSection(
    0.05,
    [0.19, 0.06],
    [0.3, 0.245],
    [0.292, 0.47],
    [0.232, 0.55],
    0.55,
  ),
  tubSection(
    -0.2,
    [0.19, 0.06],
    [0.305, 0.25],
    [0.3, 0.46],
    [0.248, 0.525],
    0.525,
  ),
  tubSection(
    -0.38,
    [0.185, 0.06],
    [0.285, 0.25],
    [0.275, 0.46],
    [0.225, 0.53],
    0.53,
  ),
]);
const tail = new Hull([
  tubSection(
    -0.38,
    [0.185, 0.06],
    [0.285, 0.25],
    [0.275, 0.46],
    [0.165, 0.6],
    0.64,
  ),
  tubSection(
    -0.55,
    [0.17, 0.075],
    [0.235, 0.24],
    [0.222, 0.42],
    [0.13, 0.545],
    0.585,
  ),
  tubSection(
    -0.775,
    [0.145, 0.11],
    [0.18, 0.23],
    [0.165, 0.365],
    [0.095, 0.46],
    0.49,
  ),
  tubSection(
    -0.98,
    [0.1, 0.17],
    [0.12, 0.235],
    [0.108, 0.31],
    [0.062, 0.365],
    0.38,
  ),
]);

const [KEEL, SILL, SIDE, SHOULDER, DECK] = [0, 1, 2, 3, 4];
for (const hull of [nose, cockpit, tail]) {
  body.both("carbon", hull.panel(KEEL), hull.panel(SILL));
  body.both("crimson", hull.panel(SIDE), hull.panel(SHOULDER));
  if (hull !== cockpit) body.both("crimson", hull.panel(DECK));
}
body.both("crimson", nose.end(nose.to, 1, 6));
body.both("carbon", tail.end(tail.from, -1, 6));

// Inside the cockpit.
const rim = (x: number, inward: number, z?: number) => {
  const edge = cockpit.crease(4, x);
  return new Vector3(x, edge.y - inward, z ?? edge.z);
};
const cockpitRows = Array.from({ length: 19 }, (_, i) =>
  mix(0.3, -0.38, i / 18),
);
body.both(
  "suit",
  sheet(cockpitRows.map((x) => [rim(x, 0.012), rim(x, 0.03, 0.2)])),
  sheet(cockpitRows.map((x) => [rim(x, 0.03, 0.2), new Vector3(x, 0, 0.18)])),
);
body.both(
  "carbon",
  tube(
    cockpitRows.map((x) => rim(x, 0.004).toArray() as Point3),
    0.011,
  ),
);
const dash = nose.crease(4, 0.3);
body.add(
  "carbon",
  panel(
    [0.297, dash.y, 0.2],
    [0.297, -dash.y, 0.2],
    [0.297, -dash.y, dash.z],
    [0.297, 0, 0.622],
    [0.297, dash.y, dash.z],
  ),
  tube(
    [
      [0.3, -0.197, 0.592],
      [0.3, -0.1, 0.612],
      [0.3, 0, 0.624],
      [0.3, 0.1, 0.612],
      [0.3, 0.197, 0.592],
    ],
    0.013,
  ),
);

// Paint: slashes that lean back, and a spear down the middle of the nose.
for (const [from, to] of [
  [1.0, 0.86],
  [0.82, 0.76],
  [0.72, 0.69],
] as Point2[]) {
  body.both("chalk", nose.stripe(SIDE, [from, to], { lean: -0.12 }));
}
body.both(
  "chalk",
  sheet(
    Array.from({ length: 25 }, (_, i) => {
      const x = mix(1.44, 0.98, i / 24);
      const on = nose.page(DECK);
      const wide = mix(0.12, 0.62, i / 24);
      const spine = on(x, 1);
      // Both halves reach the middle, so that no gap shows between them.
      return [on(x, 1 - wide), new Vector3(spine.x, 0, spine.z)];
    }),
  ),
);

// The ring from the logo, where a race number would go. It lies across the spine.
const onDeck = (lift: number): Placing => ({
  out: new Vector3(0, 0, 1),
  at(x, y) {
    const [ahead, left] = [0.6 - y * 0.062, x * 0.062];
    const half = nose.crease(4, ahead).y;
    const place = nose.page(DECK, lift)(
      ahead,
      1 - Math.min(Math.abs(left) / half, 1),
    );
    return new Vector3(place.x, left, place.z);
  },
});
body.add(
  "chalk",
  stroke(arc(0, 0, 1, 0, 2 * Math.PI).slice(0, -1), 0.44, onDeck(0.003), true),
);
for (const start of [-0.62, Math.PI - 0.62]) {
  body.add(
    "marking",
    stroke(arc(0, 0, 1, start, start + 1.1), 0.12, onDeck(0.005)),
  );
}
body.add("marking", dot(0, 0, 0.21, onDeck(0.003)));

// ------------------------------------------------------------------ sidepods

const podSection = (x: number, inner: number, points: Point2[]): Section => ({
  x,
  points: [
    [inner, points[0]?.[1] ?? 0],
    ...points,
    [inner, (points.at(-1)?.[1] ?? 0) + 0.02],
  ],
});
const pod = new Hull([
  podSection(0.24, 0.24, [
    [0.43, 0.13],
    [0.545, 0.215],
    [0.535, 0.345],
    [0.44, 0.415],
  ]),
  podSection(0.05, 0.24, [
    [0.42, 0.115],
    [0.565, 0.205],
    [0.55, 0.335],
    [0.45, 0.405],
  ]),
  podSection(-0.2, 0.2, [
    [0.38, 0.105],
    [0.525, 0.19],
    [0.505, 0.3],
    [0.41, 0.37],
  ]),
  podSection(-0.48, 0.14, [
    [0.27, 0.1],
    [0.36, 0.17],
    [0.345, 0.25],
    [0.28, 0.305],
  ]),
  podSection(-0.62, 0.12, [
    [0.2, 0.11],
    [0.25, 0.165],
    [0.24, 0.22],
    [0.2, 0.26],
  ]),
]);
body.both("carbon", pod.panel(0), pod.panel(1));
body.both("crimson", pod.panel(2), pod.panel(3), pod.panel(4));
body.both("carbon", pod.end(pod.from, -1, 6));
// The inlet: a dark mouth with a lip round it and three blades across.
const mouth = Array.from({ length: 6 }, (_, i) => pod.crease(i, 0.24));
body.both(
  "suit",
  panel(...mouth.map(({ y, z }) => [0.2, y, z] as Point3)),
  sheet([mouth, mouth.map(({ y, z }) => new Vector3(0.18, y, z))], true),
);
body.both(
  "carbon",
  tube(
    mouth.slice(1).map(({ x, y, z }) => [x, y, z] as Point3),
    0.009,
    48,
  ),
);
for (const z of [0.2, 0.265, 0.33]) {
  body.both(
    "marking",
    rod([0.228, 0.25, z + 0.012], [0.228, 0.535, z], 0.0045, 6),
  );
}
// The logo along the side.
for (const side of [1, -1]) {
  const on = pod.page(2, 0.003);
  const scale = 0.43 / 679;
  logo(body, {
    out: new Vector3(0, side, 0),
    at(x, y) {
      // It reads from left to right on both sides of the car.
      const ahead = side > 0 ? 0.185 - x * scale : -0.245 + x * scale;
      const place = on(ahead, 0.36 - (y + 30) / 330);
      return new Vector3(place.x, place.y * side, place.z);
    },
  });
}

// ----------------------------------------------------- floor, diffuser, wings

const FLOOR = 0.045;
const floorEdge: Point2[] = [
  [0.42, 0],
  [0.42, 0.3],
  [0.24, 0.6],
  [-0.42, 0.6],
  [-0.52, 0.47],
  [-0.52, 0],
];
body.both(
  "carbon",
  // The floor, cut away round the front tyres.
  panel(...floorEdge.map(([x, y]) => [x, y, FLOOR] as Point3)),
  panel(
    ...floorEdge.toReversed().map(([x, y]) => [x, y, FLOOR - 0.012] as Point3),
  ),
  plate(
    [
      [0.24, 0.035],
      [0.2, 0.11],
      [-0.36, 0.09],
      [-0.42, 0.035],
    ],
    0.6,
    0.006,
  ),
);
const ramp = Array.from({ length: 13 }, (_, i) => {
  const share = i / 12;
  return [mix(-0.52, -1.08, share), FLOOR + 0.17 * share ** 1.6] as Point2;
});
body.both(
  "carbon",
  sheet(
    ramp.map(([x, z]) => [new Vector3(x, 0, z), new Vector3(x, 0.47, z)]),
    true,
  ),
  sheet(
    ramp.map(([x, z]) => [
      new Vector3(x, 0, z - 0.004),
      new Vector3(x, 0.47, z - 0.004),
    ]),
  ),
);
for (const y of [0.07, 0.17, 0.27, 0.37, 0.47]) {
  body.both(
    "carbon",
    plate([...ramp, [-1.08, 0.115], [-0.95, 0.075], [-0.6, 0.032]], y, 0.004),
  );
}
body.both("marking", rod([-1.08, 0, 0.215], [-1.08, 0.47, 0.215], 0.004, 6));

// Front wing: one main plane and two flaps that leave the nose clear.
const FRONT_SPAN = 0.665;
for (const side of [1, -1]) {
  body.add(
    "carbon",
    ...wing(
      { x: 1.49, z: 0.075, chord: 0.27, angle: 0.06 },
      0,
      side * FRONT_SPAN,
    ),
  );
  body.add(
    "crimson",
    ...wing(
      { x: 1.265, z: 0.105, chord: 0.15, angle: 0.42 },
      side * 0.17,
      side * FRONT_SPAN,
    ),
  );
  body.add(
    "chalk",
    ...wing(
      { x: 1.14, z: 0.175, chord: 0.11, angle: 0.72 },
      side * 0.2,
      side * FRONT_SPAN,
    ),
  );
}
body.both(
  "crimson",
  plate(
    [
      [1.5, 0.045],
      [1.5, 0.11],
      [1.42, 0.2],
      [1.1, 0.285],
      [1.04, 0.285],
      [1.04, 0.045],
    ],
    FRONT_SPAN,
    0.006,
  ),
);
body.both(
  "marking",
  rod([1.42, FRONT_SPAN, 0.2], [1.1, FRONT_SPAN, 0.285], 0.0045, 6),
  rod([1.1, FRONT_SPAN, 0.285], [1.04, FRONT_SPAN, 0.285], 0.0045, 6),
);
body.both(
  "carbon",
  plate(
    [
      [1.44, 0.075],
      [1.28, 0.075],
      [1.24, 0.15],
      [1.4, 0.18],
    ],
    0.055,
    0.007,
  ),
  box([0.46, 0.05, 0.005], [1.27, FRONT_SPAN - 0.025, 0.045]),
);

// Rear wing: three elements between tall, slotted end plates.
const REAR_SPAN = 0.475;
body.add(
  "carbon",
  ...wing(
    { x: -0.7, z: 0.83, chord: 0.35, angle: 0.12 },
    -REAR_SPAN,
    REAR_SPAN,
  ),
  ...wing(
    { x: -1.01, z: 0.895, chord: 0.17, angle: 0.62 },
    -REAR_SPAN,
    REAR_SPAN,
  ),
);
const FLAP = { x: -1.125, z: 1.005, chord: 0.19, angle: 1.0 };
body.add("crimson", ...wing(FLAP, -REAR_SPAN, REAR_SPAN));
const slots = Array.from({ length: 5 }, (_, i) => {
  const x = -0.76 - i * 0.05;
  return [
    [x, 0.99],
    [x - 0.018, 0.99],
    [x - 0.058, 1.13],
    [x - 0.04, 1.13],
  ] as Point2[];
});
const END_PLATE: Point2[] = [
  [-0.64, 0.68],
  [-0.64, 1.04],
  [-0.76, 1.18],
  [-1.25, 1.18],
  [-1.25, 1.02],
  [-1.14, 0.62],
  [-0.92, 0.55],
];
body.both("crimson", plate(END_PLATE, REAR_SPAN, 0.008, slots));
body.both(
  "marking",
  rod([-0.76, REAR_SPAN, 1.18], [-1.25, REAR_SPAN, 1.18], 0.006, 6),
  rod([-1.25, REAR_SPAN, 1.18], [-1.25, REAR_SPAN, 1.02], 0.006, 6),
);
// A slash across the end plates that picks up the ones on the nose.
for (const [from, to] of [
  [-0.66, -0.74],
  [-0.77, -0.805],
  [-0.835, -0.855],
] as Point2[]) {
  for (const y of [REAR_SPAN + 0.0055, REAR_SPAN - 0.0055]) {
    body.both(
      "chalk",
      plate(
        [
          [from, 0.7],
          [to, 0.68],
          [to - 0.12, 0.93],
          [from - 0.12, 0.93],
        ],
        y,
        0.001,
      ),
    );
  }
}
// The struts that hold it, which reach over from the tail.
body.both(
  "carbon",
  plate(
    [
      [-0.58, 0.54],
      [-0.74, 0.46],
      [-0.86, 0.6],
      [-0.93, 0.76],
      [-0.93, 0.81],
      [-0.8, 0.83],
      [-0.75, 0.72],
      [-0.68, 0.62],
    ],
    0.1,
    0.008,
  ),
);

// The logo on the back of the top flap, which is what a driver behind sees.
{
  const { x, z, chord, angle } = FLAP;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const height = 0.13;
  const scale = height / 220;
  const at = (lx: number, ly: number) => {
    const y = (340 - lx) * scale * 1.35;
    const up = chord * 0.2 + (50 - ly) * scale;
    const s = up / chord;
    const thickness =
      0.6 *
      (0.2969 * Math.sqrt(s) -
        0.126 * s -
        0.3516 * s ** 2 +
        0.2843 * s ** 3 -
        0.1036 * s ** 4);
    const out = (-0.09 * 4 * s * (1 - s) - thickness) * chord - 0.003;
    return new Vector3(x - up * cos + out * sin, y, z + up * sin + out * cos);
  };
  logo(body, { at, out: new Vector3(-1, 0, 0) });
}

// ------------------------------------------------------ hoop, driver, details

body.add(
  "gunmetal",
  tube(
    [
      [-0.38, -0.235, 0.46],
      [-0.385, -0.215, 0.72],
      [-0.39, -0.165, 0.98],
      [-0.39, -0.09, 1.09],
      [-0.39, 0, 1.115],
      [-0.39, 0.09, 1.09],
      [-0.39, 0.165, 0.98],
      [-0.385, 0.215, 0.72],
      [-0.38, 0.235, 0.46],
    ],
    0.0145,
    64,
    10,
  ),
);
body.both("gunmetal", rod([-0.39, 0.15, 1.01], [-0.68, 0.115, 0.5], 0.0125));
// The panel inside the hoop, with the pad for the driver's head.
body.add(
  "carbon",
  sheet([
    [new Vector3(-0.385, 0.2, 0.5), new Vector3(-0.385, -0.2, 0.5)],
    [new Vector3(-0.392, 0.14, 0.93), new Vector3(-0.392, -0.14, 0.93)],
  ]),
  sheet(
    [
      [new Vector3(-0.396, 0.2, 0.5), new Vector3(-0.396, -0.2, 0.5)],
      [new Vector3(-0.403, 0.14, 0.93), new Vector3(-0.403, -0.14, 0.93)],
    ],
    true,
  ),
);
body.add("suit", box([0.045, 0.2, 0.16], [-0.362, 0, 0.83], -0.08));

/** A lump with its middle at `at`. */
const ball = (at: Point3, size: Point3, detail = 20) =>
  new SphereGeometry(1, detail, Math.ceil(detail * 0.7))
    .rotateX(Math.PI / 2)
    .scale(...size)
    .translate(...at);

// The driver leans back, arms out to the wheel.
const HEAD: Point3 = [-0.205, 0, 0.815];
/** Part of the helmet: a patch of a ball between these angles, a bit further out. */
const shell = (
  [left, right]: Point2,
  [low, high]: Point2,
  lift: number,
): BufferGeometry => {
  const rows = Array.from({ length: 25 }, (_, i) =>
    Array.from({ length: 13 }, (_, j) => {
      const [turn, rise] = [mix(right, left, i / 24), mix(low, high, j / 12)];
      return new Vector3(
        HEAD[0] + (0.142 + lift) * Math.cos(rise) * Math.cos(turn),
        HEAD[1] + (0.118 + lift) * Math.cos(rise) * Math.sin(turn),
        HEAD[2] + (0.132 + lift) * Math.sin(rise),
      );
    }),
  );
  return sheet(rows);
};
body.add("marking", ball(HEAD, [0.142, 0.118, 0.132], 32));
// The chin guard sticks out under the visor.
body.add(
  "marking",
  ball([HEAD[0] + 0.045, 0, HEAD[2] - 0.062], [0.112, 0.09, 0.062], 24),
);
body.add("visor", shell([1.25, -1.25], [-0.16, 0.42], 0.003));
body.add(
  "carbon",
  shell([1.3, -1.3], [0.42, 0.5], 0.006),
  shell([1.3, -1.3], [-0.23, -0.16], 0.006),
);
// Two stripes from the visor to the back of the neck.
for (const side of [1, -1]) {
  body.add(
    "crimson",
    sheet(
      Array.from({ length: 25 }, (_, i) => {
        const over = mix(0.52, Math.PI + 0.35, i / 24);
        return [0.03, 0.052].map((y) => {
          const round = Math.sqrt(1 - (y / 0.118) ** 2);
          return new Vector3(
            HEAD[0] + 0.1435 * round * Math.cos(over),
            side * y,
            HEAD[2] + 0.1335 * round * Math.sin(over),
          );
        });
      }),
      side < 0,
    ),
  );
}
body.add("suit", ball([-0.17, 0, 0.55], [0.15, 0.2, 0.19]));
body.both(
  "suit",
  ball([-0.18, 0.17, 0.6], [0.075, 0.07, 0.075], 14),
  rod([-0.18, 0.18, 0.59], [0.0, 0.205, 0.5], 0.043, 12),
  rod([0.0, 0.205, 0.5], [0.155, 0.125, 0.56], 0.036, 12),
  ball([0.0, 0.205, 0.5], [0.045, 0.045, 0.045], 12),
);
body.both("crimson", ball([0.165, 0.12, 0.565], [0.036, 0.03, 0.042], 12));

// ---------------------------------------------------------------- suspension

/** Two arms that meet at the wheel. */
const wishbone = (a: Point3, b: Point3, wheel: Point3) => [
  rod(a, wheel, 0.0085),
  rod(b, wheel, 0.0085),
];
/** A spring round a damper. */
function damper(from: Point3, to: Point3): void {
  const [a, b] = [v(from), v(to)];
  const at = (share: number) => a.clone().lerp(b, share).toArray() as Point3;
  body.add(
    "gunmetal",
    rod(from, to, 0.008),
    rod(at(0.05), at(0.45), 0.014, 12),
  );
  const along = b.clone().sub(a).normalize();
  const side = new Vector3(1, 0, 0).cross(along).normalize();
  const up = along.clone().cross(side);
  const turns = 7;
  const coil = Array.from({ length: turns * 10 + 1 }, (_, i) => {
    const angle = (i / 10) * 2 * Math.PI;
    return a
      .clone()
      .lerp(b, mix(0.18, 0.82, i / (turns * 10)))
      .add(side.clone().multiplyScalar(0.023 * Math.cos(angle)))
      .add(up.clone().multiplyScalar(0.023 * Math.sin(angle)))
      .toArray() as Point3;
  });
  body.add("marking", tube(coil, 0.0042, turns * 14, 6));
}

const UPRIGHT = track_front / 2 - 0.1;
body.both(
  "gunmetal",
  ...wishbone(
    [FRONT + 0.15, 0.16, 0.13],
    [FRONT - 0.17, 0.2, 0.13],
    [FRONT, UPRIGHT, 0.125],
  ),
  ...wishbone(
    [FRONT + 0.12, 0.175, 0.315],
    [FRONT - 0.15, 0.205, 0.33],
    [FRONT - 0.01, UPRIGHT - 0.01, 0.33],
  ),
  rod([FRONT - 0.09, 0.19, 0.22], [FRONT - 0.08, UPRIGHT, 0.215], 0.0065),
  // From the lower arm up to the rocker on top of the nose.
  rod([FRONT, UPRIGHT - 0.035, 0.145], [FRONT - 0.02, 0.185, 0.49], 0.0085),
  box([0.07, 0.022, 0.24], [FRONT, UPRIGHT + 0.004, 0.225]),
);
// The dampers lie across the nose, one ahead of the other.
for (const [side, x] of [
  [1, FRONT + 0.012],
  [-1, FRONT - 0.052],
] as Point2[]) {
  damper([x, side * 0.165, 0.525], [x, side * -0.12, 0.515]);
}
body.both(
  "gunmetal",
  plate(
    [
      [FRONT + 0.03, 0.455],
      [FRONT - 0.07, 0.455],
      [FRONT - 0.075, 0.54],
      [FRONT + 0.03, 0.545],
    ],
    0.172,
    0.01,
  ),
);

const HUB = track_rear / 2 - 0.1;
body.both(
  "gunmetal",
  ...wishbone(
    [REAR + 0.24, 0.2, 0.13],
    [REAR - 0.08, 0.14, 0.15],
    [REAR, HUB, 0.125],
  ),
  ...wishbone(
    [REAR + 0.2, 0.21, 0.31],
    [REAR - 0.08, 0.14, 0.32],
    [REAR, HUB - 0.01, 0.33],
  ),
  rod([REAR, HUB - 0.035, 0.145], [REAR + 0.1, 0.15, 0.5], 0.0085),
  box([0.07, 0.022, 0.24], [REAR, HUB + 0.004, 0.225]),
);
body.both(
  "metal",
  rod([REAR, 0.12, TYRE.radius], [REAR, HUB, TYRE.radius], 0.0125, 12),
);
body.both("suit", ball([REAR, 0.2, TYRE.radius], [0.045, 0.04, 0.045], 12));
for (const side of [1, -1]) {
  damper([REAR + 0.1, side * 0.15, 0.515], [REAR + 0.36, side * 0.105, 0.63]);
}
// Rain light.
body.add("crimson", box([0.012, 0.09, 0.03], [-1.0, 0, 0.3]));

// -------------------------------------------------------------------- wheels

/** A wheel for the left of the car, with the axle at 0, 0, 0. */
function makeWheel(): Part {
  const wheel = new Part();
  const { radius } = TYRE;
  const half = TYRE.width / 2;
  const turned = (profile: Point2[], segments = 48) =>
    new LatheGeometry(
      profile.map(([r, y]) => new Vector2(r, y)),
      segments,
    );
  const side: Point2[] = [
    [0.136, half - 0.02],
    [0.145, half - 0.006],
    [0.17, half - 0.001],
    [0.195, half - 0.002],
    [radius - 0.014, half - 0.012],
    [radius - 0.004, half - 0.026],
    [radius, half - 0.045],
  ];
  wheel.add(
    "rubber",
    turned([...side.map(([r, y]) => [r, -y] as Point2), ...side.toReversed()]),
  );
  // Broken rings on the tyre, which show how fast it is turning.
  for (const y of [half + 0.0008, -half - 0.0008]) {
    for (let i = 0; i < 4; i++) {
      const start = (i * Math.PI) / 2;
      const ring = arc(0, 0, 0.182, start, start + 1.15).map(
        ([a, b]) => [a, b] as Point2,
      );
      wheel.add(
        "marking",
        stroke(ring, 0.009, {
          at: (a, b) => new Vector3(a, y, b),
          out: new Vector3(0, y, 0),
        }),
      );
    }
  }
  wheel.add(
    "gunmetal",
    // The rim, open to the inside.
    turned([
      [0.138, -half + 0.018],
      [0.126, -half + 0.03],
      [0.122, 0.02],
      [0.13, half - 0.03],
      [0.138, half - 0.018],
    ]),
    turned([
      [0.138, half - 0.018],
      [0.134, half - 0.012],
      [0.124, half - 0.03],
      [0.116, 0.02],
      [0.12, -half + 0.03],
      [0.138, -half + 0.018],
    ]),
  );
  // Five pairs of spokes that reach out from the middle.
  for (let i = 0; i < 5; i++) {
    for (const spread of [-0.13, 0.13]) {
      const angle = (i / 5) * 2 * Math.PI + spread;
      const inner = (i / 5) * 2 * Math.PI + spread * 1.9;
      const at = (r: number, a: number, y: number): Point3 => [
        r * Math.cos(a),
        y,
        r * Math.sin(a),
      ];
      wheel.add(
        "metal",
        rod(at(0.026, inner, 0.034), at(0.127, angle, half - 0.026), 0.0085, 6),
      );
    }
  }
  wheel.add(
    "metal",
    new CylinderGeometry(0.036, 0.042, 0.03, 20).translate(0, 0.034, 0),
    new CylinderGeometry(0.093, 0.093, 0.005, 36).translate(0, -0.025, 0),
  );
  wheel.add(
    "carbon",
    new CylinderGeometry(0.05, 0.05, 0.05, 20).translate(0, -0.02, 0),
  );
  wheel.add(
    "marking",
    new CylinderGeometry(0.017, 0.019, 0.022, 6).translate(0, 0.056, 0),
  );
  return wheel;
}

// ----------------------------------------------------------- steering wheel

/** Lies in x and y with the driver above it. */
const steering = new Part();
const grip = (side: number): Point3[] => [
  [0.05, side * 0.055, 0],
  [0.048, side * 0.105, 0],
  [0.01, side * 0.127, 0],
  [-0.045, side * 0.115, 0],
  [-0.06, side * 0.06, 0],
];
steering.add("suit", tube(grip(1), 0.0115, 24), tube(grip(-1), 0.0115, 24));
steering.add("carbon", box([0.115, 0.13, 0.014], [0, 0, 0]));
steering.add("marking", box([0.02, 0.075, 0.004], [0.022, 0, 0.009]));

// ------------------------------------------------------------------ writing

/** Forwards becomes z, left becomes x and up becomes y. */
const TO_GLTF = new Matrix4().set(
  0,
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  1,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
);
const place = (group: Group, at: Point3) => {
  group.position.copy(v(at).applyMatrix4(TO_GLTF));
  return group;
};

const car = new Group();
car.name = "Outlap_One";
car.add(body.build("Body", TO_GLTF));
for (const [name, x, y] of [
  ["Wheel_FL", FRONT, track_front / 2],
  ["Wheel_FR", FRONT, -track_front / 2],
  ["Wheel_RL", REAR, track_rear / 2],
  ["Wheel_RR", REAR, -track_rear / 2],
] as [string, number, number][]) {
  const wheel = makeWheel();
  // A right wheel is a left one turned round, so its spokes face outwards too.
  const turn = new Matrix4().makeRotationZ(y > 0 ? 0 : Math.PI);
  const matrix = TO_GLTF.clone().multiply(turn);
  car.add(place(wheel.build(name, matrix), [x, y, TYRE.radius]));
}
// The column leans back towards the driver, who turns the wheel round its z.
const column = place(new Group(), [0.175, 0, 0.585]);
column.name = "Steering_Column";
column.rotation.x = -0.45 + Math.PI;
const face = new Matrix4().set(0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
column.add(steering.build("Steering_Wheel", face));
car.add(column);

// GLTFExporter uses this to put its file together, and Node doesn't have it.
class FileReader {
  result: ArrayBuffer | undefined;
  onloadend: (() => void) | undefined;
  async readAsArrayBuffer(blob: Blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
}
Object.assign(globalThis, { FileReader });

const file = (await new GLTFExporter().parseAsync(car, {
  binary: true,
  // Plain positions instead of matrices, which are easier to read elsewhere.
  trs: true,
})) as ArrayBuffer;
const target = new URL("../../assets/cars/outlap-one.glb", import.meta.url);
mkdirSync(new URL(".", target), { recursive: true });
writeFileSync(target, Buffer.from(file));

let triangles = 0;
car.traverse((part) => {
  if (part instanceof Mesh) triangles += (part.geometry.index?.count ?? 0) / 3;
});
console.log(
  `outlap-one.glb: ${triangles} triangles, ${(file.byteLength / 1024).toFixed(0)} kB`,
);
