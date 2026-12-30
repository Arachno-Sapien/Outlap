// What the game's own cars are finished in: lacquered paint, woven carbon, worn
// tyres and cloth. The model only says which colour goes where. The patterns are
// worked out from the place on the car, so the file needs no pictures.
import {
  type BufferGeometry,
  CanvasTexture,
  type Material,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  RepeatWrapping,
  type Texture,
  Vector3,
  Vector4,
} from "three";
import { behind } from "./mirrors.ts";
import { blots, canvas } from "./surfaces.ts";

const TOOLS = `
  varying vec3 vPlace, vSide;
  varying mat3 vTurn;
  uniform sampler2D blots;
  vec3 tilt = vec3(0.0);
  float blot(vec2 place) { return texture2D(blots, place).r; }
  // The surface as a flat sheet, by the axis that it faces most.
  vec2 sheetAt(vec3 place) {
    vec3 side = abs(vSide);
    return side.x > max(side.y, side.z) ? place.zy : side.y > side.z ? place.xz : place.xy;
  }
  vec3 fromSheet(vec2 way) {
    vec3 side = abs(vSide);
    return side.x > max(side.y, side.z) ? vec3(0.0, way.y, way.x) : side.y > side.z ? vec3(way.x, 0.0, way.y) : vec3(way, 0.0);
  }
  /** Which way a surface leans if blots stand out of it. */
  vec2 bumpy(vec2 at, float size) {
    vec2 place = at / size;
    float here = blot(place);
    return vec2(here - blot(place + vec2(0.006, 0.0)), here - blot(place + vec2(0.0, 0.006))) / 0.006;
  }
  float worn = 0.0;
  // How much of the lacquer is under dust, and how uneven it dried.
  float matt = 0.0;
  vec3 peel = vec3(0.0);`;

/**
 * Adds a pattern to a material. `code` can change `diffuseColor`, `worn` for how
 * rough it is, and `tilt` for which way the surface leans. `matt` and `peel` do the
 * same for the lacquer on top.
 */
function patterned<M extends MeshStandardMaterial>(
  material: M,
  code: string,
  uniforms: Record<string, { value: unknown }> = {},
  declared = "",
  isGlove = false,
): M {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { blots: { value: blots() } });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\n${isGlove ? WRIST : ""}varying vec3 vPlace, vSide;\nvarying mat3 vTurn;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\nvPlace = position;\nvSide = normal;\nvTurn = normalMatrix;\n${isGlove ? "transformed = bent(transformed, position);" : ""}`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>\n${isGlove ? "objectNormal = bent(objectNormal, position);" : ""}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${TOOLS}\n${declared}`)
      .replace("#include <map_fragment>", `#include <map_fragment>\n${code}`)
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + worn, 0.04, 1.0);",
      )
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\nnormal = normalize(normal + vTurn * tilt);",
      )
      .replace(
        "#include <clearcoat_normal_fragment_maps>",
        "#include <clearcoat_normal_fragment_maps>\n#ifdef USE_CLEARCOAT\nclearcoatNormal = normalize(clearcoatNormal + vTurn * peel);\n#endif",
      )
      .replace(
        "#include <lights_physical_fragment>",
        "#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - matt;\n#endif",
      );
  };
  material.customProgramCacheKey = () => `${declared}${code}${isGlove}`;
  return material;
}

/**
 * Turns the part of a glove that goes along with the arm. It turns a little more
 * with every step from the hand to the sleeve, so that the wrist bends in a curve
 * and keeps its thickness.
 */
const WRIST = `
  uniform vec4 bend;
  uniform vec3 arm;
  vec3 bent(vec3 way, vec3 at) {
    float held = smoothstep(0.025, 0.09, dot(at, arm));
    vec4 turn = normalize(mix(vec4(0.0, 0.0, 0.0, 1.0), bend, held));
    return way + 2.0 * cross(turn.xyz, cross(turn.xyz, way) + turn.w * way);
  }
`;

