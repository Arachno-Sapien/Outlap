// The shapes of a player's own car, as plain lists of triangles.
//
// CAD files come as thousands of parts with far more triangles than a game can
// draw. Here they are gathered by colour, thinned out and shared between the
// body and the wheels. Everything is in the axes of the physics: x forward,
// y left and z up.
import {
  type BufferGeometry,
  Color,
  InstancedMesh,
  Matrix3,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
  Vector3,
} from "three";
import { MeshoptSimplifier } from "three/addons/libs/meshopt_simplifier.module.js";
import { FROM_GLTF } from "./car.ts";

/** How a surface looks. */
export interface Paint {
  color: Color;
  roughness: number;
  metalness: number;
  opacity: number;
  map: Texture | null;
}

/** All the triangles with the same paint. */
export interface Patch {
  paint: Paint;
  /** Three numbers for each corner. */
  positions: Float32Array;
  normals: Float32Array;
  /** Two for each, only if there is a picture on it. */
  uvs: Float32Array | undefined;
  /** Three corners for each triangle. */
  index: Uint32Array;
}

export const countTriangles = (patches: Patch[]) =>
  patches.reduce((sum, { index }) => sum + index.length / 3, 0);

function paintOf(material: Partial<MeshStandardMaterial>): Paint {
  return {
    color: material.color ?? new Color(0x999999),
    roughness: material.roughness ?? 0.6,
    // Exporters often leave this out, which glTF takes for solid metal. That
    // looks almost black, so only a metal map is believed.
    metalness: material.metalnessMap
      ? 0.8
      : Math.min(material.metalness ?? 0, 0.5),
    opacity: material.transparent ? (material.opacity ?? 1) : 1,
    map: material.map ?? null,
  };
}

/** Gathers every triangle in a model by the paint on it. */
export function gather(root: Object3D): Patch[] {
  root.updateMatrixWorld(true);
  type Part = { geometry: BufferGeometry; matrix: Matrix4 };
  const groups = new Map<string, { paint: Paint; parts: Part[] }>();
  root.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const geometry = part.geometry as BufferGeometry;
    if (!geometry.getAttribute("position")) return;
    const material = Array.isArray(part.material)
      ? part.material[0]
      : part.material;
    const paint = paintOf(material ?? {});
    const key = [
      paint.color.getHexString(),
      paint.roughness.toFixed(2),
      paint.metalness.toFixed(2),
      paint.opacity.toFixed(2),
      paint.map?.uuid,
    ].join();
    const group = groups.get(key) ?? { paint, parts: [] };
    groups.set(key, group);
    const copies = part instanceof InstancedMesh ? part.count : 1;
    for (let i = 0; i < copies; i++) {
      const own = new Matrix4();
      if (part instanceof InstancedMesh) part.getMatrixAt(i, own);
      const matrix = FROM_GLTF.clone().multiply(part.matrixWorld).multiply(own);
      group.parts.push({ geometry, matrix });
    }
  });
  return [...groups.values()]
    .map(({ paint, parts }) => join(paint, parts))
    .filter(({ index }) => index.length > 0);
}

function join(
  paint: Paint,
  parts: { geometry: BufferGeometry; matrix: Matrix4 }[],
): Patch {
  const cornersIn = (geometry: BufferGeometry) =>
    geometry.getAttribute("position").count;
  const indexIn = (geometry: BufferGeometry) => {
    const count = geometry.index?.count ?? cornersIn(geometry);
    return count - (count % 3);
  };
  const sum = (count: (geometry: BufferGeometry) => number) =>
    parts.reduce((total, { geometry }) => total + count(geometry), 0);
  const corners = sum(cornersIn);
  const positions = new Float32Array(corners * 3);
  const normals = new Float32Array(corners * 3);
  const uvs = paint.map ? new Float32Array(corners * 2) : undefined;
  const index = new Uint32Array(sum(indexIn));

  const at = new Vector3();
  const turn = new Matrix3();
  let [first, next] = [0, 0];
  for (const { geometry, matrix } of parts) {
    if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const uv = geometry.getAttribute("uv");
    turn.getNormalMatrix(matrix);
    for (let i = 0; i < position.count; i++) {
      at.fromBufferAttribute(position, i).applyMatrix4(matrix);
      at.toArray(positions, (first + i) * 3);
      at.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      at.toArray(normals, (first + i) * 3);
      if (uvs && uv) {
        uvs[(first + i) * 2] = uv.getX(i);
        uvs[(first + i) * 2 + 1] = uv.getY(i);
      }
    }
    // A mirrored part has its triangles wound the other way round.
    const isMirrored = matrix.determinant() < 0;
    for (let i = 0; i < indexIn(geometry); i++) {
      const corner = i % 3;
      const from = isMirrored && corner > 0 ? i - corner + (3 - corner) : i;
      index[next + i] = first + (geometry.index?.getX(from) ?? from);
    }
    first += position.count;
    next += indexIn(geometry);
  }
  return { paint, positions, normals, uvs, index };
}

