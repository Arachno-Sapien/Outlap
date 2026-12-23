// Smoke from tyres that slide, and dust from the ones on the grass. Each puff is one
// soft round picture that grows, slows down and fades away.
import {
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
  type Vector3,
} from "three";
import { blots } from "./surfaces.ts";

/** Puffs in the air at once. The oldest makes way for a new one. */
const MOST = 220;
/** How long a puff lasts, s. */
const LIFE = 1.5;

interface Puff {
  at: Vector3;
  speed: Vector3;
  /** Seconds left. */
  left: number;
  strength: number;
}

export class Smoke {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  readonly #puffs: (Puff | undefined)[] = Array.from({ length: MOST });
  #next = 0;

  constructor() {
    const shape = new BufferGeometry();
    shape.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(MOST * 3), 3),
    );
    // How wide it is, how thick, whether it is dust, and a number of its own.
    shape.setAttribute(
      "puff",
      new BufferAttribute(new Float32Array(MOST * 4), 4),
    );
    const material = new ShaderMaterial({
      uniforms: { blots: { value: blots() }, high: { value: 1 } },
      vertexShader: `
        attribute vec4 puff;
        uniform float high;
        varying vec3 vPuff;
        void main() {
          vPuff = puff.yzw;
          vec4 seen = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = puff.x * high * projectionMatrix[1][1] / max(-seen.z, 0.4);
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: `
        uniform sampler2D blots;
        varying vec3 vPuff;
        void main() {
          vec2 at = gl_PointCoord - 0.5;
          float turn = vPuff.z * 6.28;
          vec2 turned = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * at;
          float thick = texture2D(blots, turned * 0.32 + vPuff.z * 7.0).r;
          float round = 1.0 - smoothstep(0.1, 0.5, length(at) + 0.22 * (0.5 - thick));
          // Lit from above, so the lower half is darker.
          vec3 light = mix(vec3(0.86, 0.87, 0.9), vec3(0.5, 0.39, 0.26), vPuff.y);
          gl_FragColor = vec4(light * (0.92 - 0.5 * at.y - 0.25 * thick), round * vPuff.x * (0.35 + 0.9 * thick));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new Points(shape, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** Lets go of one puff. `kind` is 0 for smoke and 1 for dust. */
  puff(at: Vector3, speed: Vector3, kind: 0 | 1, strength: number) {
    const index = this.#next;
    this.#next = (index + 1) % MOST;
    this.#puffs[index] = { at, speed, left: LIFE, strength };
    const look = this.points.geometry.getAttribute("puff");
    look.setZ(index, kind);
    look.setW(index, Math.random());
  }

  clear() {
    this.#puffs.fill(undefined);
  }

  /** `high` is the height of the picture in dots. */
  move(seconds: number, high: number) {
    this.points.material.uniforms.high = { value: high / 2 };
    const place = this.points.geometry.getAttribute("position");
    const look = this.points.geometry.getAttribute("puff");
    this.#puffs.forEach((puff, index) => {
      if (puff) puff.left -= seconds;
      if (!puff || puff.left <= 0) {
        this.#puffs[index] = undefined;
        look.setXY(index, 0, 0);
        return;
      }
      puff.speed.multiplyScalar(Math.exp(-2.2 * seconds));
      puff.at.addScaledVector(puff.speed, seconds);
      const age = 1 - puff.left / LIFE;
      const wide = 0.35 + 2.3 * age ** 0.7;
      place.setXYZ(index, puff.at.x, puff.at.y, puff.at.z + 0.24 * wide);
      const thick = Math.min(age * 9, 1) * (1 - age) ** 1.6;
      look.setXY(index, wide, puff.strength * thick);
    });
    place.needsUpdate = look.needsUpdate = true;
  }
}
