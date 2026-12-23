// Trees, palms, bushes and grass. A crown is a cloud of small flat pictures of
// leaves, lit as if it were round, which is far cheaper than real leaves.
import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  LOD,
  MathUtils,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SRGBColorSpace,
  type Texture,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvas, seeded } from "./surfaces.ts";
import type { Point } from "./track.ts";

/** This corner of a picture of leaves is bark, as a share of its width. */
const BARK = 0.1;

/** A picture with nothing round what is drawn on it, but no dark edges either. */
function cutOut(
  width: number,
  height: number,
  around: string,
  draw: (context: CanvasRenderingContext2D) => void,
): Texture {
  const { context } = canvas(width, height);
  draw(context);
  const { data } = context.getImageData(0, 0, width, height);
  const { r, g, b } = new Color(around).convertLinearToSRGB();
  for (let i = 0; i < data.length; i += 4) {
    // A canvas forgets the colour of what can't be seen, and smaller copies of
    // the picture would mix it in as black.
    const share = (data[i + 3] ?? 0) / 255;
    [r, g, b].forEach((level, k) => {
      data[i + k] = (data[i + k] ?? 0) * share + level * 255 * (1 - share);
    });
  }
  const texture = new DataTexture(new Uint8Array(data), width, height);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** One leaf, from its stem at 0, 0. */
function leaf(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
  colour: string,
) {
  context.save();
  context.translate(x, y);
  context.rotate(angle);
  context.fillStyle = colour;
  context.beginPath();
  context.moveTo(0, 0);
  context.quadraticCurveTo(length * 0.4, -length * 0.34, length, 0);
  context.quadraticCurveTo(length * 0.4, length * 0.34, 0, 0);
  context.fill();
  context.strokeStyle = "rgb(20 30 8 / 0.35)";
  context.lineWidth = 0.8;
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(length, 0);
  context.stroke();
  context.restore();
}

const twigs = () =>
  cutOut(256, 256, "#3b4a1c", (context) => {
    const random = seeded(77);
    for (let i = 0; i < 230; i++) {
      // Dark ones first, so that the bright ones lie on top.
      const share = i / 230;
      const away = 88 * Math.sqrt(random());
      const angle = random() * 6.28;
      const [x, y] = [
        141 + away * Math.cos(angle),
        141 + away * Math.sin(angle),
      ];
      const hue = 72 + random() * 26;
      const light = 17 + share * 25 + random() * 8;
      const colour = `hsl(${hue} ${38 + random() * 22}% ${light}%)`;
      const turn = angle + (random() - 0.5) * 2.2;
      leaf(context, x, y, turn, 18 + random() * 13, colour);
    }
    const bark = Math.ceil(BARK * 256);
    for (let x = 0; x < bark; x++) {
      context.fillStyle = `hsl(28 18% ${22 + random() * 18}%)`;
      context.fillRect(x, 0, 1, bark);
    }
  });

/** Puts every corner of a shape somewhere on the bark. */
function barked(shape: BufferGeometry, shade: number): BufferGeometry {
  const plain = shape.index ? shape.toNonIndexed() : shape;
  const places = plain.getAttribute("uv");
  for (let i = 0; i < places.count; i++) {
    places.setXY(
      i,
      BARK * (0.15 + 0.7 * places.getX(i)),
      BARK * (0.15 + 0.7 * places.getY(i)),
    );
  }
  const shades = new Float32Array(places.count * 3).fill(shade);
  plain.setAttribute("color", new Float32BufferAttribute(shades, 3));
  return plain;
}

/** A leaning branch that gets thinner towards its end. */
function branch(from: Vector3, to: Vector3, thick: number, thin: number) {
  const along = to.clone().sub(from);
  const shape = new CylinderGeometry(thin, thick, along.length(), 7, 1, true);
  const turn = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    along.clone().normalize(),
  );
  const middle = from.clone().add(to).multiplyScalar(0.5);
  shape.applyMatrix4(new Matrix4().compose(middle, turn, new Vector3(1, 1, 1)));
  return barked(shape, 1);
}

type Lobe = [x: number, y: number, z: number, radius: number];