/** Keeps only the corners that these triangles use. */
export function pick(patch: Patch, index: Uint32Array): Patch {
  const places = new Int32Array(patch.positions.length / 3).fill(-1);
  const used: number[] = [];
  const renumbered = index.map((corner) => {
    if ((places[corner] ?? -1) < 0) places[corner] = used.push(corner) - 1;
    return places[corner] as number;
  });
  const take = (from: Float32Array, size: number) => {
    const to = new Float32Array(used.length * size);
    used.forEach((corner, i) => {
      for (let k = 0; k < size; k++) {
        to[i * size + k] = from[corner * size + k] as number;
      }
    });
    return to;
  };
  return {
    paint: patch.paint,
    positions: take(patch.positions, 3),
    normals: take(patch.normals, 3),
    uvs: patch.uvs && take(patch.uvs, 2),
    index: renumbered,
  };
}

/** The smallest detail to lose first, as a share of the car's length. */
const FINEST = 0.0003;

/**
 * Thins a model out until it has this many triangles at most. The finest detail
 * goes first, wherever it is, so that a thousand bolts can't leave the tyres
 * with nothing.
 */
export async function thinOut(
  patches: Patch[],
  most: number,
): Promise<Patch[]> {
  if (countTriangles(patches) <= most) return patches;
  await MeshoptSimplifier.ready;
  // CAD gives each face corners of its own, even where faces meet. Joined up,
  // they can be thinned out together. A picture has to stay where it is.
  const length = lengthOf(patches);
  let thin = patches.map((patch) => {
    if (patch.uvs) return patch;
    const joined = MeshoptSimplifier.generatePositionRemap(patch.positions, 3);
    const index = patch.index.map((corner) => joined[corner] as number);
    // The ones left over would still count as edges.
    return pick(patch, index);
  });
  // Coarse enough in the end to leave next to nothing, so this always stops.
  for (let size = FINEST; size < 1; size *= 1.35) {
    thin = thin
      .map((patch) => ({ ...patch, index: simplify(patch, size * length) }))
      .filter(({ index }) => index.length > 0);
    if (countTriangles(thin) <= most) break;
  }
  return thin.map((patch) => {
    const used = pick(patch, patch.index);
    return patch.uvs ? used : shade(used);
  });
}

/** Leaves out detail smaller than this, small loose parts included. */
function simplify({ index, positions, uvs }: Patch, size: number): Uint32Array {
  const flags = ["Prune", "ErrorAbsolute"];
  const [fewer] = uvs
    ? MeshoptSimplifier.simplifyWithAttributes(
        index,
        positions,
        3,
        uvs,
        2,
        [size, size],
        null,
        0,
        size,
        flags,
      )
    : MeshoptSimplifier.simplify(index, positions, 3, 0, size, flags);
  return fewer;
}

/** The longest side of the box round everything. */
function lengthOf(patches: Patch[]): number {
  const [low, high] = [
    new Array(3).fill(Infinity),
    new Array(3).fill(-Infinity),
  ];
  for (const { positions, index } of patches) {
    for (const corner of index) {
      for (let k = 0; k < 3; k++) {
        const value = positions[3 * corner + k] as number;
        if (value < low[k]) low[k] = value;
        if (value > high[k]) high[k] = value;
      }
    }
  }
  return Math.max(...high.map((value, k) => value - low[k]));
}

/** Faces that meet at less than this look round, not creased. */
const SMOOTH = Math.cos((38 * Math.PI) / 180);

