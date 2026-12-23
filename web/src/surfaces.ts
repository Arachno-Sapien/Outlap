// What things are made of: photographs of real tarmac, earth, concrete and metal,
// and how each of them weathers. tools/shrink-materials.py says where they are from.
import {
  type BufferGeometry,
  CanvasTexture,
  Color,
  type ColorRepresentation,
  Float32BufferAttribute,
  type Material,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector2,
} from "three";

export function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  [element.width, element.height] = [width, height];
  const context = element.getContext("2d");
  if (!context) throw new Error("no 2D canvas");
  return { element, context };
}

/** Random numbers that are the same every time, so that things stay put. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** How wide each photograph is in real life, m, and its average colour. */
export const PHOTOS = {
  tarmac: [2, "#504642"],
  earth: [4, "#95744e"],
  grass: [2, "#4f3d15"],
  concrete: [2.7, "#8d8570"],
  sheet: [2, "#ffffff"],
} as const;
type Photo = keyof typeof PHOTOS;

const known = new Map<string, Texture>();

/**
 * A photograph, shared by everything that uses it. It is one plain colour until it
 * has been downloaded, and stays so if that fails.
 */
export function photo(name: Photo, kind: "" | "-bumps" = ""): Texture {
  const file = `${name}${kind}`;
  const before = known.get(file);
  if (before) return before;
  const { element, context } = canvas(1, 1);
  // This blue is what a flat surface looks like in a picture of bumps.
  context.fillStyle = kind ? "#8080ff" : PHOTOS[name][1];
  context.fillRect(0, 0, 1, 1);
  const texture = new Texture<HTMLCanvasElement | HTMLImageElement>(element);
  texture.needsUpdate = true;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  if (!kind) texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  // Shapes say where they are in metres.
  texture.repeat.setScalar(1 / PHOTOS[name][0]);
  known.set(file, texture);
  const image = new Image();
  image.addEventListener("load", () => {
    // It has another size now, so the graphics chip needs a new place for it.
    texture.dispose();
    texture.image = image;
    texture.needsUpdate = true;
  });
  image.src = `/look/${file}.webp`;
  return texture;
}

/** Soft blots of every size, light and dark, to break up anything that repeats. */
export function blots(): Texture {
  const before = known.get("blots");
  if (before) return before;
  const size = 256;
  const random = seeded(5);
  const total = new Float32Array(size * size);
  // Each layer of random values is twice as fine as the one before, and half as
  // strong. The values wrap round, so that the picture has no edges.
  for (let cells = 4, strength = 0.5; cells <= 128; cells *= 2, strength /= 2) {
    const grid = Array.from({ length: cells * cells }, random);
    const at = (x: number, y: number) =>
      grid[(y % cells) * cells + (x % cells)] ?? 0;
    const ease = (t: number) => t * t * (3 - 2 * t);
    for (let i = 0; i < total.length; i++) {
      const x = ((i % size) / size) * cells;
      const y = (Math.floor(i / size) / size) * cells;
      const [left, top] = [Math.floor(x), Math.floor(y)];
      const [u, w] = [ease(x - left), ease(y - top)];
      const upper = at(left, top) * (1 - u) + at(left + 1, top) * u;
      const lower = at(left, top + 1) * (1 - u) + at(left + 1, top + 1) * u;
      total[i] = (total[i] ?? 0) + strength * (upper * (1 - w) + lower * w);
    }
  }
  const { element, context } = canvas(size, size);
  const image = context.createImageData(size, size);
  total.forEach((value, i) => {
    const shade = 255 * Math.min(Math.max((value - 0.2) / 0.6, 0), 1);
    image.data.set([shade, shade, shade, 255], i * 4);
  });
  context.putImageData(image, 0, 0);
  const texture = new CanvasTexture(element);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  known.set("blots", texture);
  return texture;
}

/**
 * Adds to how a material works out its colour. `code` can change `diffuseColor`,
 * and `worn`, which makes it rougher above 0 and shinier below. `blot(place)` is a
 * soft random value from 0 to 1. `vMetres` is where it is on the surface.
 */