/** Pictures of twigs, all over a few balls. */
function crown(
  lobes: Lobe[],
  each: number,
  size: number,
  random: () => number,
): BufferGeometry {
  const [corners, normals, places, shades]: number[][] = [[], [], [], []];
  const low = Math.min(...lobes.map(([, , z, radius]) => z - radius));
  const high = Math.max(...lobes.map(([, , z, radius]) => z + radius));
  const any = () =>
    new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
  for (const [x, y, z, radius] of lobes) {
    for (let i = 0; i < each; i++) {
      const out = any();
      const share = 0.5 + 0.5 * random();
      const at = new Vector3(x, y, z).addScaledVector(out, radius * share);
      const half = size * (0.38 + 0.24 * random());
      // Roughly facing outwards, so that few are seen from their thin side.
      const facing = out.clone().addScaledVector(any(), 0.75).normalize();
      const right = facing.clone().cross(any()).normalize();
      const up = facing.clone().cross(right);
      const light = out.addScaledVector(new Vector3(0, 0, 1), 0.35).normalize();
      // Little light gets inside or underneath.
      const height = MathUtils.clamp((at.z - low) / (high - low), 0, 1);
      const shade =
        (0.45 + 0.55 * height) * MathUtils.mapLinear(share, 0.5, 1, 0.5, 1.1);
      for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, -1],
        [1, 1],
        [-1, 1],
      ] as [number, number][]) {
        const corner = at
          .clone()
          .addScaledVector(right, a * half)
          .addScaledVector(up, b * half);
        corners?.push(corner.x, corner.y, corner.z);
        normals?.push(light.x, light.y, light.z);
        const place = (side: number) => BARK + ((1 - BARK) * (side + 1)) / 2;
        places?.push(place(a), place(b));
        shades?.push(shade, shade, shade);
      }
    }
  }
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(corners ?? [], 3));
  shape.setAttribute("normal", new Float32BufferAttribute(normals ?? [], 3));
  shape.setAttribute("uv", new Float32BufferAttribute(places ?? [], 2));
  shape.setAttribute("color", new Float32BufferAttribute(shades ?? [], 3));
  return shape;
}

function tree(each: number, size: number): BufferGeometry {
  const random = seeded(41);
  const lobes: Lobe[] = [
    [0, 0, 4.7, 1.75],
    [1.35, 0.5, 3.9, 1.35],
    [-1.2, 0.8, 4.1, 1.3],
    [-0.4, -1.35, 3.8, 1.3],
    [0.9, -0.9, 4.5, 1.2],
  ];
  const fork = new Vector3(0.05, 0.02, 1.9);
  return mergeGeometries([
    branch(new Vector3(), fork, 0.24, 0.16),
    ...lobes.map(([x, y, z]) =>
      branch(fork, new Vector3(x * 0.8, y * 0.8, z), 0.11, 0.03),
    ),
    crown(lobes, each, size, random),
  ]);
}

const bush = (each: number, size: number) =>
  crown(
    [
      [0, 0, 0.5, 0.62],
      [0.45, 0.25, 0.4, 0.45],
    ],
    each,
    size,
    seeded(12),
  );

const FROND = { length: 3.6, width: 1.05 };

const fronds = () =>
  cutOut(256, 128, "#46552a", (context) => {
    const random = seeded(9);
    context.strokeStyle = "#7d7a45";
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(26, 64);
    context.lineTo(250, 64);
    context.stroke();
    for (let x = 30; x < 250; x += 2.4) {
      const share = (x - 26) / 226;
      const reach = 62 * Math.sin(Math.min(share * 3.2 + 0.25, 1.6)) ** 0.7;
      for (const side of [1, -1]) {
        context.strokeStyle = `hsl(${74 + random() * 18} ${34 + random() * 18}% ${19 + random() * 17}%)`;
        context.lineWidth = 1.5 + random() * 0.9;
        context.beginPath();
        context.moveTo(x, 64);
        const tip = reach * (0.82 + random() * 0.2) * (1.1 - 0.45 * share);
        context.quadraticCurveTo(
          x + 7,
          64 + side * tip * 0.5,
          x + 17,
          64 + side * tip,
        );
        context.stroke();
      }
    }
    context.fillStyle = "#6e6047";
    context.fillRect(0, 0, 20, 20);
  });