/** Bundles of fibres that go over two and under two, 2.6 mm wide. */
const WEAVE = `
  // From further away it is one dark grey, or it would flicker.
  diffuseColor.rgb = vec3(0.021);
  #ifndef PLAIN
    vec2 tow = sheetAt(vPlace) / 0.0026;
    vec2 inside = fract(tow) - 0.5;
    float over = step(mod(floor(tow.x) - floor(tow.y), 4.0), 1.5);
    float near = 1.0 - smoothstep(0.3, 0.9, max(fwidth(tow.x), fwidth(tow.y)));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.012), vec3(0.034), over), near);
    tilt = near * fromSheet(over > 0.5 ? vec2(inside.x * 0.7, 0.0) : vec2(0.0, inside.y * 0.7));
  #endif`;

/** Threads, and the creases of something that has been worn. */
const CLOTH = `
  #ifndef PLAIN
    vec2 place = sheetAt(vPlace);
    vec2 thread = place / 0.0011;
    float near = 1.0 - smoothstep(0.35, 0.9, max(fwidth(thread.x), fwidth(thread.y)));
    vec2 ribs = sin(thread * 6.2832);
    diffuseColor.rgb *= 1.0 + 0.22 * near * ribs.x * ribs.y;
    diffuseColor.rgb *= 0.84 + 0.34 * blot(place / 0.31);
    tilt = fromSheet(near * 0.12 * ribs.yx + 0.05 * bumpy(place, 0.42) + 0.016 * bumpy(place.yx, 0.13).yx);
  #endif`;

/** Metal that has been handled, and got hot. Fine scratches all run one way. */
const BRUSHED = `
  vec2 place = sheetAt(vPlace);
  float scratched = blot(vec2(place.x * 2.3, place.y * 61.0));
  diffuseColor.rgb *= 0.78 + 0.4 * scratched;
  float heat = blot(place / 0.47);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0, 0.86, 0.66), 0.6 * smoothstep(0.5, 0.8, heat));
  worn = 0.3 * scratched - 0.1;`;

/**
 * What a car has picked up on the road. It lies thickest near the ground, where the
 * wheels throw it, and dulls the lacquer. Height is y in the model's own axes.
 */
const DUST = `
  float low = 1.0 - smoothstep(0.1, 0.62, vPlace.y + 0.3 * blot(place / 0.8) - 0.12);
  float dust = low * (0.25 + 0.75 * blot(vec2(place.x / 0.5, place.y / 0.16)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.145, 0.115), 0.42 * dust);
  worn += 0.4 * dust;
  matt = 0.85 * dust;`;

/** Flakes of metal in the paint, under lacquer that never dries quite flat. */
const LACQUER = `
  vec2 place = sheetAt(vPlace);
  diffuseColor.rgb *= 0.95 + 0.1 * blot(place / 0.06);
  worn = 0.1 * blot(place / 0.9);
  #ifndef PLAIN
    // In all three directions, or the flakes would line up in rows on a slope.
    vec3 grain = vPlace / 0.0014;
    vec3 step3 = fwidth(grain);
    float near = 1.0 - smoothstep(0.4, 1.2, max(step3.x, max(step3.y, step3.z)));
    vec3 cell = fract(floor(grain) * vec3(0.1031, 0.103, 0.0973));
    cell += dot(cell, cell.yxz + 33.33);
    tilt = near * 0.12 * (fract((cell.xxy + cell.yxx) * cell.zyx) - 0.5);
    peel = 0.0007 * fromSheet(bumpy(place, 0.09));
  #endif
  ${DUST}`;

/** Paint without metal in it, for stripes and small parts. */
const SOLID = `
  vec2 place = sheetAt(vPlace);
  worn = 0.08 * blot(place / 0.9);
  ${DUST}`;

/** Glass lets less through the more it is seen from the side. */
const WINDOW = `
  float edge = 1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)));
  diffuseColor.a = mix(opacity, 0.96, pow(edge, 4.0));`;

/**
 * The road behind, if somebody has drawn it. Across the mirrors is x, with the left
 * one above 0, and `pane` is the inner and outer edge, the bottom and the top.
 */
const BEHIND = `
  if (isLive > 0.5) {
    float out01 = (abs(vPlace.x) - pane.x) / (pane.y - pane.x);
    vec2 at = vec2(0.5 + 0.5 * sign(vPlace.x) * out01, (vPlace.y - pane.z) / (pane.w - pane.z));
    totalEmissiveRadiance = 0.82 * texture2D(picture, clamp(at, 0.0, 1.0)).rgb;
    diffuseColor.rgb = vec3(0.0);
  }`;

