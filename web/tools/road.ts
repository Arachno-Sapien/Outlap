// What the road cars share: tyres, rims, and putting a finished car together.
//
// Each car has a script of its own for its body: make-tarn.ts, make-bulwark.ts and
// make-perigee.ts. All three are original designs, with 0, 0, 0 on the ground
// halfway between the axles.
import {
  CircleGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Shape,
  Vector2,
  Vector3,
} from "three";
import {
  addDriver,
  facing,
  Part,
  type Point2,
  type Point3,
  place,
  sheet,
  TO_GLTF,
  v,
  writeCar,
} from "./build.ts";
import { makeSteeringWheel } from "./steering-wheel.ts";

/** What a car's script needs from its spec in cars/. */
interface Measured {
  chassis: { wheelbase: number; track_front: number; track_rear: number };
  tyres: { radius: number; width: number };
}

/** The brake disc, as shares of the rim: its edges, and how far out it sits. */
const DISC = { outer: 0.82, inner: 0.4, at: 0.1 };

/** A shape turned on a lathe round the axle, from pairs of radius and y. */
export const turned = (profile: Point2[], segments = 48) =>
  new LatheGeometry(
    profile.map(([r, y]) => new Vector2(r, y)),
    segments,
  );

/** The room inside a tyre, for a car's script to fill with spokes. */
export interface Rim {
  /** Radius of the edge that the spokes reach, m. */
  radius: number;
  /** How far out the face of the rim is from the middle of the tyre, m. */
  face: number;
}

/**
 * A left wheel: the tyre, the barrel of the rim and the brake disc. y is outwards.
 * `addSpokes` puts the rest in, which is what gives each car its own wheels.
 */
export function makeWheel(
  { radius, width }: Measured["tyres"],
  addSpokes: (wheel: Part, rim: Rim) => void,
): Part {
  const wheel = new Part();
  const half = width / 2;
  const rim = radius * 0.735;
  const side: Point2[] = [
    [rim, half - 0.02],
    [rim + 0.008, half - 0.006],
    [rim + 0.03, half],
    [radius - 0.03, half - 0.004],
    [radius - 0.01, half - 0.016],
    [radius, half - 0.036],
  ];
  wheel.add(
    "rubber",
    turned(
      [...side.map(([r, y]) => [r, -y] as Point2), ...side.toReversed()],
      48,
    ),
  );
  wheel.add(
    "gunmetal",
    // The barrel, seen from outside between the spokes.
    turned([
      [rim + 0.002, half - 0.018],
      [rim - 0.006, half - 0.01],
      [rim - 0.016, half - 0.022],
      [rim - 0.02, -half + 0.03],
      [rim + 0.002, -half + 0.016],
    ]),
    // The back of the hub, so that nobody can look through the wheel.
    new CylinderGeometry(rim - 0.018, rim - 0.018, 0.004, 40).translate(
      0,
      -half * 0.55,
      0,
    ),
  );
  // The disc is a ring on a hat, with grooves that show how fast it turns. Its
  // back is left out, because the barrel hides it.
  const [disc, inner, at] = [
    rim * DISC.outer,
    rim * DISC.inner,
    half * DISC.at,
  ];
  wheel.add(
    "metal",
    turned(
      [
        [disc, at - 0.014],
        [disc, at + 0.014],
        [inner, at + 0.014],
      ],
      40,
    ),
  );
  wheel.add(
    "gunmetal",
    turned(
      [
        [inner, at + 0.012],
        [inner - 0.006, at + 0.036],
        [0.001, at + 0.037],
      ],
      24,
    ),
  );
  for (let i = 0; i < 10; i++) {
    const [from, to] = [(i / 10) * 2 * Math.PI, (i / 10) * 2 * Math.PI + 0.3];
    const on = (r: number, angle: number) =>
      new Vector3(r * Math.cos(angle), at + 0.0148, r * Math.sin(angle));
    const [low, high] = [inner * 1.08, disc * 0.97];
    wheel.add(
      "trim",
      facing(
        sheet([
          [on(low, from), on(high, to)],
          [on(low, from + 0.014), on(high, to + 0.009)],
        ]),
        new Vector3(0, 1, 0),
      ),
    );
  }
  addSpokes(wheel, { radius: rim - 0.012, face: half - 0.03 });
  return wheel;
}

/**
 * What squeezes the disc of a left or a right wheel, behind the axle at the front and
 * ahead of it at the back, as racing cars have them. `spot` is the angle of its
 * middle, 0 for straight ahead and rising towards the top.
 */
