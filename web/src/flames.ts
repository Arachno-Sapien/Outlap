// Flames out of the exhausts while nitro burns.
import {
  AdditiveBlending,
  ConeGeometry,
  Mesh,
  type Object3D,
  ShaderMaterial,
} from "three";

/** How long and how wide a flame is at its largest, m. */
const LENGTH = 0.62;
const WIDTH = 0.075;

/** The ends of a model's pipes. The gas comes out along their own z. */
export function exhaustsOf(model: Object3D): Object3D[] {
  const pipes: Object3D[] = [];
  model.traverse((part) => {
    if (/^Exhaust_\d$/.test(part.name)) pipes.push(part);
  });
  return pipes;
}

/** Pale blue at the pipe, where it is hottest, and orange towards the tip. */
const makeFire = () =>
  new ShaderMaterial({
    vertexShader: `
      varying float along;
      varying float facing;
      void main() {
        along = uv.y;
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        facing = abs(dot(normalize(normalMatrix * normal), normalize(-seen.xyz)));
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      varying float along;
      varying float facing;
      void main() {
        vec3 colour = mix(vec3(0.35, 0.6, 1.6), vec3(1.5, 0.55, 0.12), smoothstep(0.25, 0.8, along));
        // Thin at its edges and its tip, so that no outline shows.
        float thick = smoothstep(0.05, 0.75, facing) * (1.0 - along);
        gl_FragColor = vec4(colour, thick);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });

export class Flames {
  readonly #flames: Mesh[];
  #clock = 0;

  constructor(pipes: Object3D[]) {
    // From its base at the pipe to its tip along z.
    const shape = new ConeGeometry(WIDTH, LENGTH, 16, 6, true)
      .translate(0, LENGTH / 2, 0)
      .rotateX(Math.PI / 2);
    const fire = makeFire();
    this.#flames = pipes.map((pipe) => {
      const flame = new Mesh(shape, fire);
      flame.visible = false;
      pipe.add(flame);
      return flame;
    });
  }

  /** Call every frame. With 0 seconds the flames stand still. */
  burn(isBurning: boolean, seconds: number) {
    this.#clock += seconds;
    this.#flames.forEach((flame, index) => {
      flame.visible = isBurning;
      const at = this.#clock * 50 + index * 2.1;
      const flicker = 0.8 + 0.13 * Math.sin(at) + 0.07 * Math.sin(at * 2.7);
      flame.scale.set(1, 1, flicker);
    });
  }
}