/** Works out which way each corner faces, smooth except across creases. */
function shade({ paint, positions, index }: Patch): Patch {
  const faces = index.length / 3;
  const face = new Float32Array(index.length);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  // How many faces share each corner, then which ones.
  const starts = new Uint32Array(positions.length / 3 + 1);
  for (let i = 0; i < faces; i++) {
    a.fromArray(positions, 3 * (index[3 * i] as number));
    b.fromArray(positions, 3 * (index[3 * i + 1] as number)).sub(a);
    c.fromArray(positions, 3 * (index[3 * i + 2] as number)).sub(a);
    // Its length is twice the area, so that bigger faces count for more.
    b.cross(c).toArray(face, 3 * i);
  }
  for (const corner of index)
    starts[corner + 1] = (starts[corner + 1] ?? 0) + 1;
  for (let i = 1; i < starts.length; i++) {
    starts[i] = (starts[i] as number) + (starts[i - 1] as number);
  }
  const ends = starts.slice();
  const sharing = new Uint32Array(index.length);
  index.forEach((corner, i) => {
    const place = ends[corner] as number;
    sharing[place] = Math.floor(i / 3);
    ends[corner] = place + 1;
  });

  const [places, directions]: [number[], number[]] = [[], []];
  /** What has been made from each corner so far, as a chain. */
  const newest = new Int32Array(positions.length / 3).fill(-1);
  const older: number[] = [];
  const shaded = index.map((corner, i) => {
    a.fromArray(face, 3 * Math.floor(i / 3)).normalize();
    b.set(0, 0, 0);
    for (let k = starts[corner] as number; k < (ends[corner] as number); k++) {
      c.fromArray(face, 3 * (sharing[k] as number));
      if (a.dot(c) >= SMOOTH * c.length()) b.add(c);
    }
    b.normalize();
    for (let made = newest[corner] as number; made >= 0; ) {
      c.fromArray(directions, 3 * made);
      if (c.dot(b) > 0.999) return made;
      made = older[made] as number;
    }
    const made = older.push(newest[corner] as number) - 1;
    newest[corner] = made;
    for (let k = 0; k < 3; k++) {
      places.push(positions[3 * corner + k] as number);
    }
    directions.push(b.x, b.y, b.z);
    return made;
  });
  return {
    paint,
    positions: new Float32Array(places),
    normals: new Float32Array(directions),
    uvs: undefined,
    index: shaded,
  };
}

/** Turns every shape about 0, 0, 0. */
export function turnShapes(patches: Patch[], matrix: Matrix4): Patch[] {
  const at = new Vector3();
  const turned = (values: Float32Array) => {
    const next = new Float32Array(values.length);
    for (let i = 0; i < values.length; i += 3) {
      at.fromArray(values, i).applyMatrix4(matrix).toArray(next, i);
    }
    return next;
  };
  return patches.map((patch) => ({
    ...patch,
    positions: turned(patch.positions),
    normals: turned(patch.normals),
  }));
}

/** Points spread evenly over the surface, each with the way it faces. */
export interface Dots {
  /** x, y, z, then the direction, for each. */
  values: Float32Array;
  count: number;
}

export function sprinkle(patches: Patch[], count: number): Dots {
  const [a, b, c, n] = [0, 1, 2, 3].map(() => new Vector3()) as [
    Vector3,
    Vector3,
    Vector3,
    Vector3,
  ];
  const corners = ({ positions, index }: Patch, face: number) => {
    a.fromArray(positions, 3 * (index[face] as number));
    b.fromArray(positions, 3 * (index[face + 1] as number)).sub(a);
    c.fromArray(positions, 3 * (index[face + 2] as number)).sub(a);
    return n.crossVectors(b, c).length() / 2;
  };
  let area = 0;
  for (const patch of patches) {
    for (let i = 0; i < patch.index.length; i += 3) area += corners(patch, i);
  }
  const values = new Float32Array(count * 6);
  const gap = area / count;
  let [passed, made] = [0, 0];
  for (const patch of patches) {
    for (let i = 0; i < patch.index.length; i += 3) {
      passed += corners(patch, i);
      n.normalize();
      while (made < count && (made + 0.5) * gap < passed) {
        // Fractions of these two numbers fill a square evenly, and give the
        // same dots every time.
        let [u, v] = [(made * 0.7548776662) % 1, (made * 0.5698402909) % 1];
        if (u + v > 1) [u, v] = [1 - u, 1 - v];
        for (const [k, axis] of (["x", "y", "z"] as const).entries()) {
          values[6 * made + k] = a[axis] + u * b[axis] + v * c[axis];
          values[6 * made + 3 + k] = n[axis];
        }
        made += 1;
      }
    }
  }
  return { values, count: made };
}
