// Tools for building the game's own cars out of code.
//
// Like the physics, everything is measured in metres with x forward, y left and
// z up. It is turned to glTF's axes (z forward, y up) as it is written out.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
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
import { addGlove, sleeve } from "./glove.ts";

export type Point3 = [x: number, y: number, z: number];
export type Point2 = [number, number];

// ---------------------------------------------------------------- materials

export const material = (color: number, roughness: number, metalness = 0) =>
  new MeshStandardMaterial({ color, roughness, metalness });

/** A lamp, which stays bright in the shade. */
const glowing = (color: number) =>
  Object.assign(material(color, 0.4), {
    emissive: new Color(color),
    emissiveIntensity: 0.9,
  });

export const MATERIALS = {
  crimson: material(0x8f0a1f, 0.3),
  carbon: material(0x131518, 0.42, 0.25),
  chalk: material(0xf3f1ea, 0.45),
  marking: material(0xffc21a, 0.45),
  rubber: material(0x16171a, 0.88),
  metal: material(0xaab0b6, 0.32, 0.85),
  gunmetal: material(0x3a3e44, 0.38, 0.8),
  suit: material(0x2b2f35, 0.94),
  visor: material(0x08090b, 0.08, 0.5),
  /** Tinted windows that can be looked through. */
  glass: Object.assign(material(0x0b0f10, 0.06), {
    transparent: true,
    opacity: 0.6,
  }),
  /** The clear cover of a lamp, with whatever is behind it still to be seen. */
  lens: Object.assign(material(0xe8eef0, 0.08), {
    transparent: true,
    opacity: 0.22,
  }),
  /** The glass of a door mirror. The game shows the road behind in it. */
  mirror: material(0xd5dadd, 0.05, 1),
  /** Rubber seals, grilles and plain black plastic. */
  trim: material(0x0e0f11, 0.72),
  light: glowing(0xfdf6e3),
  tail: glowing(0xff2a1c),
  /** Buttons and dials, whose shapes bring a colour of their own. */
  switches: Object.assign(material(0xffffff, 0.5), { vertexColors: true }),
};
export type Colour = keyof typeof MATERIALS;

/** A part of the car that moves on its own. */
export class Part {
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
        copy.deleteAttribute("uv");
        if (colour !== "switches") copy.deleteAttribute("color");
        return copy;
      });
      const merged = mergeVertices(mergeGeometries(plain), 1e-5);
      merged.applyMatrix4(toGltf);
      // Which way a surface faces needs half the room of where it is.
      const facing = merged.getAttribute("normal");
      merged.setAttribute(
        "normal",
        new BufferAttribute(
          Int16Array.from(facing.array, (value) => Math.round(value * 32767)),
          3,
          true,
        ),
      );
      const mesh = new Mesh(merged, MATERIALS[colour]);
      mesh.name = `${name}_${colour}`;
      MATERIALS[colour].name = colour;
      group.add(mesh);
    }
    return group;
  }
}

// ------------------------------------------------------------------- shapes

export const mix = (a: number, b: number, share: number) => a + (b - a) * share;
export const v = ([x, y, z]: Point3) => new Vector3(x, y, z);