function makeCaliper({ radius, width }: Measured["tyres"], spot: number): Part {
  const rim = radius * 0.735;
  const at = (width / 2) * DISC.at;
  const [low, high] = [rim * 0.52, rim * DISC.outer + 0.014];
  const HALF = 0.52;
  const shape = new Shape();
  shape.absarc(0, 0, high, spot - HALF, spot + HALF, false);
  shape.absarc(0, 0, low, spot + HALF * 0.92, spot - HALF * 0.92, true);
  shape.closePath();
  const body = new ExtrudeGeometry(shape, {
    depth: 0.074,
    bevelSize: 0.006,
    bevelThickness: 0.006,
    bevelSegments: 1,
    curveSegments: 8,
  });
  // From a drawing seen from the left to standing on the axle, which is y.
  body
    .translate(0, 0, -0.037)
    .rotateX(Math.PI / 2)
    .translate(0, at, 0);
  const caliper = new Part().add("marking", body);
  for (const off of [-0.24, 0.24]) {
    const r = (low + high) / 2;
    caliper.add(
      "gunmetal",
      new CircleGeometry(0.017, 12)
        .rotateX(-Math.PI / 2)
        .translate(
          r * Math.cos(spot + off),
          at + 0.0445,
          -r * Math.sin(spot + off),
        ),
    );
  }
  return caliper;
}

interface Seated {
  /** The middle of the steering wheel. Its y is where the seat is. */
  column: Point3;
  /** How far the column leans, rad. 0 is upright. */
  lean: number;
  /** Where the driver looks from. */
  eyes: Point3;
  /** The left elbow, with y measured from the middle of the seat. */
  elbow: Point3;
}

/** The end of an exhaust pipe, where the game puts flames when nitro burns. */
interface Pipe {
  at: Point3;
  /** Which way the gas comes out. */
  out: Point3;
}

/** Puts a body on its wheels with a driver in it, and writes it to assets/cars. */
export async function finishCar(
  name: string,
  file: string,
  body: Part,
  { chassis, tyres }: Measured,
  makeOwnWheel: () => Part,
  { column, lean, eyes, elbow }: Seated,
  pipes: Pipe[] = [],
) {
  const { wheelbase, track_front, track_rear } = chassis;
  const car = new Group();
  car.name = name;
  car.add(body.build("Body", TO_GLTF));
  for (const [corner, x, y] of [
    ["FL", wheelbase / 2, track_front / 2],
    ["FR", wheelbase / 2, -track_front / 2],
    ["RL", -wheelbase / 2, track_rear / 2],
    ["RR", -wheelbase / 2, -track_rear / 2],
  ] as [string, number, number][]) {
    // A right wheel is a left one turned round, so its rim faces outwards too.
    const turn = new Matrix4().makeRotationZ(y > 0 ? 0 : Math.PI);
    const matrix = TO_GLTF.clone().multiply(turn);
    const wheel = makeOwnWheel().build(`Wheel_${corner}`, matrix);
    car.add(place(wheel, [x, y, tyres.radius]));
    // Turned round with its wheel, so on the right the angle is mirrored.
    const behindAxle = x > 0 ? Math.PI : 0;
    const spot = y > 0 ? behindAxle : Math.PI - behindAxle;
    const caliper = makeCaliper(tyres, spot).build(`Caliper_${corner}`, matrix);
    car.add(place(caliper, [x, y, tyres.radius]));
  }
  for (const [index, { at, out }] of pipes.entries()) {
    const end = place(new Group(), at);
    end.name = `Exhaust_${index + 1}`;
    // The gas goes along its z.
    end.quaternion.setFromUnitVectors(
      new Vector3(0, 0, 1),
      v(out).applyMatrix4(TO_GLTF).normalize(),
    );
    car.add(end);
  }
  // The column leans back towards the driver, who turns the wheel round its z.
  const holder = place(new Group(), column);
  holder.name = "Steering_Column";
  holder.rotation.set(lean, Math.PI, 0);
  const steeringWheel = makeSteeringWheel().build(
    "Steering_Wheel",
    new Matrix4(),
  );
  holder.add(steeringWheel);
  car.add(holder);
  await addDriver(car, steeringWheel, {
    eyes,
    elbow,
    radius: 0.036,
    seat: column[1],
  });
  await writeCar(car, file);
}
