// Draws the car, the cones and the ground. It uses the same axes as the
// physics, so x is forward, y is left and z is up.
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Euler,
  Float32BufferAttribute,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  LOD,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  type Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { BrakeLights } from "./brake-lights.ts";
import {
  boxCar,
  type CarParts,
  fitModel,
  steeringWheelOf,
  turnSteeringWheel,
} from "./car.ts";
import type { CarState } from "./car-state.ts";
import { finish } from "./finish.ts";
import { exhaustsOf, Flames } from "./flames.ts";
import { Lens, timeWork } from "./lens.ts";
import { type Look, PAINT } from "./look.ts";
import { Mirrors } from "./mirrors.ts";
import { FAR, GRASS } from "./plants.ts";
import { boxOf, crossing } from "./run.ts";
import { makeBarriers, makeCircuit, makeHills, makeLot } from "./scenery.ts";
import { HORIZON, SKYLIGHT, Sky, SUN, SUNLIGHT } from "./sky.ts";
import { Smoke } from "./smoke.ts";
import type { CarSpec } from "./spec.ts";
import { type Readout, WheelFace } from "./steering-wheel.ts";
import { simplify, wornPaint } from "./surfaces.ts";
import type { Cone, Point, Track } from "./track.ts";

/** From the top of the picture to the bottom, degrees. */
const FIELD_OF_VIEW = 55;
const SEAT_VIEW = {
  /** The least to see from one side to the other, degrees. */
  across: 76,
  /** From the top to the bottom, degrees. */
  high: [64, 92],
  /** Leaves out the helmet that the camera is in, m. */
  near: 0.17,
} as const;
/** Nothing closer to the camera than this is drawn, m. */
const NEAR = 0.3;
/**
 * On the Car page the camera stands this much further back where it can, and zooms
 * in. That is how cars are photographed: a short lens makes the near end too big.
 */
const LONG_LENS = 2.4;
const CHALK = 0xf3f1ea;
const MARKING = 0xffd02b;
const RUBBER = 0x17191c;

/** The box round a formula car, m. */
const USUAL_LENGTH = 2.5;
const MARKING_WIDTH = 0.1;
/** Half the size of the square that has shadows, m, and how far ahead it is. */
const SHADOWS = { reach: 58, ahead: 42 };
/** How quickly a cone sliding along the ground slows down, m/s^2. */
const CONE_FRICTION = 7;

/**
 * A graphics chip that does `timeWork` faster than this can draw everything, ms.
 */
const STRONG = 6;

/** From behind the car, or from the driver's seat. */
export type View = "chase" | "driver";

/** How much there is to draw. Only "full" has the camera effects. */
export type Graphics = "full" | "medium" | "light";

/** Everything needed to draw one frame. Angles in rad, lengths in m. */
export interface Pose {
  x: number;
  y: number;
  heading: number;
  /** Body lean: positive to the right, and nose up. */
  roll: number;
  pitch: number;
  /** Angle of the front wheels, positive left. */
  steer: number;
  /** How far each wheel has turned. */
  spin: number[];
  /** m/s. */
  speed: number;
  /** How far each tyre slides, where 1 is where it grips best. */
  slide: number[];
  /** How many wheels are off the tarmac. */
  onGrass: number;
  /** Whether nitro is burning. */
  isBoosting: boolean;
  /** Whether the brake lights are on. */
  isBraking: boolean;
}

/** A car that isn't finished yet. */
export interface Stage {
  /** Everything to draw. */
  object: Object3D;
  /** The part of it that can be clicked. */
  model: Object3D;
  /** Called every frame. */
  move(seconds: number): void;
}

/** A cone on its way across the ground. */
interface Tumble {
  x: number;
  y: number;
  speed: number;
  /** Direction it is going, rad. */
  course: number;
  /** 0 upright, 1 on its side. */
  fallen: number;
  /** Which way it points, rad. */
  heading: number;
}

