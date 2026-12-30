// The car you see: a model from a GLB file, or a box car if that can't be had.
// Both use the axes of the physics: x forward, y left and z up.
import {
  Box3,
  BoxGeometry,
  CylinderGeometry,
  Group,
  LoadingManager,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  TorusGeometry,
  Vector3,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { bendWrist } from "./finish.ts";
import { retry } from "./retry.ts";
import { overhangOf } from "./run.ts";
import type { CarSpec } from "./spec.ts";

/** A car with the parts that move. */
export interface CarParts {
  car: Object3D;
  /** Everything that leans. */
  body: Object3D;
  /** Front left, front right, rear left, rear right. */
  wheels: { steer: Object3D; spin: Object3D }[];
  /** Turns round its own z. */
  steeringWheel: Object3D;
  /** Forearms that point along their own z, and the hands they reach for. */
  arms: Arm[];
  /** Where the driver looks from. */
  eyes: Object3D;
}

export interface Arm {
  forearm: Object3D;
  hand: Object3D;
  /** From the elbow to the hand as they were made, m. */
  length: number;
  /** From the elbow to where the sleeve ends, inside the glove, m. */
  sleeve: number;
}

/** What the wheels have to be called in a model, in the order of the physics. */
export const WHEELS = ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"] as const;

/** glTF has z forward, x left and y up. */
export const FROM_GLTF = new Matrix4().set(
  ...[0, 0, 1, 0],
  ...[1, 0, 0, 0],
  ...[0, 1, 0, 0],
  ...[0, 0, 0, 1],
);

export async function loadModel(url: string): Promise<Object3D> {
  const { scene } = await retry(() => new GLTFLoader().loadAsync(url));
  return scene;
}

/** Opens a GLB file that is already here, and nothing it points to elsewhere. */
export async function readModel(file: ArrayBuffer): Promise<Object3D> {
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (/^(data|blob):/i.test(url)) return url;
    throw new Error("A car can't fetch anything from outside its own file.");
  });
  return (await new GLTFLoader(manager).parseAsync(file, "")).scene;
}

/** Where the axles are, and how far apart the wheels are. */
function layoutOf({ chassis }: CarSpec) {
  const { wheelbase, track_front, track_rear, front_weight } = chassis;
  const front = wheelbase * (1 - front_weight);
  const rear = front - wheelbase;
  return {
    front,
    rear,
    wheels: [
      [front, track_front / 2],
      [front, -track_front / 2],
      [rear, track_rear / 2],
      [rear, -track_rear / 2],
    ] as [x: number, y: number][],
  };
}

/** Turns something from glTF's axes to ours. */
function turned(...children: Object3D[]): Group {
  const group = new Group();
  group.quaternion.setFromRotationMatrix(FROM_GLTF);
  group.add(...children);
  return group;
}

/**
 * Stretches a model to the measurements in the spec. The physics decides where
 * the wheels are, so they go there, and the body is fitted between them. `spare`
 * is a steering wheel for a model without one that turns.
 */
