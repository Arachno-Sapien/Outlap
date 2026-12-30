// What a camera and an eye add to a scene: shade in the corners, glare, blur from
// speed and darker edges. Only for computers with a proper graphics card.
import {
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  type Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/** How long the shutter stays open, s. Longer blurs more. */
const SHUTTER = 1 / 110;

const VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

/** Finds the place in front of the camera that a pixel shows, from its depth. */
const PLACE = `
  uniform sampler2D depths;
  uniform mat4 fromScreen;
  vec3 placeOf(vec2 at) {
    vec4 place = fromScreen * vec4(vec3(at, textureLod(depths, at, 0.0).r) * 2.0 - 1.0, 1.0);
    return place.xyz / place.w;
  }`;

// Looks a little way round each pixel. The more of what it finds is in front of
// the surface, the less light from the sky gets in there.
const SHADE = `
  varying vec2 vUv;
  uniform vec2 size;
  uniform float perMetre;
  ${PLACE}
  void main() {
    vec3 here = placeOf(vUv);
    float away = -here.z;
    if (away > 80.0) { gl_FragColor = vec4(1.0); return; }
    vec2 px = 1.0 / size;
    // The flatter of the two sides, or edges would get a wrong slope.
    vec3 right = placeOf(vUv + vec2(px.x, 0.0)) - here, left = here - placeOf(vUv - vec2(px.x, 0.0));
    vec3 above = placeOf(vUv + vec2(0.0, px.y)) - here, below = here - placeOf(vUv - vec2(0.0, px.y));
    vec3 normal = normalize(cross(abs(right.z) < abs(left.z) ? right : left, abs(above.z) < abs(below.z) ? above : below));
    // Looks further round what is further away, or it would be lost in a pixel.
    float wide = 0.45 * max(1.0, away * 0.12);
    float reach = min(wide * perMetre / away, 0.15);
    vec2 cell = mod(gl_FragCoord.xy, 4.0);
    float turn = (cell.x + 4.0 * mod(cell.y * 3.0 + cell.x, 4.0)) / 16.0 * 6.2832;
    float shut = 0.0;
    for (int i = 0; i < 12; i++) {
      float angle = turn + float(i) * 2.4;
      vec2 way2 = vec2(cos(angle), sin(angle) * size.x / size.y);
      vec3 way = placeOf(vUv + way2 * reach * (float(i) + 0.5) / 12.0) - here;
      float length2 = dot(way, way) / (wide * wide);
      float near = max(1.0 - length2, 0.0);
      shut += max(dot(way, normal) - 0.003 * away, 0.0) / wide / (length2 + 0.02) * near * near;
    }
    gl_FragColor = vec4(vec3(clamp(1.0 - 1.1 * shut / 12.0, 0.42, 1.0)), 1.0);
  }`;

/** Keeps only what is bright enough to dazzle. */
const GLARE = `
  varying vec2 vUv;
  uniform sampler2D picture;
  void main() {
    vec3 light = min(texture2D(picture, vUv).rgb, 40.0);
    float most = max(light.r, max(light.g, light.b));
    gl_FragColor = vec4(light * smoothstep(2.5, 7.0, most), 1.0);
  }`;

const FINISH = `
  varying vec2 vUv;
  uniform sampler2D picture, shade, glare;
  uniform vec2 size;
  uniform mat4 toWorld, toCar, before;
  uniform vec3 carLow, carHigh;
  uniform float blur, time, focus;
  ${PLACE}
  bool isCar(vec4 world) {
    vec3 at = (toCar * world).xyz;
    return all(greaterThan(at, carLow)) && all(lessThan(at, carHigh));
  }
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  vec3 seen(vec2 at) {
    // The shade is drawn at half size with some noise, which this smooths out.
    vec2 off = 2.0 / size;
    float open = 0.25 * (textureLod(shade, at + off, 0.0).r + textureLod(shade, at - off, 0.0).r
      + textureLod(shade, at + vec2(off.x, -off.y), 0.0).r + textureLod(shade, at + vec2(-off.x, off.y), 0.0).r);
    return textureLod(picture, at, 0.0).rgb * open;
  }
  void main() {
    vec4 world = toWorld * vec4(placeOf(vUv), 1.0);
    vec3 light = seen(vUv);
    // The car goes along with the camera, so only the world is blurred.
    if (blur > 0.0 && !isCar(world)) {
      vec4 was = before * world;
      vec2 way = was.w > 0.0 ? (vUv - (was.xy / was.w * 0.5 + 0.5)) * blur : vec2(0.0);
      way *= min(1.0, 0.045 / max(length(way), 1e-5));
      float count = 1.0, jitter = hash(gl_FragCoord.xy) - 0.5;
      for (int i = 0; i < 8; i++) {
        vec2 at = vUv + way * ((float(i) + 0.5 + jitter) / 8.0 - 0.5);
        if (at != clamp(at, 0.0, 1.0) || isCar(toWorld * vec4(placeOf(at), 1.0))) continue;
        light += seen(at);
        count += 1.0;
      }
      light /= count;
    }
    // Only one distance is sharp with a wide open lens. The car all is, or its far
    // end would look like a toy's.
    if (focus > 0.0 && !isCar(world)) {
      float away = max(-placeOf(vUv).z, 0.1);
      float wide = min(0.011 * abs(1.0 - focus / away), 0.012);
      float count = 1.0, start = hash(gl_FragCoord.xy) * 6.2832;
      for (int i = 0; i < 28; i++) {
        float angle = start + float(i) * 2.39996, far = sqrt((float(i) + 0.5) / 28.0);
        vec2 at = vUv + wide * far * vec2(cos(angle), sin(angle) * size.x / size.y);
        // The sharp car mustn't leak into what is behind it.
        if (at != clamp(at, 0.0, 1.0) || isCar(toWorld * vec4(placeOf(at), 1.0))) continue;
        light += seen(at);
        count += 1.0;
      }
      light /= count;
    }
    vec3 dazzle = vec3(0.0);
    for (int level = 0; level < 5; level++) {
      vec2 apart = exp2(float(level)) * 4.0 / size;
      for (int i = 0; i < 4; i++) {
        vec2 at = vUv + apart * (vec2(i & 1, i >> 1) - 0.5);
        dazzle += textureLod(glare, at, float(level)).rgb * 0.05;
      }
    }
    light += dazzle * 0.2;
    vec2 edge = (vUv - 0.5) * vec2(1.0, 0.8);
    light *= 1.0 - 0.7 * dot(edge, edge);
    gl_FragColor = vec4(light, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Hides the steps between shades of the sky.
    gl_FragColor.rgb += (hash(gl_FragCoord.xy + time) - 0.5) / 160.0;
  }`;

export class Lens {
  readonly #renderer: WebGLRenderer;
  readonly #picture = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    samples: 4,
    depthTexture: new DepthTexture(1, 1, UnsignedIntType),
  });
  readonly #shade = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  readonly #glare = new WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  });
  readonly #shading: Pass;
  readonly #glaring: Pass;
  readonly #finishing: Pass;
  readonly #before = new Matrix4();
  #isFirst = true;

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer;
    const depths = this.#picture.depthTexture;
    const picture = this.#picture.texture;
    this.#shading = new Pass(SHADE, { depths });
    this.#glaring = new Pass(GLARE, { picture });
    this.#finishing = new Pass(FINISH, {
      depths,
      picture,
      shade: this.#shade.texture,
      glare: this.#glare.texture,
    });
  }

  /** Gives back the graphics memory, which is a lot for a large window. */
  dispose() {
    for (const target of [this.#picture, this.#shade, this.#glare]) {
      target.dispose();
    }
    for (const pass of [this.#shading, this.#glaring, this.#finishing]) {
      pass.dispose();
    }
  }

  /** The camera has jumped, so the next picture has nothing to blur from. */
  cut() {
    this.#isFirst = true;
  }

  /**
   * Draws the scene. `car` is where the car is and `box` the corners of the space
   * it takes up, which stays sharp. `focus` is how far away the rest is sharp, m,
   * or 0 for all of it.
   */
  draw(
    scene: Scene,
    camera: PerspectiveCamera,
    car: Matrix4,
    box: { low: Vector3; high: Vector3 },
    seconds: number,
    focus = 0,
  ) {
    const renderer = this.#renderer;
    const size = renderer.getDrawingBufferSize(new Vector2());
    if (this.#picture.width !== size.x || this.#picture.height !== size.y) {
      this.#picture.setSize(size.x, size.y);
      this.#shade.setSize(Math.ceil(size.x / 2), Math.ceil(size.y / 2));
      this.#glare.setSize(Math.ceil(size.x / 4), Math.ceil(size.y / 4));
    }
    renderer.setRenderTarget(this.#picture);
    renderer.render(scene, camera);

    const fromScreen = camera.projectionMatrixInverse;
    this.#shading.draw(renderer, this.#shade, {
      size: new Vector2(this.#shade.width, this.#shade.height),
      fromScreen,
      // How much of the picture a metre takes up when it is a metre away.
      perMetre: (camera.projectionMatrix.elements[0] ?? 1) / 2,
    });
    this.#glaring.draw(renderer, this.#glare, {});
    this.#finishing.draw(renderer, null, {
      size,
      fromScreen,
      toWorld: camera.matrixWorld,
      toCar: car.clone().invert(),
      before: this.#before,
      carLow: box.low,
      carHigh: box.high,
      blur: this.#isFirst || seconds <= 0 ? 0 : Math.min(SHUTTER / seconds, 1),
      time: Math.random() * 100,
      focus,
    });
    this.#before.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    this.#isFirst = false;
  }
}

