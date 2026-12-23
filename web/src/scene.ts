// Draws the car, the cones and the ground. It uses the same axes as the
// physics, so x is forward, y is left and z is up.
import {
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
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  type Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  boxCar,
  type CarParts,
  fitModel,
  steeringWheelOf,
  turnSteeringWheel,
} from "./car.ts";
import type { CarState } from "./car-state.ts";
import { type Look, PAINT } from "./look.ts";
import { boxOf, crossing } from "./run.ts";
import { makeBarriers, makeCircuit, makeHills } from "./scenery.ts";
import { HORIZON, Sky, SUN } from "./sky.ts";
import type { CarSpec } from "./spec.ts";
import { type Readout, WheelFace } from "./steering-wheel.ts";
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
const TARMAC = 0x5a5f66;
const CHALK = 0xf3f1ea;
const MARKING = 0xffd02b;
const RUBBER = 0x17191c;

/** The box round a formula car, m. */
const USUAL_LENGTH = 2.5;
/** Size of one repeat of the ground pattern, m. */
const TILE = 10;
const MARKING_WIDTH = 0.1;
/** Half the size of the square round the car that has shadows, m. */
const SHADOWS = 32;
/** How quickly a cone sliding along the ground slows down, m/s^2. */
const CONE_FRICTION = 7;

/** From behind the car, or from the driver's seat. */
export type View = "chase" | "driver";

