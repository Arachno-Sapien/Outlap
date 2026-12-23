// The sky, the clouds and the sun.
import {
  BackSide,
  Color,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from "three";

/** Where the sun is: a dry afternoon in the south of India. */
export const SUN = new Vector3(-0.52, 0.42, 0.74).normalize();
export const HORIZON = new Color(0xc9d8e2);
const ZENITH = new Color(0x2f6fb4);

// Clouds are layers of smooth noise on a flat sheet high above the ground. Only
// what is above a threshold shows, and the side towards the sun is brighter.
const FRAGMENT = `
  varying vec3 vWay;
  uniform vec3 sun, horizon, zenith;
  uniform float time, clouds;
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float layers(vec2 p) {
    float sum = 0.0, size = 0.5;
    for (int i = 0; i < 5; i++) {
      sum += size * noise(p);
      p = mat2(1.6, 1.2, -1.2, 1.6) * p;
      size *= 0.5;
    }
    return sum;
  }
  void main() {
    vec3 way = normalize(vWay);
    float up = max(way.z, 0.0);
    vec3 colour = mix(horizon, zenith, pow(up, 0.55));
    float towards = max(dot(way, sun), 0.0);
    colour += vec3(1.0, 0.86, 0.62) * (0.22 * pow(towards, 6.0) + 0.5 * pow(towards, 90.0));
    if (clouds > 0.5 && way.z > 0.02) {
      vec2 at = way.xy / (way.z + 0.12) * 1.5 + time * vec2(0.006, 0.003);
      float thick = smoothstep(0.5, 0.78, layers(at));
      float lit = layers(at + sun.xy * 0.18);
      vec3 cloud = mix(vec3(1.0, 0.99, 0.96), vec3(0.66, 0.71, 0.78), smoothstep(0.35, 0.85, lit));
      colour = mix(colour, cloud, thick * smoothstep(0.02, 0.2, way.z) * 0.92);
      colour += vec3(1.0, 0.9, 0.7) * pow(towards, 24.0) * 0.25 * (1.0 - thick);
    }
    colour += vec3(1.0, 0.93, 0.78) * smoothstep(0.9993, 0.9997, towards) * 4.0;
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Sky {
  readonly dome: Mesh<SphereGeometry, ShaderMaterial>;

  constructor() {
    const material = new ShaderMaterial({
      uniforms: {
        sun: { value: SUN },
        horizon: { value: HORIZON },
        zenith: { value: ZENITH },
        time: { value: 0 },
        clouds: { value: 1 },
      },
      vertexShader: `
        varying vec3 vWay;
        void main() {
          vWay = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: FRAGMENT,
      side: BackSide,
      depthWrite: false,
    });
    this.dome = new Mesh(new SphereGeometry(1000, 32, 20), material);
    this.dome.frustumCulled = false;
    // Drawn first, so that everything else covers it.
    this.dome.renderOrder = -1;
  }

  set hasClouds(on: boolean) {
    this.#uniform("clouds").value = on ? 1 : 0;
  }

  /** Lets the clouds drift. */
  move(seconds: number) {
    this.#uniform("time").value += seconds;
  }

  #uniform(name: string): { value: number } {
    return this.dome.material.uniforms[name] as { value: number };
  }

  /** What shiny things see when they look round: this sky over grey ground. */
  reflection(renderer: WebGLRenderer): Texture {
    const scene = new Scene();
    const ground = new Mesh(
      new PlaneGeometry(1800, 1800),
      new MeshBasicMaterial({ color: 0x5d5c58 }),
    );
    ground.position.z = -3;
    scene.add(this.dome, ground);
    const maker = new PMREMGenerator(renderer);
    const { texture } = maker.fromScene(scene, 0, 0.1, 1500);
    maker.dispose();
    ground.geometry.dispose();
    ground.material.dispose();
    return texture;
  }
}