/** A sum that takes a while, for a million pixels. */
const WORK = `
  varying vec2 vUv;
  void main() {
    vec3 sum = vec3(vUv, 0.5);
    for (int i = 0; i < 160; i++) sum = fract(sin(sum.yzx * 1.7 + sum * 3.1) * 43.7);
    gl_FragColor = vec4(sum, 1.0);
  }`;

/** How long the graphics chip takes over a fixed amount of work, ms. */
export function timeWork(renderer: WebGLRenderer): number {
  const onto = new WebGLRenderTarget(1024, 1024, { depthBuffer: false });
  const work = new Pass(WORK, {});
  const seen = new Uint8Array(4);
  const run = () => {
    const start = performance.now();
    work.draw(renderer, onto, {});
    // Reading a pixel back waits until all of them are done.
    renderer.readRenderTargetPixels(onto, 0, 0, 1, 1, seen);
    return performance.now() - start;
  };
  // The first two also get things ready.
  run();
  run();
  const time = Math.min(run(), run(), run());
  renderer.setRenderTarget(null);
  onto.dispose();
  work.dispose();
  return time;
}

/** Works something out for every pixel of a picture. */
class Pass {
  readonly #material: ShaderMaterial;
  readonly #quad: FullScreenQuad;

  constructor(fragmentShader: string, values: Record<string, unknown>) {
    this.#material = new ShaderMaterial({
      uniforms: Object.fromEntries(
        Object.entries(values).map(([name, value]) => [name, { value }]),
      ),
      vertexShader: VERTEX,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.#quad = new FullScreenQuad(this.#material);
  }

  draw(
    renderer: WebGLRenderer,
    onto: WebGLRenderTarget | null,
    values: Record<string, unknown>,
  ) {
    for (const [name, value] of Object.entries(values)) {
      this.#material.uniforms[name] ??= { value };
      (this.#material.uniforms[name] as { value: unknown }).value = value;
    }
    renderer.setRenderTarget(onto);
    this.#quad.render(renderer);
  }

  dispose() {
    this.#material.dispose();
    this.#quad.dispose();
  }
}