/** How much there is to draw. */
export type Graphics = "full" | "light";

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
  readonly #sun = new DirectionalLight(0xfff1dc, 3.4);
  readonly #hills = makeHills();
  #surroundings = new Group();
  #graphics: Graphics = "full";
  readonly #ground: Mesh;
  readonly #reflection: Texture;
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
  /** How far the camera keeps away. 1 for a formula car, and less for a kart. */
  #size = 1;
  /** Where to watch the race from. */
  view: View = "chase";
  /** Direction the camera looks. It trails the car, which shows up slides. */
  #heading = 0;
  /** How far the driver's head is turned, rad. */
  #glance = 0;

  /**
   * Without a model it draws a box car. Throws if the browser can't do WebGL.
   */
  constructor(canvas: HTMLCanvasElement, model?: Object3D) {
    this.#renderer = new WebGLRenderer({ canvas, antialias: true });
    this.#camera.up.set(0, 0, 1);
    this.#renderer.toneMapping = NeutralToneMapping;
    this.#renderer.toneMappingExposure = 1.15;
    // Fades the land into the sky, so it seems to have no edge.
    this.#scene.fog = new Fog(HORIZON, 90, 900);
    // The sky lights everything from above, and the ground a little from below.
    this.#scene.add(new HemisphereLight(0xdbe7f4, 0xaaa59c, 2.3));
    this.#sun.castShadow = true;
    // Shadows are only drawn round the car, where they can be seen well.
    this.#sun.shadow.mapSize.set(2048, 2048);
    this.#sun.shadow.bias = -0.0004;
    this.#sun.shadow.normalBias = 0.02;
    // Some light always finds its way round into the shade.
    this.#sun.shadow.intensity = 0.8;
    const { camera } = this.#sun.shadow;
    [camera.left, camera.right] = [-SHADOWS, SHADOWS];
    [camera.bottom, camera.top] = [-SHADOWS, SHADOWS];
    [camera.near, camera.far] = [10, 170];
    this.#scene.add(this.#sun, this.#sun.target, this.#hills);

    this.#ground = makeGround();
    this.#scene.add(this.#ground);
    // Before the sky joins the scene, because this borrows it.
    this.#reflection = this.#sky.reflection(this.#renderer);
    this.setModel(model);
    this.#spareWheel = model && steeringWheelOf(model);
    this.#scene.add(this.#sky.dome);
    this.setGraphics("full");
  }

  /** Changes which car is drawn, from the next `setCar` on. */
  setModel(model: Object3D | undefined) {
    this.#model = model;
    if (model) this.#polish(model);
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

  /** "light" leaves out what costs a weak graphics chip the most. */
  setGraphics(graphics: Graphics) {
    this.#graphics = graphics;
    const isFull = graphics === "full";
    this.#renderer.shadowMap.enabled = isFull;
    this.#sun.castShadow = isFull;
    this.#sky.hasClouds = isFull;
    this.#scene.traverse((part) => {
      if (part instanceof Mesh) part.material.needsUpdate = true;
    });
  }

  /** Gives shiny paint and metal something to reflect. */
  #polish(model: Object3D) {
    model.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      if (!(part.material instanceof MeshStandardMaterial)) return;
      // Not for the whole scene, or the ground would pay for it on every pixel.
      part.material.envMap = this.#reflection;
      part.material.envMapIntensity = 0.75;
      part.castShadow = part.receiveShadow = true;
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
    // A circuit has its own land. The other tracks are on an open car park.
    this.#ground.visible = !track.circuit;
    this.#surroundings = new Group().add(
      makeBarriers(track),
      makeCircuit(track),
    );
    this.#scene.add(this.#markings, this.#surroundings, ...this.#cones);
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
    const { front, back } = boxOf(spec);
    this.#size = Math.sqrt((front + back) / USUAL_LENGTH);
    this.#scene.add(this.#parts.car);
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
    this.#sky.move(seconds);
    const { car, body, wheels } = this.#parts;
    car.position.set(0, 0, 0);
    car.rotation.z = 0;
    body.rotation.set(0, 0, 0);
    wheels.forEach(({ steer }, index) => {
      steer.rotation.z = index < 2 ? 0.25 : 0;
    });
    turnSteeringWheel(this.#parts, 1);
    this.#stage?.move(seconds);
    this.#surround(0, 0);
    this.#resize();
    // Further back when the picture is narrow, or the car wouldn't fit.
    this.#camera.up.set(0, 0, 1);
    this.#camera.near = NEAR;
    const wanted = 5.2 * this.#size * Math.max(1, 1.25 / this.#camera.aspect);
    // Where a barrier is in the way, it stays closer and sees wider instead.
    const distance = Math.min(wanted, this.#roomTowards(turn));
    const height = Math.tan(MathUtils.degToRad(FIELD_OF_VIEW / 2)) * wanted;
    this.#camera.fov = MathUtils.radToDeg(2 * Math.atan(height / distance));
    this.#camera.position.set(
      distance * Math.cos(turn),
      distance * Math.sin(turn),
      1.55 * this.#size,
    );
    this.#camera.lookAt(0, 0, 0.45 * this.#size);
    this.#aside = aside;
    this.#stepAside();
    this.#renderer.render(this.#scene, this.#camera);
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

    this.#sky.move(seconds);
    this.#surround(pose.x, pose.y);

    this.#resize();
    if (this.view === "driver") this.#sitInside(pose, seconds);
    else this.#follow(pose, seconds);
    this.#renderer.render(this.#scene, this.#camera);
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
    this.#frame(FIELD_OF_VIEW, NEAR);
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

  /** Keeps the sky, the hills, the sun and the ground round the car. */
  #surround(x: number, y: number) {
    for (const far of [this.#sky.dome, this.#hills]) far.position.set(x, y, 0);
    this.#sun.target.position.set(x, y, 0);
    this.#sun.position.copy(this.#sun.target.position).addScaledVector(SUN, 90);
    // The ground follows a whole tile at a time, so it never runs out and never
    // seems to move.
    this.#ground.position.x = Math.round(x / TILE) * TILE;
    this.#ground.position.y = Math.round(y / TILE) * TILE;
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
function softDisc(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  darkness: number,
) {
  const fade = context.createRadialGradient(x, y, 0, x, y, radius);
  fade.addColorStop(0, `rgb(0 0 0 / ${darkness})`);
  fade.addColorStop(0.5, `rgb(0 0 0 / ${darkness * 0.7})`);
  fade.addColorStop(1, "rgb(0 0 0 / 0)");
  context.fillStyle = fade;
  context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
}

function makeGround(): Mesh {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2D canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  // Stones in the tarmac. They are what shows how fast you are going.
  for (let i = 0; i < 9000; i++) {
    const light = Math.random();
    context.fillStyle = light > 0.5 ? "#00000026" : "#ffffff";
    const stone = 1 + Math.random() * 2;
    context.fillRect(Math.random() * size, Math.random() * size, stone, stone);
  }
  // Faint worn patches that can still be made out further away.
  for (let i = 0; i < 10; i++) {
    const radius = 40 + Math.random() * 60;
    const x = radius + Math.random() * (size - 2 * radius);
    const y = radius + Math.random() * (size - 2 * radius);
    softDisc(context, x, y, radius, 0.12);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  const width = 500;
  texture.repeat.set(width / TILE, width / TILE);
  const mesh = new Mesh(
    new PlaneGeometry(width, width),
    new MeshLambertMaterial({ color: TARMAC, map: texture }),
  );
  mesh.receiveShadow = true;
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
  shape.setIndex(triangles);
  shape.computeVertexNormals();
  const paint = new MeshLambertMaterial({ color: CHALK });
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
      new MeshLambertMaterial(),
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
  softDisc(context, 32, 32, 32, 0.6);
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