export function weather<M extends MeshStandardMaterial>(
  material: M,
  code: string,
  textures: Record<string, Texture> = {},
): M {
  const names = Object.keys(textures);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.blots = { value: blots() };
    for (const name of names) shader.uniforms[name] = { value: textures[name] };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec2 vMetres;\nattribute vec2 lane;\nvarying vec2 vLane;",
      )
      .replace(
        "#include <uv_vertex>",
        "#include <uv_vertex>\nvMetres = uv;\nvLane = lane;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 vMetres, vLane;
        uniform sampler2D ${["blots", ...names].join(", ")};
        float blot(vec2 place) { return texture2D(blots, place).r; }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>\nfloat worn = 0.0;\n${code}`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + worn, 0.05, 1.0);",
      );
  };
  // Three.js would take two of these for the same, because the code above is.
  material.customProgramCacheKey = () => code + names.join();
  return material;
}

/** A photographed surface that is this colour on average. */
export function made(
  of: Photo,
  color: ColorRepresentation,
  bumps = 1,
  rest: MeshStandardMaterialParameters = {},
): MeshStandardMaterial {
  const isMetal = of === "sheet";
  const tint = new Color(color);
  if (!isMetal) {
    const usual = new Color(PHOTOS[of][1]);
    tint.setRGB(tint.r / usual.r, tint.g / usual.g, tint.b / usual.b);
  }
  return new MeshStandardMaterial({
    color: tint,
    // The sheet's own photograph is of red paint, so only its shape is used.
    map: isMetal ? null : photo(of),
    normalMap: photo(of, "-bumps"),
    normalScale: new Vector2(bumps, bumps),
    roughness: isMetal ? 0.5 : 0.92,
    metalness: isMetal ? 0.25 : 0,
    ...rest,
  });
}

/** Tarmac in the sun for years, with darker and paler patches. */
export const OLD_TARMAC = `
  float old = blot(vMetres / 41.0) * 0.6 + blot(vMetres.yx / 9.7) * 0.4;
  diffuseColor.rgb *= 0.62 + 0.76 * old;
  #ifndef PLAIN
    // Half of the photograph's own contrast, and the usual colour of the rest.
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * vec3(0.0802, 0.0612, 0.0545), 0.45);
    // The same photograph again, larger, so that nobody sees it repeat.
    diffuseColor.rgb *= 0.5 + 0.5 * texture2D(map, vMetres.yx * 0.137).g / 0.061;
  #endif
  worn = 0.25 * (old - 0.6);`;

/**
 * What materials were like before they were made plain. Not in their `userData`,
 * because a car file that a player opens can put anything in there.
 */
const whole = new WeakMap<Material, { bumps: Texture | null; coat: number }>();

/**
 * Leaves out what a weak graphics chip can't afford: bumps, lacquer and the finer
 * half of every pattern.
 */
export function simplify(material: Material, isPlain: boolean) {
  if (!(material instanceof MeshStandardMaterial)) return;
  const coated =
    material instanceof MeshPhysicalMaterial ? material : undefined;
  const { bumps, coat } = whole.get(material) ?? {
    bumps: material.normalMap,
    coat: coated?.clearcoat ?? 0,
  };
  whole.set(material, { bumps, coat });
  material.normalMap = isPlain ? null : bumps;
  if (coated) coated.clearcoat = isPlain ? 0 : coat;
  material.defines ??= {};
  if (isPlain) material.defines.PLAIN = "";
  else delete material.defines.PLAIN;
  material.needsUpdate = true;
}

/** White paint that cars have driven off the tops of the stones. */
export const wornPaint = () =>
  weather(
    made("tarmac", 0xffffff, 0.6, { transparent: true, roughness: 0.7 }),
    `float stone = diffuseColor.g * (0.5 + 1.1 * blot(vMetres / 3.1));
    diffuseColor.a = 1.0 - 0.9 * smoothstep(0.75, 1.7, stone);
    diffuseColor.rgb = vec3(0.7, 0.69, 0.64) * (0.7 + 0.35 * blot(vMetres / 1.7));`,
  );

/** Dirt that runs down a wall and collects near the ground. */
export const GRIME = `
  float streaks = blot(vec2(vMetres.x * 0.9, vMetres.y * 0.06)) * blot(vMetres * 0.13);
  diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(0.2, 0.75, streaks);
  diffuseColor.rgb *= mix(vec3(0.62, 0.54, 0.45), vec3(1.0), smoothstep(-0.1, 0.55, vMetres.y + 0.3 * blot(vMetres * 0.4)));`;

/**
 * Lays photographs flat on every side of a shape, in metres. Upright sides get
 * their height as the second number, which is what GRIME goes by.
 */
export function inMetres(shape: BufferGeometry): BufferGeometry {
  const plain = shape.index ? shape.toNonIndexed() : shape;
  const at = plain.getAttribute("position");
  const normal = plain.getAttribute("normal");
  const places: number[] = [];
  for (let i = 0; i < at.count; i++) {
    // All three corners go by the first one's side, so that none is torn apart.
    const first = i - (i % 3);
    const [nx, ny, nz] = [
      Math.abs(normal.getX(first)),
      Math.abs(normal.getY(first)),
      Math.abs(normal.getZ(first)),
    ];
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    if (nz > Math.max(nx, ny)) places.push(x, y);
    else places.push(nx > ny ? y : x, z);
  }
  plain.setAttribute("uv", new Float32BufferAttribute(places, 2));
  return plain;
}
