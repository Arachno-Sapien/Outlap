// What the driver sees in the door mirrors: the road behind, drawn small. From
// outside, and on a weak graphics chip, a mirror only reflects the sky.
import {
  HalfFloatType,
  MathUtils,
  type Object3D,
  PerspectiveCamera,
  type Scene,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";

/** One picture holds both mirrors: the left half of the road and the right half. */
const SIZE = { wide: 768, high: 224 };
/** How far to each side it sees, rad. Door mirrors are curved to show a lot. */
const HALF = 0.56;
/** Where it looks from, m ahead of the centre of gravity and above the ground. */
const PLACE = new Vector3(0.4, 0, 1.05);

/** What the mirrors' material reads. See `mirror` in finish.ts. */
export const behind = {
  picture: { value: null as unknown },
  isLive: { value: 0 },
};

export class Mirrors {
  readonly #target = new WebGLRenderTarget(SIZE.wide, SIZE.high, {
    type: HalfFloatType,
    samples: 4,
  });
  readonly #camera = new PerspectiveCamera(
    MathUtils.radToDeg(2 * Math.atan((Math.tan(HALF) * SIZE.high) / SIZE.wide)),
    SIZE.wide / SIZE.high,
    0.3,
    // The sky is a ball with a radius of 1000 m.
    1200,
  );
  #isTurn = false;

  /** Nobody can see into them now, so they go back to the sky. */
  rest() {
    behind.isLive.value = 0;
  }

  /** Call every frame before the scene is drawn. Every other one is enough. */
  draw(renderer: WebGLRenderer, scene: Scene, car: Object3D) {
    this.#isTurn = !this.#isTurn;
    if (behind.isLive.value && !this.#isTurn) return;
    const camera = this.#camera;
    car.updateMatrixWorld();
    camera.up.set(0, 0, 1);
    camera.position.copy(car.localToWorld(PLACE.clone()));
    // A little down, because the sky is the least interesting part.
    camera.lookAt(
      car.localToWorld(PLACE.clone().add(new Vector3(-10, 0, -0.6))),
    );
    // The car would fill the picture, and its shadows are already worked out.
    const { shadowMap } = renderer;
    const wasVisible = car.visible;
    [car.visible, shadowMap.autoUpdate] = [false, false];
    renderer.setRenderTarget(this.#target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    [car.visible, shadowMap.autoUpdate] = [wasVisible, true];
    behind.picture.value = this.#target.texture;
    behind.isLive.value = 1;
  }

  /** Gives back the graphics memory. */
  dispose() {
    this.rest();
    behind.picture.value = null;
    this.#target.dispose();
  }
}
