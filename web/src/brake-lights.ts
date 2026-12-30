// The rear lamps, which light up while the car brakes.
import {
  AdditiveBlending,
  Box3,
  Color,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
} from "three";

const RED = new Color(1, 0.01, 0.004);
/** Any brighter and the camera would see them as orange. */
const BRIGHT = { off: 0.07, on: 1.3 };
/** How far the glow reaches, to the sides and up, m. */
const REACH = new Vector2(0.14, 0.17);
/**
 * It begins this far inside the ends of a lamp, m. Lamps go round the corners of a
 * tail, and further out the glow would hang in the air beside the car.
 */
const INSET = 0.13;

export class BrakeLights {
  readonly #lamps = new Set<MeshStandardMaterial>();
  readonly #glows: Mesh[] = [];

  /** Finds the lamps by what they are made of, as tools/build.ts calls it. */
  constructor(body: Object3D) {
    body.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const { material } = part;
      if (!(material instanceof MeshStandardMaterial)) return;
      if (material.name !== "tail") return;
      this.#lamps.add(material);
    });
    body.traverse((part) => {
      if (part instanceof Mesh && this.#lamps.has(part.material)) {
        this.#glows.push(...roundLamps(part));
      }
    });
    this.show(false);
  }

  show(areOn: boolean) {
    for (const lamp of this.#lamps) {
      lamp.emissive.copy(RED);
      lamp.emissiveIntensity = areOn ? BRIGHT.on : BRIGHT.off;
    }
    for (const glow of this.#glows) glow.visible = areOn;
  }
}

/** One glow for a lamp in the middle, or two for a pair. In glTF's axes. */
function roundLamps(lamps: Mesh): Mesh[] {
  const at = lamps.geometry.getAttribute("position");
  const [left, right] = [new Box3(), new Box3()];
  const point = new Vector3();
  let isPair = true;
  for (let i = 0; i < at.count; i++) {
    point.fromBufferAttribute(at, i);
    if (Math.abs(point.x) < 0.06) isPair = false;
    (point.x > 0 ? left : right).expandByPoint(point);
  }
  const boxes = isPair ? [left, right] : [left.union(right)];
  return boxes
    .filter((box) => !box.isEmpty())
    .map((box) => {
      const [size, middle] = [new Vector3(), new Vector3()];
      box.getSize(size);
      box.getCenter(middle);
      const half = new Vector2(Math.max(size.x / 2 - INSET, 0), size.y / 2);
      const wide = half.clone().add(REACH);
      const glow = new Mesh(
        // It faces backwards, and stands just behind the lamp.
        new PlaneGeometry(2 * wide.x, 2 * wide.y).rotateY(Math.PI),
        makeGlow(half),
      );
      glow.position.set(middle.x, middle.y, box.min.z - 0.02);
      glow.renderOrder = 4;
      lamps.add(glow);
      return glow;
    });
}

const makeGlow = (half: Vector2) =>
  new ShaderMaterial({
    uniforms: {
      half2: { value: half },
      red: { value: RED },
      reach: { value: REACH },
    },
    vertexShader: `
      varying vec2 at;
      varying float facing;
      void main() {
        at = position.xy;
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        facing = max(dot(normalize(normalMatrix * normal), normalize(-seen.xyz)), 0.0);
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      uniform vec2 half2;
      uniform vec3 red;
      uniform vec2 reach;
      varying vec2 at;
      varying float facing;
      void main() {
        float away = length(max(abs(at) - half2, 0.0) / reach);
        gl_FragColor = vec4(red, 0.55 * facing * facing * pow(max(1.0 - away, 0.0), 2.2));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