const TYRE = `
  // Across the tyre is x. The rest is how far out and how far round.
  float out01 = length(vPlace.yz) / tyre.x;
  // It starts again at one place, which would show as a line. Half a turn further
  // on the pattern is the same, so there the other way of counting is used.
  float round = atan(vPlace.y, vPlace.z), other = atan(-vPlace.y, -vPlace.z);
  if (fwidth(round) > fwidth(other) + 0.01) round = other;
  float flank = smoothstep(0.35, 0.75, abs(vSide.x));
  vec2 tread = vec2(round / 3.14159265, vPlace.x);
  // Rubber that has been scrubbed off lies in short rolls across the tread.
  float scrubbed = blot(tread * vec2(5.0, 2.2)) * 0.6 + blot(tread * vec2(13.0, 5.0)) * 0.4;
  vec3 top = mix(vec3(0.021, 0.02, 0.02), vec3(0.062, 0.058, 0.054), smoothstep(0.3, 0.75, scrubbed));
  vec3 wall = vec3(0.017) * (0.8 + 0.5 * blot(vec2(tread.x * 2.0, out01 * 1.7)));
  // The tread gathers dust, and turns brown at its edges.
  top = mix(top, vec3(0.075, 0.062, 0.048), 0.35 * smoothstep(0.55, 1.0, abs(vPlace.x) / tyre.y));
  diffuseColor.rgb = mix(top, wall, flank);
  worn = mix(0.0, -0.3, flank);
  tilt = vec3((1.0 - flank) * 0.05 * bumpy(vec2(tread.x * 0.2, tread.y), 0.05).y, 0.0, 0.0);
  float ridge = smoothstep(0.62, 0.66, out01) * (1.0 - smoothstep(0.7, 0.74, out01));
  tilt += flank * ridge * 0.35 * sin(out01 * 420.0) * vec3(0.0, vPlace.y, vPlace.z) / tyre.x;
  // Letters go round twice, with their tops outwards.
  float turn = (vSide.x > 0.0 ? round : -round) / 3.14159265;
  vec2 at = vec2(turn, (out01 - 0.845) / 0.1);
  float letters = at.y > 0.0 && at.y < 1.0 ? texture2D(words, at).r * flank : 0.0;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.55), 0.9 * letters);`;

let wordsBefore: Texture | undefined;
/** What is written on the side of a tyre. The make and the size are made up. */
function words(): Texture {
  if (wordsBefore) return wordsBefore;
  const { element, context } = canvas(2048, 64);
  context.fillStyle = "#000";
  context.fillRect(0, 0, 2048, 64);
  context.fillStyle = "#fff";
  context.textBaseline = "middle";
  context.font = "italic 900 66px system-ui, sans-serif";
  context.letterSpacing = "10px";
  context.fillText("OUTLAP", 60, 36);
  context.font = "700 34px system-ui, sans-serif";
  context.letterSpacing = "5px";
  context.fillText("GRIP 7 SLICK", 470, 36);
  wordsBefore = new CanvasTexture(element);
  wordsBefore.wrapS = RepeatWrapping;
  wordsBefore.anisotropy = 8;
  return wordsBefore;
}

/** The edges of the left mirror: inner, outer, bottom and top. */
function paneOf(shape: BufferGeometry): Vector4 {
  const pane = new Vector4(Infinity, -Infinity, Infinity, -Infinity);
  const at = shape.getAttribute("position");
  for (let i = 0; i < at.count; i++) {
    const [out, up] = [Math.abs(at.getX(i)), at.getY(i)];
    pane.x = Math.min(pane.x, out);
    pane.y = Math.max(pane.y, out);
    pane.z = Math.min(pane.z, up);
    pane.w = Math.max(pane.w, up);
  }
  return pane;
}

/** A coat of lacquer over whatever is underneath. */
const coated = (from: MeshStandardMaterial, roughness: number) =>
  new MeshPhysicalMaterial({
    color: from.color,
    roughness,
    metalness: from.metalness,
    clearcoat: 0.7,
    clearcoatRoughness: 0.05,
  });

const FINISHES: Record<
  string,
  (from: MeshStandardMaterial, mesh: Mesh) => MeshStandardMaterial