function palm(count: number, segments: number): BufferGeometry {
  const random = seeded(31);
  const top = new Vector3(0.35, 0, 7.4);
  const bend = (share: number) =>
    new Vector3(0.35 * share ** 2, 0, 7.4 * share);
  const parts = Array.from({ length: 4 }, (_, i) =>
    branch(bend(i / 4), bend((i + 1) / 4), 0.2 - 0.02 * i, 0.18 - 0.02 * i),
  );
  const [corners, normals, places, shades]: number[][] = [[], [], [], []];
  for (let i = 0; i < count; i++) {
    const turn = (i / count) * 6.28 * 2.6 + random() * 0.4;
    const rise = MathUtils.lerp(1.15, -0.35, i / count) + random() * 0.15;
    const ahead = new Vector3(Math.cos(turn), Math.sin(turn), 0);
    const aside = new Vector3(-ahead.y, ahead.x, 0);
    const { length, width } = FROND;
    // It goes out and up, and then its own weight pulls it down.
    const at = (share: number) => {
      const out = length * share * Math.cos(rise * (1 - share));
      const up = length * (Math.sin(rise) * share - 0.62 * share ** 2.2);
      return top
        .clone()
        .addScaledVector(ahead, out)
        .add(new Vector3(0, 0, up));
    };
    for (let k = 0; k < segments; k++) {
      const [near, far] = [k / segments, (k + 1) / segments];
      for (const side of [1, -1]) {
        const edge = (share: number) =>
          at(share)
            .addScaledVector(aside, (side * width) / 2)
            .add(new Vector3(0, 0, -0.22));
        const [a, b, c, d] = [at(near), at(far), edge(near), edge(far)];
        for (const [point, u, w] of [
          [a, near, 0.5],
          [b, far, 0.5],
          [d, far, side > 0 ? 1 : 0],
          [a, near, 0.5],
          [d, far, side > 0 ? 1 : 0],
          [c, near, side > 0 ? 1 : 0],
        ] as [Vector3, number, number][]) {
          corners?.push(point.x, point.y, point.z);
          const light = ahead
            .clone()
            .multiplyScalar(0.4)
            .addScaledVector(aside, side * 0.25)
            .add(new Vector3(0, 0, 0.8));
          normals?.push(...light.normalize().toArray());
          places?.push(0.1 + 0.88 * u, w);
          const shade = 0.6 + 0.5 * u - 0.25 * (i / count);
          shades?.push(shade, shade, shade);
        }
      }
    }
  }
  const leaves = new BufferGeometry();
  leaves.setAttribute("position", new Float32BufferAttribute(corners ?? [], 3));
  leaves.setAttribute("normal", new Float32BufferAttribute(normals ?? [], 3));
  leaves.setAttribute("uv", new Float32BufferAttribute(places ?? [], 2));
  leaves.setAttribute("color", new Float32BufferAttribute(shades ?? [], 3));
  return mergeGeometries([...parts, leaves]);
}

const blades = () =>
  cutOut(256, 128, "#8b8250", (context) => {
    const random = seeded(3);
    for (let i = 0; i < 150; i++) {
      const x = 14 + random() * 228;
      const high = 34 + random() * 84;
      const lean = (random() - 0.5) * 56;
      context.strokeStyle = `hsl(${40 + random() * 26} ${20 + random() * 18}% ${30 + random() * 28}%)`;
      context.lineWidth = 1.4 + random() * 2;
      context.beginPath();
      // Upside down, because the picture isn't turned over like a photograph is.
      context.moveTo(x, 0);
      context.quadraticCurveTo(x + lean * 0.2, high * 0.6, x + lean, high);
      context.stroke();
    }
  });

