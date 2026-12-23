// Engines to choose from.
//
// These are typical of their kind, breathing through the 20 mm restrictor that
// the event rules ask for. None is a real make, and the numbers are estimates.
import type { CarSpec } from "./spec.ts";

export interface Engine {
  id: string;
  name: string;
  /** Size in cc. The rules allow 710. */
  size: number;
  cylinders: number;
  /** With everything bolted to it, kg. */
  mass: number;
  character: string;
  /** Engine speed in rad/s and torque in N m. */
  torque_curve: [speed: number, torque: number][];
  gear_ratios: number[];
  final_drive: number;
}

/** The one in cars/reference-cv.json, which is what the masses are measured from. */
export const USUAL_ENGINE = "four-600";

const SIX_SPEED = [2.67, 1.86, 1.42, 1.14, 0.96, 0.84];

export const ENGINES: Engine[] = [
  {
    id: "single-390",
    name: "390 cc single",
    size: 390,
    cylinders: 1,
    mass: 36,
    character: "Light, but you have to keep the revs up.",
    torque_curve: [
      [262, 22],
      [420, 29],
      [580, 34],
      [733, 37],
      [890, 35],
      [1000, 31],
      [1080, 25],
    ],
    gear_ratios: SIX_SPEED,
    final_drive: 8.6,
  },
  {
    id: "single-450",
    name: "450 cc single",
    size: 450,
    cylinders: 1,
    mass: 33,
    character: "The lightest engine here, with a five-speed gearbox.",
    torque_curve: [
      [262, 26],
      [420, 35],
      [600, 43],
      [735, 46],
      [880, 44],
      [1010, 38],
      [1120, 30],
    ],
    gear_ratios: [2.4, 1.75, 1.36, 1.1, 0.91],
    final_drive: 9,
  },
  {
    id: USUAL_ENGINE,
    name: "600 cc four",
    size: 600,
    cylinders: 4,
    mass: 58,
    character:
      "The classic choice. It revs the highest and has the most power.",
    torque_curve: [
      [314.16, 35],
      [471.24, 44],
      [628.32, 50],
      [785.4, 53],
      [942.48, 55],
      [1099.56, 55],
      [1204.28, 52],
      [1256.64, 49.5],
      [1361.36, 40],
    ],
    gear_ratios: [2.75, 2, 1.667, 1.444, 1.304, 1.208],
    final_drive: 7.3,
  },
  {
    id: "twin-650",
    name: "650 cc twin",
    size: 650,
    cylinders: 2,
    mass: 54,
    character: "Strong at low revs, so you change gear less.",
    torque_curve: [
      [262, 42],
      [420, 53],
      [580, 60],
      [735, 62],
      [860, 58],
      [960, 51],
      [1050, 41],
    ],
    gear_ratios: [2.44, 1.71, 1.33, 1.11, 0.97, 0.85],
    final_drive: 7.4,
  },
  {
    id: "twin-700",
    name: "700 cc twin",
    size: 700,
    cylinders: 2,
    mass: 62,
    character: "The most torque, but also the heaviest.",
    torque_curve: [
      [262, 48],
      [420, 60],
      [560, 67],
      [680, 68],
      [800, 63],
      [900, 55],
      [980, 44],
    ],
    gear_ratios: [2.44, 1.71, 1.33, 1.11, 0.97, 0.85],
    final_drive: 6.8,
  },
];

/** The most power an engine gives, W. */
export const powerOf = ({ torque_curve }: Pick<Engine, "torque_curve">) =>
  Math.max(...torque_curve.map(([speed, torque]) => speed * torque));

/** Which engine a car has. Undefined for a motor, or one that was altered. */
export function engineIn({ powertrain }: CarSpec): Engine | undefined {
  if (powertrain.type !== "cv") return undefined;
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  return ENGINES.find(({ torque_curve }) =>
    same(torque_curve, powertrain.torque_curve),
  );
}

/**
 * The same car with another engine. The gearbox comes with it, and the car gets
 * lighter or heavier by the difference. Other changes to the car stay.
 */
export function withEngine(
  car: CarSpec,
  engine: Engine,
  usual: CarSpec,
): CarSpec {
  const usualMass = ENGINES.find(({ id }) => id === USUAL_ENGINE)?.mass ?? 0;
  // A motor and its battery weigh as much as the usual engine and its fuel. So
  // does an engine altered in the settings, because nothing says what it was.
  const before = engineIn(car)?.mass ?? usualMass;
  const { torque_curve, gear_ratios, final_drive } = engine;
  const base = car.powertrain.type === "cv" ? car.powertrain : usual.powertrain;
  return {
    ...car,
    chassis: { ...car.chassis, mass: car.chassis.mass + engine.mass - before },
    powertrain: { ...base, torque_curve, gear_ratios, final_drive },
  };
}

/** The same car with the electric motor. */
export function withMotor(car: CarSpec, usual: CarSpec): CarSpec {
  const engine = engineIn(car);
  const usualMass = ENGINES.find(({ id }) => id === USUAL_ENGINE)?.mass ?? 0;
  const mass = car.chassis.mass + usualMass - (engine?.mass ?? usualMass);
  return {
    ...car,
    chassis: { ...car.chassis, mass },
    powertrain: usual.powertrain,
  };
}