export function fitModel(
  model: Object3D,
  spec: CarSpec,
  spare?: Object3D,
): CarParts {
  const copy = model.clone();
  copy.updateMatrixWorld(true);
  const found = WHEELS.map((name) => {
    const wheel = copy.getObjectByName(name);
    if (!wheel) throw new Error(`The model has no ${name}`);
    const at = wheel.getWorldPosition(new Vector3());
    const size = new Box3().setFromObject(wheel).getSize(new Vector3());
    return { wheel, at, size };
  }) as [Found, Found, Found, Found];
  type Found = { wheel: Object3D; at: Vector3; size: Vector3 };
  const [fl, fr, rl, rr] = found;

  const { radius, width } = spec.tyres;
  const { front, rear, wheels: places } = layoutOf(spec);
  const car = new Group();
  // The spec has one size for all four wheels. A model can have bigger ones at
  // the back, and they stay bigger by as much.
  const usual = (axis: "x" | "y" | "z") =>
    found.reduce((sum, { size }) => sum + size[axis], 0) / 4;
  const [wide, high, long] = [usual("x"), usual("y"), usual("z")];
  const wheels = found.map(({ wheel, size }, index) => {
    const [x, y] = places[index] ?? [0, 0];
    // Out of the body, so that it doesn't lean with it.
    wheel.removeFromParent();
    wheel.position.set(0, 0, 0);
    const spin = turned(wheel);
    // Across the tyre is x in glTF.
    spin.children[0]?.scale.multiply(
      new Vector3(width / wide, (2 * radius) / high, (2 * radius) / long),
    );
    const steer = new Group();
    // Whatever its size, it stands on the ground.
    steer.position.set(x, y, (radius * size.y) / high);
    // Spinning has to happen in our axes, outside the turn from glTF's.
    const axle = new Group();
    axle.add(spin);
    steer.add(axle);
    // A brake caliper steers with its wheel, but doesn't turn round with it.
    const caliper = copy.getObjectByName(
      wheel.name.replace("Wheel", "Caliper"),
    );
    if (caliper) {
      caliper.removeFromParent();
      caliper.position.set(0, 0, 0);
      caliper.scale.copy(wheel.scale);
      steer.add(turned(caliper));
    }
    car.add(steer);
    return { steer, spin: axle };
  });

  const [frontAxle, rearAxle] = [
    (fl.at.z + fr.at.z) / 2,
    (rl.at.z + rr.at.z) / 2,
  ];
  const track = (fl.at.x - fr.at.x + rl.at.x - rr.at.x) / 2;
  const along = (front - rear) / (frontAxle - rearAxle);
  const across =
    (spec.chassis.track_front + spec.chassis.track_rear) / 2 / track;
  const shell = new Group();
  shell.add(turned(copy));
  shell.scale.set(along, across, 1);
  shell.position.set(
    rear - rearAxle * along,
    0,
    // Bigger wheels lift the car.
    radius - (fl.size.y + rl.size.y) / 4,
  );
  const body = new Group();
  body.add(shell);
  car.add(body);
  const eyes = copy.getObjectByName("Driver_Eyes") ?? eyesIn(body, car, spec);
  return {
    car,
    body,
    wheels,
    eyes,
    arms: armsIn(copy),
    steeringWheel:
      copy.getObjectByName("Steering_Wheel") ??
      hang(spare?.clone() ?? plainSteeringWheel(), eyes),
  };
}

/** The arms of the game's own drivers. Other models have none that move. */
function armsIn(model: Object3D): Arm[] {
  return ["L", "R"].flatMap((side) => {
    const forearm = model.getObjectByName(`Forearm_${side}`);
    const hand = model.getObjectByName(`Hand_${side}`);
    if (!forearm?.parent || !hand) return [];
    const length = reachOf(forearm, hand).length();
    const end = new Box3();
    for (const { geometry } of meshesIn(forearm)) {
      geometry.computeBoundingBox();
      if (geometry.boundingBox) end.union(geometry.boundingBox);
    }
    const sleeve = end.max.z;
    // Any file can use these names, for things that aren't arms.
    return length > 0.05 && sleeve > 0.05 && Number.isFinite(sleeve)
      ? [{ forearm, hand, length, sleeve }]
      : [];
  });
}

function meshesIn(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((part) => {
    if (part instanceof Mesh) meshes.push(part);
  });
  return meshes;
}

/** From a forearm's elbow to its hand, in the axes the forearm is placed in. */
const reachOf = ({ parent, position }: Object3D, hand: Object3D) => {
  const at = hand.getWorldPosition(new Vector3());
  return (parent ? parent.worldToLocal(at) : at).sub(position);
};

/** Turns the steering wheel, with the driver's arms. `angle` is in rad. */
export function turnSteeringWheel(
  { steeringWheel, arms }: CarParts,
  angle: number,
) {
  steeringWheel.rotation.z = angle;
  for (const { forearm, hand, length, sleeve } of arms) {
    const reach = reachOf(forearm, hand);
    // Only the sleeve stretches. The glove doesn't, so what it covers has to stay
    // as long as it is, or the sleeve would come out of it.
    forearm.scale.z = (reach.length() - (length - sleeve)) / sleeve;
    forearm.quaternion.setFromUnitVectors(ALONG, reach.normalize());
    bendWrist(hand, forearm.getWorldPosition(new Vector3()));
  }
}
const ALONG = new Vector3(0, 0, 1);

/**
 * Somewhere to look from in a car that doesn't say where its driver sits: a
 * little behind the middle, and high enough to see over everything in front.
 */
function eyesIn(body: Object3D, car: Object3D, spec: CarSpec): Object3D {
  const { front, rear } = layoutOf(spec);
  const x = rear + 0.42 * (front - rear);
  let top = 0.5;
  const at = new Vector3();
  car.updateMatrixWorld(true);
  body.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const points = part.geometry.getAttribute("position");
    for (let i = 0; i < points.count; i++) {
      at.fromBufferAttribute(points, i).applyMatrix4(part.matrixWorld);
      // Closer than this it can be a driver, who came with the model. The width
      // is a whole cockpit's, because a flat panel has points only at its ends.
      if (at.x > x + 0.2 && Math.abs(at.y) < 0.4) top = Math.max(top, at.z);
    }
  });
  const eyes = new Group();
  eyes.position.set(x, 0, Math.min(top + 0.18, 1.6));
  body.add(eyes);
  return eyes;
}

