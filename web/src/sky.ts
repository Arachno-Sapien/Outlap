// The sky, the sun and the light they give. Both the picture and the light come from
// the same photograph, so that things look as if they stood under that sky.
import {
  BackSide,
  Color,
  LinearFilter,
  LoadingManager,
  Mesh,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
  type WebGLRenderer,
} from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

/** How high the sun is in the photograph, and which way, rad. */
const PHOTO_SUN = { height: 0.836, bearing: 2.5437 };
/** Which way the sun is in the game, measured from straight ahead at the start. */
const BEARING = -1.95;
export const SUN = new Vector3(
  Math.cos(PHOTO_SUN.height) * Math.cos(BEARING),
  Math.cos(PHOTO_SUN.height) * Math.sin(BEARING),
  Math.sin(PHOTO_SUN.height),
);
/** How bright the sun is, in the units of the photograph. */
export const SUNLIGHT = { color: new Color(1, 0.955, 0.86), strength: 4.4 };
/** The light from the rest of the sky, and what the ground throws back. */
export const SKYLIGHT = [
  new Color(0.64, 0.72, 1),
  new Color(0.26, 0.24, 0.21),
  2.3,
] as const;
export const HORIZON = new Color(0.52, 0.565, 0.66);
const ZENITH = new Color(0.07, 0.13, 0.32);
/** The same as RANGE in tools/shrink-materials.py. */
const RANGE = 6;

const VERTEX = `
  varying vec3 vWay;
  void main() {
    vWay = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

/** Where to look in a photograph that goes all the way round. */
const PLACE = `
  varying vec3 vWay;
  uniform sampler2D photo;
  const float TURN = ${(BEARING - PHOTO_SUN.bearing).toFixed(4)};
  float around(vec3 way) { return fract((TURN - atan(way.y, way.x)) / 6.283185); }`;

const SEEN = `
  ${PLACE}
  uniform vec3 sun, horizon, zenith;
  uniform float hasPhoto;
  void main() {
    vec3 way = normalize(vWay);
    float up = max(way.z, 0.0);
    vec3 colour = mix(horizon, zenith, pow(up, 0.55));
    if (hasPhoto > 0.5) {
      vec3 light = texture2D(photo, vec2(around(way), asin(up) / 1.570796)).rgb * ${RANGE.toFixed(1)};
      // Haze hides the line where the photograph ends.
      colour = mix(horizon, light, smoothstep(0.0, 0.09, way.z));
    }
    // A photograph can't hold how bright the sun is.
    colour += vec3(30.0, 27.0, 21.0) * smoothstep(0.99988, 0.99996, dot(way, sun));
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const LIT = `
  ${PLACE}
  void main() {
    vec3 way = normalize(vWay);
    gl_FragColor = vec4(texture2D(photo, vec2(around(way), asin(way.z) / 3.141593 + 0.5)).rgb, 1.0);
  }`;

export class Sky {
  readonly dome: Mesh<SphereGeometry, ShaderMaterial>;
  #light: Texture | undefined;

  constructor() {
    const material = new ShaderMaterial({
      uniforms: {
        sun: { value: SUN },
        horizon: { value: HORIZON },
        zenith: { value: ZENITH },
        photo: { value: null },
        hasPhoto: { value: 0 },
      },
      vertexShader: VERTEX,
      fragmentShader: SEEN,
      side: BackSide,
      depthWrite: false,
    });
    this.dome = new Mesh(new SphereGeometry(1000, 32, 20), material);
    this.dome.frustumCulled = false;
    // Drawn first, so that everything else covers it.
    this.dome.renderOrder = -1;
  }

  /** Gets the photographs. Without them there is a plain blue sky. */
  async load() {
    const manager = new LoadingManager();
    const [seen, light] = await Promise.all([
      new TextureLoader(manager).loadAsync("/look/sky.webp"),
      new HDRLoader(manager).loadAsync("/look/light.hdr"),
    ]);
    seen.colorSpace = SRGBColorSpace;
    for (const photo of [seen, light]) {
      photo.wrapS = RepeatWrapping;
      // Smaller copies would show a seam where the photograph meets itself.
      photo.generateMipmaps = false;
      photo.minFilter = LinearFilter;
      photo.magFilter = LinearFilter;
    }
    const { uniforms } = this.dome.material;
    Object.assign(uniforms, { photo: { value: seen }, hasPhoto: { value: 1 } });
    this.#light = light;
  }

  /** What everything is lit by, apart from the sun, and what shiny things reflect. */
  shine(renderer: WebGLRenderer): Texture {
    const scene = new Scene();
    const shape = this.dome.geometry;
    const lit = new ShaderMaterial({
      uniforms: { photo: { value: this.#light } },
      vertexShader: VERTEX,
      fragmentShader: LIT,
      side: BackSide,
    });
    scene.add(new Mesh(shape, this.#light ? lit : this.dome.material));
    const maker = new PMREMGenerator(renderer);
    const { texture } = maker.fromScene(scene, 0, 0.1, 1500);
    maker.dispose();
    lit.dispose();
    return texture;
  }
}