/** Two upright pictures that cross each other. */
function tuft(): BufferGeometry {
  const [corners, places]: number[][] = [[], []];
  for (const [x, y] of [
    [0.3, 0.04],
    [-0.06, 0.3],
  ] as [number, number][]) {
    for (const [side, up] of [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 0],
      [1, 1],
      [-1, 1],
    ] as [number, number][]) {
      corners?.push(side * x, side * y, up * 0.3 - 0.02);
      places?.push((side + 1) / 2, up);
    }
  }
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(corners ?? [], 3));
  shape.setAttribute("uv", new Float32BufferAttribute(places ?? [], 2));
  // Lit like the ground it grows out of, so that it doesn't stand out.
  const up = (corners ?? []).map((_, i) => (i % 3 === 2 ? 1 : 0));
  shape.setAttribute("normal", new Float32BufferAttribute(up, 3));
  const shades = (corners ?? []).map((_, i) =>
    (corners?.[i - (i % 3) + 2] ?? 0) > 0.1 ? 1.1 : 0.55,
  );
  shape.setAttribute("color", new Float32BufferAttribute(shades, 3));
  return shape;
}

/** What each plant looks like close up, and from further away. */
const KINDS = {
  tree: {
    near: () => tree(30, 1.45),
    far: () => tree(8, 2.5),
    tint: [1.2, 1.18, 0.82],
  },
  bush: {
    near: () => bush(11, 0.95),
    far: () => bush(4, 1.4),
    tint: [1.3, 1.2, 0.85],
  },
  palm: {
    near: () => palm(17, 5),
    far: () => palm(9, 2),
    tint: [1.25, 1.25, 0.95],
  },
  grass: { near: tuft, far: undefined, tint: [1, 0.96, 0.8] },
} as const;
const PICTURES = { tree: twigs, bush: twigs, palm: fronds, grass: blades };

/** Plants are drawn a patch at a time, so that the ones out of sight cost nothing. */
const PATCH = 80;
/** From here on they are drawn in less detail, and grass not at all, m. */
export const FAR = 120;
/** Only cameras that also look at this layer see the grass. */
export const GRASS = 1;

/** Many copies of one plant, each a little different. */
export function plants(
  kind: keyof typeof KINDS,
  places: Point[],
  random: () => number,
): LOD[] {
  const { near, far, tint } = KINDS[kind];
  const isGrass = kind === "grass";
  const material = new MeshStandardMaterial({
    map: PICTURES[kind](),
    vertexColors: true,
    side: DoubleSide,
    roughness: 0.8,
    alphaTest: 0.4,
    alphaToCoverage: true,
  });
  // The back of a leaf is lit like its front, or half of them would be black.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      "#include <normal_fragment_begin>\nnormal = normalize(vNormal);\nnonPerturbedNormal = normal;",
    );
  };
  const patches = new Map<string, Point[]>();
  for (const place of places) {
    const [x, y] = [place.x, place.y].map((at) => Math.round(at / PATCH));
    const name = `${x} ${y}`;
    const patch = patches.get(name) ?? [];
    patch.push(place);
    patches.set(name, patch);
  }
  const shapes = [near(), far?.()];
  const up = new Vector3(0, 0, 1);
  return [...patches].map(([name, patch]) => {
    const [x = 0, y = 0] = name.split(" ").map((at) => Number(at) * PATCH);
    const looks = patch.map((place) => {
      const size = isGrass ? 0.6 + random() * 0.8 : 0.8 + random() * 0.6;
      const tall = size * (0.85 + random() * 0.35);
      const [r, g, b] = tint;
      const light = 0.75 + random() * 0.45;
      const dry = random() * 0.22;
      return {
        matrix: new Matrix4().compose(
          new Vector3(place.x - x, place.y - y, 0),
          new Quaternion().setFromAxisAngle(up, random() * 6.28),
          new Vector3(size, size, tall),
        ),
        colour: new Color(
          r * light * (1 + dry),
          g * light,
          b * light * (1 - dry),
        ),
      };
    });
    const levels = new LOD();
    levels.position.set(x, y, 0);
    shapes.forEach((shape, level) => {
      if (!shape) {
        // Too small to be seen from there.
        levels.addLevel(new Object3D(), FAR);
        return;
      }
      const mesh = new InstancedMesh(shape, material, patch.length);
      looks.forEach(({ matrix, colour }, index) => {
        mesh.setMatrixAt(index, matrix);
        mesh.setColorAt(index, colour);
      });
      mesh.castShadow = !isGrass;
      mesh.receiveShadow = true;
      if (isGrass) mesh.layers.set(GRASS);
      levels.addLevel(mesh, level * FAR);
    });
    return levels;
  });
}