/**
 * Hangs a steering wheel in front of these eyes, for a car whose own one can't be
 * told from the rest. On the wheel x is to the right, y up and z to the driver.
 */
function hang(wheel: Object3D, eyes: Object3D): Object3D {
  const column = new Group();
  // It leans away from the driver at the top.
  const [sin, cos] = [Math.sin(0.45), Math.cos(0.45)];
  column.quaternion.setFromRotationMatrix(
    new Matrix4().makeBasis(
      new Vector3(0, -1, 0),
      new Vector3(sin, 0, cos),
      new Vector3(-cos, 0, sin),
    ),
  );
  column.position.set(0.4, 0, -0.21);
  column.add(wheel);
  eyes.add(column);
  return wheel;
}

/** A plain ring, for when there is no better one. */
function plainSteeringWheel(): Object3D {
  const dark = new MeshStandardMaterial({ color: 0x17191c });
  const mark = new MeshStandardMaterial({ color: 0xffd02b });
  return new Group().add(
    new Mesh(new TorusGeometry(0.125, 0.012, 12, 48), dark),
    new Mesh(new BoxGeometry(0.235, 0.045, 0.012), dark),
    // At the top, to show how far it is turned.
    new Mesh(new BoxGeometry(0.022, 0.0265, 0.0265), mark).translateY(0.125),
  );
}

/** The steering wheel of a model by itself, without the driver's hands. */
export function steeringWheelOf(model: Object3D): Object3D | undefined {
  const wheel = model.getObjectByName("Steering_Wheel")?.clone();
  for (const side of ["L", "R"]) {
    wheel?.getObjectByName(`Hand_${side}`)?.removeFromParent();
  }
  return wheel;
}

export function boxCar(spec: CarSpec): CarParts {
  const { wheelbase, track_front, track_rear } = spec.chassis;
  const { radius, width } = spec.tyres;
  const { front, rear, wheels: places } = layoutOf(spec);
  const { nose } = overhangOf(spec);
  // Settings allow tyres wider than the car, which would turn the body inside out.
  const inside = Math.max(Math.min(track_front, track_rear) - width, 0.3);

  const paint = new MeshStandardMaterial({ color: 0xf3f1ea });
  const accent = new MeshStandardMaterial({ color: 0xffd02b });
  const dark = new MeshStandardMaterial({ color: 0x17191c });
  const box = (
    material: MeshStandardMaterial,
    size: [number, number, number],
    at: [number, number, number],
  ) => {
    const mesh = new Mesh(new BoxGeometry(...size), material);
    mesh.position.set(...at);
    return mesh;
  };

  const body = new Group();
  const tub = inside * 0.62;
  body.add(
    // Main box, from just behind the front wheels to the rear axle.
    box(paint, [wheelbase, tub, 0.36], [(front + rear) / 2 - 0.1, 0, 0.32]),
    // A narrower nose, so it is clear which way the car points.
    box(paint, [0.95, tub * 0.55, 0.24], [front + nose - 0.475, 0, 0.26]),
    box(accent, [0.96, tub * 0.16, 0.245], [front + nose - 0.475, 0, 0.262]),
    // Cockpit and headrest.
    box(dark, [0.6, tub * 0.6, 0.02], [0.05, 0, 0.505]),
    box(accent, [0.16, tub * 0.45, 0.28], [-0.33, 0, 0.62]),
  );

  const car = new Group();
  car.add(body);

  const tyreShape = new CylinderGeometry(radius, radius, width, 24);
  const rimShape = new CylinderGeometry(
    radius * 0.6,
    radius * 0.6,
    width * 1.02,
    16,
  );
  const eyes = eyesIn(body, car, spec);
  const wheels = places.map(([x, y]) => {
    const steer = new Group();
    steer.position.set(x, y, radius);
    const spin = new Group();
    // The bar across the rim is there so you can see the wheel turning.
    spin.add(
      new Mesh(tyreShape, dark),
      new Mesh(rimShape, paint),
      box(dark, [radius * 1.1, width * 1.04, radius * 0.16], [0, 0, 0]),
    );
    steer.add(spin);
    car.add(steer);
    return { steer, spin };
  });
  const steeringWheel = hang(plainSteeringWheel(), eyes);
  return { car, body, wheels, eyes, steeringWheel, arms: [] };
}