> = {
  crimson: (from) => {
    const paint = patterned(coated(from, 0.46), LACQUER);
    paint.metalness = 0.32;
    return paint;
  },
  chalk: (from) => patterned(coated(from, 0.5), SOLID),
  marking: (from) => patterned(coated(from, 0.5), SOLID),
  visor: (from) => coated(from, 0.2),
  glass: (from) => patterned(from.clone(), WINDOW),
  lens: (from) => patterned(from.clone(), WINDOW),
  mirror: (from, { geometry }) =>
    patterned(
      from.clone(),
      BEHIND,
      { ...behind, pane: { value: paneOf(geometry) } },
      "uniform sampler2D picture;\nuniform float isLive;\nuniform vec4 pane;",
    ),
  tail: (from) => {
    // Red plastic over the lamp, which can be seen while it is off too.
    const lamp = coated(from, 0.3);
    lamp.color.setRGB(0.2, 0.008, 0.007);
    return lamp;
  },
  carbon: (from) => {
    const woven = patterned(coated(from, 0.5), WEAVE);
    [woven.clearcoat, woven.clearcoatRoughness] = [0.35, 0.16];
    return woven;
  },
  suit: (from) => patterned(from.clone(), CLOTH),
  metal: (from) => patterned(from.clone(), BRUSHED),
  gunmetal: (from) => patterned(from.clone(), BRUSHED),
  rubber: (from, mesh) => {
    mesh.geometry.computeBoundingBox();
    const { x = 0.1, y = 0.2 } = mesh.geometry.boundingBox?.max ?? {};
    return patterned(
      from.clone(),
      TYRE,
      { tyre: { value: [y, x] }, words: { value: words() } },
      "uniform vec2 tyre;\nuniform sampler2D words;",
    );
  },
};

/**
 * How each glove is bent, and which way its arm went off as it was made. Not in the
 * `userData` of anything, because a car file can put whatever it likes in there.
 */
export const wrists = new WeakMap<
  Material,
  { bend: Quaternion; arm: Vector3 }
>();
const finished = new WeakSet<Object3D>();

/** The name comes out of a file, so it could be one that every object has. */
const finishFor = (name: string) =>
  Object.hasOwn(FINISHES, name) ? FINISHES[name] : undefined;

/** Cloth in the car's own colours, on a wrist that `bendWrist` can bend. */
function glove(from: MeshStandardMaterial, hand: Object3D, elbow: Object3D) {
  const cloth = from.clone();
  Object.assign(cloth, { roughness: 0.86, metalness: 0 });
  const bend = new Quaternion();
  const arm = hand
    .worldToLocal(elbow.getWorldPosition(new Vector3()))
    .normalize();
  wrists.set(cloth, { bend, arm });
  const uniforms = { bend: { value: bend }, arm: { value: arm } };
  return patterned(cloth, CLOTH, uniforms, "", true);
}

/** Lets the end of a glove follow the arm, which comes from `elbow` in the world. */
export function bendWrist(hand: Object3D, elbow: Vector3) {
  const now = hand.worldToLocal(elbow.clone()).normalize();
  hand.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const wrist = wrists.get(part.material);
    wrist?.bend.setFromUnitVectors(wrist.arm, now);
  });
}

/** Gives a model made by tools/build.ts its real materials. */
export function finish(model: Object3D) {
  // It comes back whenever the player goes back to one of the game's cars.
  if (finished.has(model)) return;
  finished.add(model);
  const done = new Map<string, MeshStandardMaterial>();
  model.updateMatrixWorld(true);
  model.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const from = part.material;
    if (!(from instanceof MeshStandardMaterial)) return;
    // Tyres of different sizes can't share one.
    const [, side] = /^Hand_([LR])_/.exec(part.name) ?? [];
    const elbow = side && model.getObjectByName(`Forearm_${side}`);
    const key = side ?? (from.name === "rubber" ? part.uuid : "");
    const name = `${key} ${from.name}`;
    const made =
      done.get(name) ??
      (elbow && part.parent
        ? glove(from, part.parent, elbow)
        : finishFor(from.name)?.(from, part));
    if (!made) return;
    made.name = from.name;
    done.set(name, made);
    part.material = made;
  });
}