export class TrackScene {
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, NEAR, 1200);
  readonly #sky = new Sky();
  readonly #sun = new DirectionalLight(SUNLIGHT.color, SUNLIGHT.strength);
  /** Stands in for the light of the photographed sky, which costs a lot. */
  readonly #skylight = new HemisphereLight(...SKYLIGHT);
  #shine: Texture | undefined;
  /** The camera effects, while they are wanted. */
  #lens: Lens | undefined;
  readonly #hills = makeHills();
  #surroundings = new Group();
  #graphics: Graphics = "full";
  #model: Object3D | undefined;
  #stage: Stage | undefined;
  /** Where the car is drawn, to make room for a menu. */
  #aside = { x: 0, y: 0 };
  /** What is printed and shown on the steering wheel. */
  readonly #face = new WheelFace();
  /** For cars that players bring, which have none that turns. */
  readonly #spareWheel: Object3D | undefined;
  #parts: CarParts = {
    car: new Group(),
    body: new Group(),
    wheels: [],
    steeringWheel: new Group(),
    arms: [],
    eyes: new Group(),
  };
  #track: Track | undefined;
  #markings = new Object3D();
  #cones: InstancedMesh[] = [];
  /** Cones still moving, by their place in the track's list. */
  readonly #tumbling = new Map<number, Tumble>();
  /** The corners of the space the car takes up, in its own axes. */
  readonly #room = { low: new Vector3(), high: new Vector3() };
  /** How far the camera keeps away. 1 for a formula car, and less for a kart. */
  #size = 1;
  /** Where to watch the race from. */
  view: View = "chase";
  /** Direction the camera looks. It trails the car, which shows up slides. */
  #heading = 0;
  /** How far the driver's head is turned, rad. */
  #glance = 0;
  readonly #smoke = new Smoke();
  #flames = new Flames([]);
  #brakeLights = new BrakeLights(new Group());
  /** What can be seen in the door mirrors, while somebody can look into them. */
  #mirrors: Mirrors | undefined;
  /** Follows `isBoosting` from 0 to 1, for the camera. */
  #boost = 0;
  /** Seconds of driving so far, which the shaking of the camera goes by. */
  #clock = 0;
  /** Some people get sick from a picture that shakes and blurs. */
  readonly #still = matchMedia("(prefers-reduced-motion: reduce)");

  /**
   * Without a model it draws a box car. Throws if the browser can't do WebGL.
   */
  constructor(canvas: HTMLCanvasElement, model?: Object3D) {
    this.#renderer = new WebGLRenderer({ canvas, antialias: true });
    this.#camera.up.set(0, 0, 1);
    this.#renderer.toneMapping = ACESFilmicToneMapping;
    this.#renderer.toneMappingExposure = 0.88;
    // Fades the land into the sky, so it seems to have no edge.
    this.#scene.fog = new Fog(HORIZON, 60, 1500);
    // Shadows are only drawn where they can be seen well.
    this.#sun.shadow.bias = -0.0003;
    this.#sun.shadow.normalBias = 0.03;
    const { camera } = this.#sun.shadow;
    [camera.left, camera.right] = [-SHADOWS.reach, SHADOWS.reach];
    [camera.bottom, camera.top] = [-SHADOWS.reach, SHADOWS.reach];
    [camera.near, camera.far] = [10, 220];
    this.#scene.add(this.#sun, this.#sun.target, this.#skylight);
    this.#scene.add(this.#hills, this.#sky.dome);
    this.#scene.add(makeCountry(), this.#smoke.points);

    this.setModel(model);
    this.#spareWheel = model && steeringWheelOf(model);
    this.setGraphics("medium");
    const light = () => {
      this.#shine?.dispose();
      this.#shine = this.#sky.shine(this.#renderer);
      this.#adapt(this.#scene);
    };
    light();
    // The game doesn't wait for the photographs, and is fine without them.
    this.#sky.load().then(light, (error: unknown) => {
      console.warn(
        "The sky stays plain, because its photograph didn't load.",
        error,
      );
    });
  }

  /** Changes which car is drawn, from the next `setCar` on. */
  setModel(model: Object3D | undefined) {
    this.#model = model;
    if (!model) return;
    this.#polish(model);
    // Only the game's own cars have a driver with eyes. Others stay as they came.
    if (model.getObjectByName("Driver_Eyes")) finish(model);
  }

  /** Shows an unfinished car in place of the real one, or stops doing so. */
  showStage(stage: Stage | undefined) {
    if (this.#stage) {
      this.#scene.remove(this.#stage.object);
      dispose(this.#stage.object);
    }
    this.#stage = stage;
    this.#parts.car.visible = !stage;
    if (!stage) return;
    this.#polish(stage.object);
    this.#scene.add(stage.object);
  }

  /**
   * The place on the unfinished car under this point of the page, in the car's
   * own units.
   */
  pickOnStage(clientX: number, clientY: number): Vector3 | undefined {
    if (!this.#stage) return undefined;
    const { left, top, width, height } =
      this.#renderer.domElement.getBoundingClientRect();
    const ray = new Raycaster();
    this.#stepAside();
    ray.setFromCamera(
      new Vector2(
        ((clientX - left) / width) * 2 - 1,
        1 - ((clientY - top) / height) * 2,
      ),
      this.#camera,
    );
    this.#camera.clearViewOffset();
    const { model } = this.#stage;
    const [hit] = ray.intersectObject(model);
    return hit && model.worldToLocal(hit.point);
  }

  #stepAside() {
    const { clientWidth, clientHeight } = this.#renderer.domElement;
    this.#camera.setViewOffset(
      clientWidth,
      clientHeight,
      -this.#aside.x * clientWidth,
      -this.#aside.y * clientHeight,
      clientWidth,
      clientHeight,
    );
  }

  /** Whether the graphics chip is quick enough for the camera effects. */
  isStrong(): boolean {
    return timeWork(this.#renderer) < STRONG;
  }

  /** "light" leaves out what costs a weak graphics chip the most. */
  setGraphics(graphics: Graphics) {
    this.#graphics = graphics;
    const hasShadows = graphics !== "light";
    this.#renderer.shadowMap.enabled = hasShadows;
    this.#sun.castShadow = hasShadows;
    const { shadow } = this.#sun;
    shadow.mapSize.setScalar(graphics === "full" ? 4096 : 2048);
    // It is made again at the new size when it is next needed.
    shadow.map?.dispose();
    shadow.map = null;
    if (graphics === "full") this.#lens ??= new Lens(this.#renderer);
    else {
      this.#lens?.dispose();
      this.#lens = undefined;
    }
    if (graphics === "light") this.#camera.layers.disable(GRASS);
    else this.#camera.layers.enable(GRASS);
    this.#skylight.visible = graphics === "light";
    this.#adapt(this.#scene);
  }

  /** Gives everything in here as much detail as the graphics setting allows. */
  #adapt(root: Object3D) {
    const isPlain = this.#graphics === "light";
    this.#scene.environment = isPlain ? null : (this.#shine ?? null);
    root.traverse((part) => {
      if (part instanceof LOD) {
        // Always the far one, which is the last.
        part.levels.forEach((level, index) => {
          if (index < part.levels.length - 1) level.distance = isPlain ? -1 : 0;
          else level.distance = isPlain ? 0 : FAR;
        });
      }
      if (part instanceof Mesh) simplify(part.material, isPlain);
    });
    // Paint and metal look dead with nothing to reflect.
    this.#parts.car.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      if (!(part.material instanceof MeshStandardMaterial)) return;
      part.material.envMap = isPlain ? (this.#shine ?? null) : null;
      part.material.envMapIntensity = 0.7;
    });
  }

  /** Lets a car throw shadows, on itself too. */
  #polish(model: Object3D) {
    model.traverse((part) => {
      if (part instanceof Mesh) part.castShadow = part.receiveShadow = true;
    });
  }

  /** Puts out the cones and paints the lines. */
  setTrack(track: Track) {
    for (const old of [this.#markings, this.#surroundings, ...this.#cones]) {
      this.#scene.remove(old);
      dispose(old);
    }
    this.#track = track;
    this.#markings = makeMarkings(track);
    this.#cones = makeCones(track.cones);
    this.#surroundings = new Group().add(
      makeBarriers(track),
      track.circuit ? makeCircuit(track) : makeLot(track),
    );
    this.#scene.add(this.#markings, this.#surroundings, ...this.#cones);
    for (const part of [this.#markings, this.#surroundings]) this.#adapt(part);
    this.standCones();
  }

  /** Puts every cone back where it belongs. */
  standCones() {
    this.#tumbling.clear();
    this.#track?.cones.forEach(({ x, y }, index) => {
      this.#placeCone(index, new Matrix4().makeTranslation(x, y, 0));
    });
  }

  /** Sends a cone flying from the car that hit it. */
  knockCone(index: number, car: CarState) {
    const cone = this.#track?.cones[index];
    if (!cone) return;
    const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
    const away = Math.atan2(cone.y - car.y, cone.x - car.x);
    // Mostly carried along with the car, and partly thrown off to the side.
    const x = car.forward * cos - car.left * sin;
    const y = car.forward * sin + car.left * cos;
    const vx = x + 0.4 * car.speed * Math.cos(away);
    const vy = y + 0.4 * car.speed * Math.sin(away);
    this.#tumbling.set(index, {
      x: cone.x,
      y: cone.y,
      speed: Math.hypot(vx, vy),
      course: Math.atan2(vy, vx),
      fallen: 0,
      heading: Math.atan2(vy, vx),
    });
  }

  #placeCone(index: number, place: Matrix4) {
    for (const mesh of this.#cones) {
      mesh.setMatrixAt(index, place);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  #moveCones(seconds: number) {
    for (const [index, cone] of this.#tumbling) {
      cone.x += cone.speed * Math.cos(cone.course) * seconds;
      cone.y += cone.speed * Math.sin(cone.course) * seconds;
      cone.heading += cone.speed * 0.7 * seconds;
      cone.fallen = Math.min(cone.fallen + 6 * seconds, 1);
      cone.speed = Math.max(cone.speed - CONE_FRICTION * seconds, 0);
      const lean = (cone.fallen * Math.PI) / 2;
      this.#placeCone(
        index,
        new Matrix4()
          .makeRotationFromEuler(new Euler(0, lean, cone.heading, "ZYX"))
          // On its side it rests on the edge of its base.
          .setPosition(cone.x, cone.y, 0.115 * cone.fallen),
      );
      if (cone.speed === 0 && cone.fallen === 1) this.#tumbling.delete(index);
    }
  }

  /** Builds the car to the measurements in the spec. */
  setCar(spec: CarSpec) {
    this.#scene.remove(this.#parts.car);
    this.#face.takeOff();
    // The model's own shapes are used again, and load themselves back in.
    dispose(this.#parts.car);
    this.#parts = this.#model
      ? fitModel(this.#model, spec, this.#spareWheel)
      : boxCar(spec);
    if (this.#spareWheel) this.#face.attachTo(this.#parts.steeringWheel);
    this.#parts.car.add(makeShadow(spec));
    this.#flames = new Flames(exhaustsOf(this.#parts.body));
    this.#brakeLights = new BrakeLights(this.#parts.body);
    const { front, back, side } = boxOf(spec);
    // Wings and mirrors reach a little further than what hits a cone.
    this.#room.low.set(-back - 0.45, -side - 0.25, 0.07);
    this.#room.high.set(front + 0.25, side + 0.25, 1.5);
    this.#size = Math.sqrt((front + back) / USUAL_LENGTH);
    this.#scene.add(this.#parts.car);
    this.#adapt(this.#parts.car);
  }

  /** Paints the car. A box car keeps its own colours. */
  setLook(look: Look) {
    this.#model?.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      for (const [name, material] of Object.entries(PAINT)) {
        if (part.material.name !== material) continue;
        part.material.color.set(look[name as keyof Look]);
      }
    });
  }

  /**
   * Shows the parked car from `turn` radians round it, off to one side by this
   * share of the screen so that a menu has room.
   */
  drawShowroom(turn: number, seconds: number, aside: { x: number; y: number }) {
    // What was in the air when the player left the race would hang there.
    this.#smoke.points.visible = false;
    this.#flames.burn(false, 0);
    this.#brakeLights.show(false);
    this.#mirrors?.rest();
    const { car, body, wheels } = this.#parts;
    car.position.set(0, 0, 0);
    car.rotation.z = 0;
    body.rotation.set(0, 0, 0);
    wheels.forEach(({ steer }, index) => {
      steer.rotation.z = index < 2 ? 0.25 : 0;
    });
    turnSteeringWheel(this.#parts, 1);
    this.#stage?.move(seconds);
    this.#surround(0, 0, 0, 0);
    this.#resize();
    // Further back when the picture is narrow, or the car wouldn't fit.
    this.#camera.up.set(0, 0, 1);
    this.#camera.near = NEAR;
    const wanted = 5.2 * this.#size * Math.max(1, 1.25 / this.#camera.aspect);
    // Where a barrier is in the way, it stays closer and sees wider instead.
    const distance = Math.min(LONG_LENS * wanted, this.#roomTowards(turn));
    const height = Math.tan(MathUtils.degToRad(FIELD_OF_VIEW / 2)) * wanted;
    this.#camera.fov = MathUtils.radToDeg(2 * Math.atan(height / distance));
    this.#camera.position.set(
      distance * Math.cos(turn),
      distance * Math.sin(turn),
      (1.1 * this.#size * distance) / wanted,
    );
    this.#camera.lookAt(0, 0, 0.45 * this.#size);
    this.#aside = aside;
    this.#stepAside();
    // Turning round the car isn't speed, so it doesn't blur.
    this.#lens?.cut();
    this.#show(seconds, distance);
    this.#camera.fov = FIELD_OF_VIEW;
    this.#camera.clearViewOffset();
  }

  /** How far the camera can back away from the parked car this way, m. */
  #roomTowards(turn: number): number {
    const FAR = 100;
    const from = { x: FAR * Math.cos(turn), y: FAR * Math.sin(turn) };
    let room = FAR;
    for (const line of this.#track?.barriers ?? []) {
      line.slice(1).forEach((left, i) => {
        const right = line[i] as Point;
        for (const wall of [
          { left, right },
          { left: right, right: left },
        ]) {
          const met = crossing(wall, from, { x: 0, y: 0 });
          if (met) room = Math.min(room, FAR * (1 - met.when));
        }
      });
    }
    return Math.max(room - 0.5, 2.5);
  }

  /** Points the camera straight behind the car at once, after a reset. */
  snapCamera(heading: number) {
    this.#heading = heading;
    this.#glance = 0;
    this.#smoke.clear();
    this.#lens?.cut();
  }

  /** Shows this on the steering wheel, if it can be seen. */
  readOut(readout: Readout, seconds: number) {
    if (this.view === "driver") this.#face.show(readout, seconds);
  }

  draw(pose: Pose, seconds: number) {
    this.#moveCones(Math.min(seconds, 0.1));
    const { car, body, wheels } = this.#parts;
    car.position.set(pose.x, pose.y, 0);
    car.rotation.z = pose.heading;
    body.rotation.set(pose.roll, -pose.pitch, 0);
    // A driver's hands move about four times as far as the wheels do.
    turnSteeringWheel(this.#parts, 4 * pose.steer);
    wheels.forEach(({ steer, spin }, index) => {
      steer.rotation.z = index < 2 ? pose.steer : 0;
      spin.rotation.y = pose.spin[index] ?? 0;
    });

    this.#surround(pose.x, pose.y, pose.heading, SHADOWS.ahead);

    this.#resize();
    if (this.view === "driver") this.#sitInside(pose, seconds);
    else this.#follow(pose, seconds);
    if (this.#still.matches) this.#lens?.cut();
    else this.#shake(pose, seconds);
    this.#raise(pose, seconds);
    this.#flames.burn(pose.isBoosting, this.#still.matches ? 0 : seconds);
    this.#brakeLights.show(pose.isBraking);
    this.#lookBehind();
    this.#show(seconds);
  }

  /** The road is never quite flat, and grass much less so. */
  #shake({ speed, onGrass }: Pose, seconds: number) {
    this.#clock += seconds;
    const most = this.view === "driver" ? 0.0022 : 0.005;
    const size = most * Math.min(speed / 35, 1.3) * (1 + 1.6 * onGrass);
    const wave = (often: number) => Math.sin(this.#clock * often);
    const { position } = this.#camera;
    position.z += size * (wave(71) + wave(113.7) * 0.7 + wave(37.3) * 0.8);
    position.y += size * 0.5 * (wave(59.1) + wave(97.3) * 0.6);
    this.#camera.updateMatrixWorld();
  }

  /** Smoke from the tyres that slide, and dust from the ones on the grass. */
  #raise({ speed, slide, onGrass, heading }: Pose, seconds: number) {
    this.#parts.wheels.forEach(({ steer }, index) => {
      // Which wheels are on the grass isn't known, only how many.
      const isOnGrass = index >= 4 - onGrass;
      const dust = isOnGrass ? Math.min(speed / 18, 1) : 0;
      const slid = Math.min(Math.max((slide[index] ?? 0) - 1.7, 0) / 2.5, 1);
      const smoke = isOnGrass || speed < 1.5 ? 0 : slid;
      const strength = Math.max(dust, smoke);
      if (Math.random() > 55 * strength * seconds) return;
      const at = steer.getWorldPosition(new Vector3()).setZ(0.05);
      const any = () => Math.random() - 0.5;
      // Carried along a little by the car it comes from.
      const along = speed * 0.22;
      const way = new Vector3(
        along * Math.cos(heading) + any() * 1.6,
        along * Math.sin(heading) + any() * 1.6,
        0.35 + Math.random() * 0.5,
      );
      this.#smoke.puff(at, way, isOnGrass ? 1 : 0, 0.16 + 0.4 * strength);
    });
    this.#smoke.points.visible = true;
    this.#smoke.move(seconds, this.#renderer.domElement.height);
  }

  /** Draws the road behind for the mirrors, which only the driver looks into. */
  #lookBehind() {
    if (this.view !== "driver" || this.#graphics === "light") {
      this.#mirrors?.rest();
      return;
    }
    if (!this.#parts.body.getObjectByName("Body_mirror")) return;
    this.#mirrors ??= new Mirrors();
    this.#mirrors.draw(this.#renderer, this.#scene, this.#parts.car);
  }

  /** `focus` is how far away the picture is sharp, m. All of it is without one. */
  #show(seconds: number, focus = 0) {
    const [scene, camera] = [this.#scene, this.#camera];
    if (this.#graphics !== "full" || !this.#lens) {
      this.#renderer.render(scene, camera);
      return;
    }
    const { car } = this.#parts;
    car.updateMatrixWorld();
    this.#lens.draw(scene, camera, car.matrixWorld, this.#room, seconds, focus);
  }

  /** Looks out from the driver's seat, leaning with the car. */
  #sitInside({ steer }: Pose, seconds: number) {
    const { body, eyes } = this.#parts;
    const camera = this.#camera;
    // Drivers look where they want to go, but not as fast as their hands move.
    this.#glance += (0.3 * steer - this.#glance) * (1 - Math.exp(-seconds * 4));
    eyes.getWorldPosition(camera.position);
    const lean = body.getWorldQuaternion(new Quaternion());
    camera.up.set(0, 0, 1).applyQuaternion(lean);
    const ahead = new Vector3(Math.cos(this.#glance), Math.sin(this.#glance));
    // A little down, to have the steering wheel in the picture.
    ahead.z = -0.31;
    camera.lookAt(camera.position.clone().add(ahead.applyQuaternion(lean)));
    // On a narrow screen it sees higher and lower instead of less to the sides.
    const { tan, atan } = Math;
    const across = tan(MathUtils.degToRad(SEAT_VIEW.across / 2));
    const height = MathUtils.radToDeg(2 * atan(across / camera.aspect));
    this.#frame(MathUtils.clamp(height, ...SEAT_VIEW.high), SEAT_VIEW.near);
  }

  /** Sets what the camera takes in, if that is new. */
  #frame(fov: number, near: number) {
    if (this.#camera.fov === fov && this.#camera.near === near) return;
    [this.#camera.fov, this.#camera.near] = [fov, near];
    this.#camera.updateProjectionMatrix();
  }

  /** Trails behind the car. */
  #follow(pose: Pose, seconds: number) {
    // Seeing wider makes the road at the sides go by faster.
    const rush = this.#still.matches ? 0 : Math.min(pose.speed / 40, 1) ** 1.5;
    const wanted = pose.isBoosting && !this.#still.matches ? 1 : 0;
    this.#boost += (wanted - this.#boost) * (1 - Math.exp(-seconds * 6));
    this.#frame(FIELD_OF_VIEW + 8 * rush + 6 * this.#boost, NEAR);
    this.#camera.up.set(0, 0, 1);
    // Catches up by the same share per second at any frame rate.
    const turn = pose.heading - this.#heading;
    this.#heading += turn * (1 - Math.exp(-seconds * 5));
    const [cos, sin] = [Math.cos(this.#heading), Math.sin(this.#heading)];
    const [behind, above] = [5.2 * this.#size, 2.3 * this.#size];
    this.#camera.position.set(
      pose.x - behind * cos,
      pose.y - behind * sin,
      above,
    );
    this.#camera.lookAt(pose.x + 3 * cos, pose.y + 3 * sin, 0.4);
  }

  /** Keeps the sky and the hills round the car, and shadows where it is going. */
  #surround(x: number, y: number, heading: number, ahead: number) {
    for (const far of [this.#sky.dome, this.#hills]) far.position.set(x, y, 0);
    const { target, shadow, position } = this.#sun;
    const middle = new Vector3(
      x + ahead * Math.cos(heading),
      y + ahead * Math.sin(heading),
    );
    // It moves by whole dots of the shadow picture, or their edges would crawl.
    const dot = (2 * SHADOWS.reach) / shadow.mapSize.x;
    const turn = new Matrix4().lookAt(SUN, new Vector3(), shadow.camera.up);
    const seen = middle.applyMatrix4(turn.clone().transpose());
    seen.x = Math.round(seen.x / dot) * dot;
    seen.y = Math.round(seen.y / dot) * dot;
    target.position.copy(seen.applyMatrix4(turn));
    position.copy(target.position).addScaledVector(SUN, 120);
  }

  /** Matches the drawing to the size of the canvas on the page. */
  #resize() {
    const { clientWidth, clientHeight } = this.#renderer.domElement;
    // Sharper than this costs a weak graphics chip more than it shows.
    const most = this.#graphics === "full" ? 1.5 : 1;
    const ratio = Math.min(devicePixelRatio, most);
    const { width, height } = this.#renderer.domElement;
    if (
      width === Math.floor(clientWidth * ratio) &&
      height === Math.floor(clientHeight * ratio)
    ) {
      return;
    }
    this.#renderer.setPixelRatio(ratio);
    this.#renderer.setSize(clientWidth, clientHeight, false);
    this.#camera.aspect = clientWidth / Math.max(clientHeight, 1);
    this.#camera.updateProjectionMatrix();
  }
}

/** A dark spot that fades out towards its edge. */
function softDisc(context: CanvasRenderingContext2D, radius: number) {
  const fade = context.createRadialGradient(
    radius,
    radius,
    0,
    radius,
    radius,
    radius,
  );
  fade.addColorStop(0, "rgb(0 0 0 / 0.6)");
  fade.addColorStop(0.5, "rgb(0 0 0 / 0.42)");
  fade.addColorStop(1, "rgb(0 0 0 / 0)");
  context.fillStyle = fade;
  context.fillRect(0, 0, 2 * radius, 2 * radius);
}

/** Dry country as far as the hills, below everything else. */
function makeCountry(): Mesh {
  const mesh = new Mesh(
    new PlaneGeometry(5000, 5000),
    new MeshStandardMaterial({ color: 0x85764f, roughness: 1 }),
  );
  mesh.position.z = -0.6;
  return mesh;
}

/** A flat strip along each line painted on the track. */
function makeMarkings(track: Track): Mesh {
  const corners: number[] = [];
  const triangles: number[] = [];
  for (const line of track.markings) {
    line.forEach(({ x, y }, index) => {
      const from = line[index - 1] ?? { x, y };
      const to = line[index + 1] ?? { x, y };
      const [dx, dy] = [to.x - from.x, to.y - from.y];
      const width = track.circuit ? 2 * MARKING_WIDTH : MARKING_WIDTH;
      const half = width / 2 / Math.hypot(dx, dy);
      const first = corners.length / 3;
      corners.push(x - dy * half, y + dx * half, 0.01);
      corners.push(x + dy * half, y - dx * half, 0.01);
      if (index === 0) return;
      const [a, b, c, d] = [first - 2, first - 1, first, first + 1];
      triangles.push(a, b, c, c, b, d);
    });
  }
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(corners, 3));
  const places = corners.filter((_, i) => i % 3 !== 2);
  shape.setAttribute("uv", new Float32BufferAttribute(places, 2));
  shape.setIndex(triangles);
  shape.computeVertexNormals();
  const paint = wornPaint();
  // On top of everything else on the ground, however far away it is.
  Object.assign(paint, {
    polygonOffset: true,
    polygonOffsetFactor: -9,
    polygonOffsetUnits: -9,
  });
  const mesh = new Mesh(shape, paint);
  mesh.receiveShadow = true;
  return mesh;
}

/** One draw call for each part, however many cones there are. */
function makeCones(cones: Cone[]): InstancedMesh[] {
  const body = { blue: 0x1f5fd0, yellow: MARKING, orange: 0xf0641e };
  const stripe = { blue: CHALK, yellow: RUBBER, orange: CHALK };
  const parts: [BufferGeometry, (cone: Cone) => number][] = [
    [
      new ConeGeometry(0.1, 0.32, 12)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 0.17),
      ({ colour }) => body[colour],
    ],
    [
      new CylinderGeometry(0.048, 0.07, 0.07, 12)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 0.17),
      ({ colour }) => stripe[colour],
    ],
    [new BoxGeometry(0.23, 0.23, 0.02).translate(0, 0, 0.01), () => 0x2a2d31],
  ];
  return parts.map(([shape, colourOf]) => {
    const mesh = new InstancedMesh(
      shape,
      new MeshStandardMaterial({ roughness: 0.55 }),
      cones.length,
    );
    // Its size is only measured once, and cones can be knocked out of it.
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    cones.forEach((cone, index) => {
      mesh.setColorAt(index, new Color(colourOf(cone)));
    });
    return mesh;
  });
}

/** Frees the graphics memory of something that has left the scene. */
function dispose(root: Object3D) {
  root.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    part.geometry.dispose();
    part.material.map?.dispose();
    part.material.dispose();
    if (part instanceof InstancedMesh) part.dispose();
  });
}

/** The dark patch right under a car, which the sun's shadow alone misses. */
function makeShadow(spec: CarSpec): Mesh {
  const { wheelbase, track_rear, front_weight } = spec.chassis;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2D canvas");
  softDisc(context, 32);
  const shadow = new Mesh(
    new PlaneGeometry(wheelbase * 2, track_rear * 1.7),
    new MeshBasicMaterial({
      map: new CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
    }),
  );
  shadow.position.set(wheelbase * (0.5 - front_weight) + 0.1, 0, 0.015);
  return shadow;
}