/** The same shape on the other side of the car. */
export function mirrored(shape: BufferGeometry): BufferGeometry {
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
export function sheet(rows: Vector3[][], flip = false): BufferGeometry {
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
export function panel(...points: Point3[]): BufferGeometry {
  const [first, ...rest] = points.map(v) as [Vector3, ...Vector3[]];
  const flat = rest
    .slice(0, -1)
    .flatMap((point, i) => [first, point, rest[i + 1] as Vector3]);
  const shape = new BufferGeometry().setFromPoints(flat);
  shape.computeVertexNormals();
  return shape;
}

/** A straight round bar. */
export function rod(from: Point3, to: Point3, radius: number, sides = 8) {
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
export const tube = (points: Point3[], radius: number, steps = 40, sides = 8) =>
  new TubeGeometry(
    new CatmullRomCurve3(points.map(v), false, "centripetal"),
    steps,
    radius,
    sides,
  );

/** A plate seen from the side, `thickness` thick and centred on `y`. */
export function plate(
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
export function box(size: Point3, at: Point3, pitch = 0): BufferGeometry {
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
export function wing(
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
export function smooth(xs: number[], ys: number[], x: number): number {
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
export interface Section {
  x: number;
  points: Point2[];
}

const AHEAD = new Vector3(1, 0, 0);

/** Panels stretched along the car, with a crease wherever two of them meet. */
export class Hull {
  readonly #xs: number[];
  readonly #sections: Section[];
  readonly #crown: number;
  readonly #ends: number[];

  /**
   * `crown` is how far the middle of a panel stands out, as a share of its width.
   * Panels are flat at the places in `ends`, where something else joins on.
   */
  constructor(sections: Section[], crown = 0, ends: number[] = []) {
    this.#sections = sections.toSorted((a, b) => a.x - b.x);
    this.#xs = this.#sections.map(({ x }) => x);
    this.#crown = crown;
    this.#ends = ends;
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
    const [low, high] = [this.crease(index, x), this.crease(index + 1, x)];
    const across = high.clone().sub(low);
    const free = Math.min(
      1,
      ...this.#ends.map((at) => Math.abs(x - at) / 0.06),
    );
    const width = across.length();
    // A panel that ends in the middle of the car goes level there, or its two
    // halves would meet in a groove.
    const isTop = high.y === 0 && high.z > low.z;
    const most = isTop ? (high.z - low.z) / width : 4 * this.#crown;
    // As long as the panel is wide.
    const outwards = across.cross(AHEAD);
    // Floors stay flat, or they would hang down to the ground.
    const isFloor = outwards.z < -0.5 * width;
    const out = isFloor || this.#crown === 0 ? 0 : most * free * up * (1 - up);
    return low.lerp(high, up).add(outwards.multiplyScalar(out));
  }

  panel(index: number, steps = 36, across = 2): BufferGeometry {
    const rows = Array.from({ length: steps + 1 }, (_, i) => {
      const x = mix(this.to, this.from, i / steps);
      return Array.from({ length: across + 1 }, (_, k) =>
        this.on(index, x, k / across),
      );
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

  /** The gap between two parts of the body, across a panel. */
  gap(index: number, x: number, lean = 0): BufferGeometry {
    const rows = [0.0016, -0.0016].map((off) =>
      Array.from({ length: 7 }, (_, k) =>
        this.#lifted(index, x + off + (lean * k) / 6, k / 6, 0.0012),
      ),
    );
    return sheet(rows);
  }

  /** The flat head of a fastener on a panel. */
  stud(index: number, x: number, up: number, radius = 0.0058): BufferGeometry {
    const middle = this.#lifted(index, x, up, 0.002);
    const out = middle
      .clone()
      .sub(this.on(index, x, up))
      .normalize();
    return new CircleGeometry(radius, 9)
      .applyQuaternion(
        new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), out),
      )
      .translate(...(middle.toArray() as Point3));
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
export interface Placing {
  at(x: number, y: number): Vector3;
  /** Roughly the direction it is seen from. */
  out: Vector3;
}

/** Turns a sheet over if it doesn't face this way. */
export function facing(shape: BufferGeometry, out: Vector3): BufferGeometry {
  const flat = shape.index ? shape.toNonIndexed() : shape;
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
  const turned = mirrored(shape).applyMatrix4(
    new Matrix4().makeScale(1, -1, 1),
  );
  // That leaves its normals as they were, so it would be lit from behind.
  // Shapes that have none yet get theirs later.
  const { array = [] } = turned.attributes.normal ?? {};
  for (let i = 0; i < array.length; i++) array[i] = -(array[i] as number);
  return turned;
}

/** A line of the logo as a flat ribbon with sharp corners. */
export function stroke(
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

export const arc = (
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
export const dot = (cx: number, cy: number, radius: number, place: Placing) =>
  stroke(
    arc(cx, cy, radius / 2, 0, 2 * Math.PI).slice(0, -1),
    radius,
    place,
    true,
  );

/** Reads the few path commands the logo uses: M, H, V, Q, L and Z. */
export function readPath(path: string): Point2[][] {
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
export const closely = (line: Point2[], gap: number): Point2[] =>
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
export function logo(part: Part, place: Placing) {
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

// ------------------------------------------------------------------ driver

/** A lump with its middle at `at`. */
export const ball = (at: Point3, size: Point3, detail = 20) =>
  new SphereGeometry(1, detail, Math.ceil(detail * 0.7))
    .rotateX(Math.PI / 2)
    .scale(...size)
    .translate(...at);

/** The driver's helmet, with its middle at `head`. */
export function addHelmet(part: Part, head: Point3) {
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
          head[0] + (0.142 + lift) * Math.cos(rise) * Math.cos(turn),
          head[1] + (0.118 + lift) * Math.cos(rise) * Math.sin(turn),
          head[2] + (0.132 + lift) * Math.sin(rise),
        );
      }),
    );
    return sheet(rows);
  };
  part.add("marking", ball(head, [0.142, 0.118, 0.132], 32));
  // The chin guard sticks out under the visor.
  part.add(
    "marking",
    ball([head[0] + 0.045, head[1], head[2] - 0.062], [0.112, 0.09, 0.062], 24),
  );
  part.add("visor", shell([1.25, -1.25], [-0.16, 0.42], 0.003));
  part.add(
    "carbon",
    shell([1.3, -1.3], [0.42, 0.5], 0.006),
    shell([1.3, -1.3], [-0.23, -0.16], 0.006),
  );
  // Two stripes from the visor to the back of the neck.
  for (const side of [1, -1]) {
    part.add(
      "crimson",
      sheet(
        Array.from({ length: 25 }, (_, i) => {
          const over = mix(0.52, Math.PI + 0.35, i / 24);
          return [0.03, 0.052].map((y) => {
            const round = Math.sqrt(1 - (y / 0.118) ** 2);
            return new Vector3(
              head[0] + 0.1435 * round * Math.cos(over),
              head[1] + side * y,
              head[2] + 0.1335 * round * Math.sin(over),
            );
          });
        }),
        side < 0,
      ),
    );
  }
}

/** Where the left hand holds the wheel: up, to the left and to the driver. */
const GRIP: Point3 = [0.004, 0.132, -0.004];
/** From up, left and towards the driver to glTF's axes on the wheel. */
const TO_WHEEL = new Matrix4().set(
  ...([0, -1, 0, 0] as const),
  ...([1, 0, 0, 0] as const),
  ...([0, 0, 1, 0] as const),
  ...([0, 0, 0, 1] as const),
);

interface Driver {
  /** Where the driver looks from. The game puts its camera there. */
  eyes: Point3;
  /** The left elbow, with y measured from the middle of the seat. */
  elbow: Point3;
  /** How far left of the middle of the car the seat is, m. */
  seat?: number;
  /** Of the forearm, m. */
  radius: number;
}

/**
 * The parts of the driver that move. The hands are on the steering wheel and turn
 * with it, and the game points each forearm from its elbow at its hand.
 */
export async function addDriver(
  car: Group,
  steeringWheel: Group,
  { eyes, elbow, radius, seat = 0 }: Driver,
) {
  const seen = place(new Group(), eyes);
  seen.name = "Driver_Eyes";
  car.add(seen);
  for (const [name, side] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const [x, y, z] = GRIP;
    const hand = new Group();
    hand.name = `Hand_${name}`;
    hand.position.copy(v([x, side * y, z]).applyMatrix4(TO_WHEEL));
    steeringWheel.add(hand);
    car.updateMatrixWorld(true);
    const at = place(new Group(), [elbow[0], seat + side * elbow[1], elbow[2]]);
    const reach = hand.getWorldPosition(new Vector3()).sub(at.position);
    // The glove is made for a left hand, and points at the elbow.
    const arm = hand
      .worldToLocal(at.position.clone())
      .applyMatrix4(TO_WHEEL.clone().invert())
      .normalize();
    arm.y *= side;
    const glove = new Part();
    await addGlove(glove, arm, (shape) => (side > 0 ? shape : mirrored(shape)));
    for (const mesh of [...glove.build(hand.name, TO_WHEEL).children]) {
      hand.add(mesh);
    }
    // Along z, so that the game can turn and stretch it with ease.
    const forearm = new Part()
      .add("suit", sleeve(reach.length() - 0.088, radius))
      .build(`Forearm_${name}`, new Matrix4());
    forearm.position.copy(at.position);
    forearm.quaternion.setFromUnitVectors(
      new Vector3(0, 0, 1),
      reach.normalize(),
    );
    car.add(forearm);
  }
}

// ----------------------------------------------------------------- writing

/** Forwards becomes z, left becomes x and up becomes y. */
export const TO_GLTF = new Matrix4().set(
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
export const place = (group: Group, at: Point3) => {
  group.position.copy(v(at).applyMatrix4(TO_GLTF));
  return group;
};

// GLTFExporter uses this to put its file together, and Node doesn't have it.
class FileReader {
  result: ArrayBuffer | undefined;
  onloadend: (() => void) | undefined;
  async readAsArrayBuffer(blob: Blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
}

/** Writes a finished car to assets/cars. */
export async function writeCar(car: Group, name: string) {
  Object.assign(globalThis, { FileReader });
  const file = (await new GLTFExporter().parseAsync(car, {
    binary: true,
    // Plain positions instead of matrices, which are easier to read elsewhere.
    trs: true,
  })) as ArrayBuffer;
  const target = new URL(`../../assets/cars/${name}`, import.meta.url);
  mkdirSync(new URL(".", target), { recursive: true });
  writeFileSync(target, Buffer.from(file));

  let triangles = 0;
  car.traverse((part) => {
    if (part instanceof Mesh)
      triangles += (part.geometry.index?.count ?? 0) / 3;
  });
  console.log(
    `${name}: ${triangles} triangles, ${(file.byteLength / 1024).toFixed(0)} kB`,
  );
}
