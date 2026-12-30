// Engines to choose from.
//
// These are typical of their kind. None is a real make, and the numbers are
// estimates. The formula cars' engines breathe through the 20 mm restrictor that
// the event rules ask for. The karts' are two-strokes, as raced on long circuits.
// The road cars' have no rules to follow.
import type { CarSpec } from "./spec.ts";

export interface Engine {
  id: string;
  name: string;
  /** Size in cc. The rules for formula cars allow 710. */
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

export interface Motor {
  id: string;
  name: string;
  /** With its battery, kg. */
  mass: number;
  character: string;
  /** How many there are. Two are never quite in step, which can be heard. */
  count: number;
  torque_curve: [speed: number, torque: number][];
  /** The most the battery gives, W. */
  power_limit: number;
  gear_ratio: number;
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

/** The one in cars/kart-cv.json. */
export const USUAL_KART_ENGINE = "kart-twin-250";

export const KART_ENGINES: Engine[] = [
  {
    id: "kart-single-60",
    name: "60 cc single",
    size: 60,
    cylinders: 1,
    mass: 12,
    character: "What young drivers start with. Slow to build up speed.",
    torque_curve: [
      [733, 5.2],
      [890, 5.8],
      [1047, 6.4],
      [1152, 6.5],
      [1257, 6],
      [1414, 4.6],
      [1518, 3.2],
    ],
    gear_ratios: [1],
    final_drive: 9.5,
  },
  {
    id: "kart-single-100",
    name: "100 cc single",
    size: 100,
    cylinders: 1,
    mass: 18,
    character: "No gearbox at all. It revs to 18,000, so keep it spinning.",
    torque_curve: [
      [890, 8.8],
      [1047, 9.8],
      [1257, 11.5],
      [1466, 12],
      [1623, 11.4],
      [1780, 9.4],
      [1885, 6.5],
    ],
    gear_ratios: [1],
    final_drive: 8,
  },
  {
    id: "kart-single-125",
    name: "125 cc single",
    size: 125,
    cylinders: 1,
    mass: 32,
    character: "Six close gears and a narrow band of power to stay in.",
    torque_curve: [
      [838, 15],
      [943, 17],
      [1047, 19.5],
      [1152, 22.5],
      [1257, 25.5],
      [1361, 25.2],
      [1414, 24],
      [1487, 19],
    ],
    gear_ratios: [2.5, 1.92, 1.55, 1.29, 1.11, 0.98],
    final_drive: 4.15,
  },
  {
    id: USUAL_KART_ENGINE,
    name: "250 cc twin",
    size: 250,
    cylinders: 2,
    mass: 45,
    character: "A proper superkart: 230 km/h, with your elbows in the wind.",
    torque_curve: [
      [1047, 47],
      [1100, 50],
      [1180, 55.5],
      [1257, 56.5],
      [1330, 53],
      [1414, 38],
    ],
    gear_ratios: [2.25, 1.8, 1.48, 1.25, 1.09, 0.98],
    final_drive: 3,
  },
];

/** The first three are the ones in cars/road-*.json. */
export const ROAD_ENGINES: Engine[] = [
  {
    id: "road-four-2000",
    name: "2.0 litre turbo four",
    size: 2000,
    cylinders: 4,
    mass: 150,
    character: "The lightest. The turbo gives it all its pull early on.",
    torque_curve: [
      [314, 300],
      [420, 330],
      [524, 330],
      [628, 325],
      [733, 310],
      [800, 285],
      [859, 240],
    ],
    gear_ratios: [3.1, 2.15, 1.62, 1.28, 1.03, 0.85],
    final_drive: 3.9,
  },
  {
    id: "road-v8-4000",
    name: "4.0 litre V8",
    size: 4000,
    cylinders: 8,
    mass: 210,
    character: "Built for racing. Strong everywhere, with a deep burble.",
    torque_curve: [
      [314, 430],
      [419, 490],
      [524, 520],
      [628, 520],
      [733, 510],
      [817, 490],
      [880, 430],
    ],
    gear_ratios: [2.9, 2.05, 1.6, 1.3, 1.08, 0.9],
    final_drive: 3.6,
  },
  {
    id: "road-v10-5200",
    name: "5.2 litre V10",
    size: 5200,
    cylinders: 10,
    mass: 240,
    character: "The most power, and it howls all the way to 8,800 rpm.",
    torque_curve: [
      [314, 460],
      [419, 520],
      [524, 565],
      [628, 585],
      [733, 580],
      [822, 570],
      [869, 550],
      [921, 480],
    ],
    gear_ratios: [2.95, 2.1, 1.62, 1.32, 1.1, 0.93],
    final_drive: 3.45,
  },
  {
    id: "road-v8-6200",
    name: "6.2 litre V8",
    size: 6200,
    cylinders: 8,
    mass: 255,
    character:
      "The most pull from low revs, and long gears. Also the heaviest.",
    torque_curve: [
      [209, 520],
      [314, 590],
      [419, 625],
      [524, 620],
      [597, 595],
      [649, 555],
      [691, 490],
    ],
    gear_ratios: [2.66, 1.8, 1.35, 1.08, 0.88, 0.74],
    final_drive: 3.3,
  },
];

/** What formula cars have. A motor and its battery weigh as much as an engine. */
export const MOTORS: Motor[] = [
  {
    id: "motor-80",
    name: "Electric motor",
    mass: 58,
    character: "All its pull from standstill. The quickest car here.",
    count: 1,
    torque_curve: [
      [0, 220],
      [575.96, 220],
      [680.68, 180],
    ],
    power_limit: 80_000,
    gear_ratio: 3.9,
  },
];

/** The one in cars/kart-ev.json. */
export const USUAL_KART_MOTOR = "kart-motor-10";

export const KART_MOTORS: Motor[] = [
  {
    id: "kart-motors-5",
    name: "Twin 2.4 kW motors",
    mass: 16,
    character: "One in each rear wheel. Quick away, and all done at 40 km/h.",
    count: 2,
    torque_curve: [
      [0, 22],
      [218, 22],
      [419, 11.5],
      [500, 7],
    ],
    power_limit: 4800,
    gear_ratio: 6.1,
  },
  {
    id: USUAL_KART_MOTOR,
    name: "10 kW motor",
    mass: 34,
    character: "Cooled by two fans. Sharp out of corners, up to 100 km/h.",
    count: 1,
    torque_curve: [
      [0, 60],
      [167, 60],
      [419, 24],
      [545, 16],
    ],
    power_limit: 10_000,
    gear_ratio: 2.6,
  },
  {
    id: "kart-motor-20",
    name: "20 kW motor",
    mass: 46,
    character: "Enough to spin the tyres. Be gentle until it is straight.",
    count: 1,
    torque_curve: [
      [0, 95],
      [210, 95],
      [440, 45],
      [628, 30],
    ],
    power_limit: 20_000,
    gear_ratio: 2.35,
  },
];

/** What there is to choose from for each class. No road car has a motor. */
const ENGINES_FOR = {
  formula: ENGINES,
  kart: KART_ENGINES,
  road: ROAD_ENGINES,
};
const MOTORS_FOR = { formula: MOTORS, kart: KART_MOTORS, road: [] };
export const enginesFor = (car: CarSpec): Engine[] => ENGINES_FOR[car.class];
export const motorsFor = (car: CarSpec): Motor[] => MOTORS_FOR[car.class];

/** The most power an engine gives, W. */
export const powerOf = ({ torque_curve }: Pick<Engine, "torque_curve">) =>
  Math.max(...torque_curve.map(([speed, torque]) => speed * torque));

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Which engine a car has. Undefined for a motor, or one that was altered. */
export function engineIn(car: CarSpec): Engine | undefined {
  const { type, torque_curve } = car.powertrain;
  if (type !== "cv") return undefined;
  return enginesFor(car).find((engine) =>
    same(engine.torque_curve, torque_curve),
  );
}

/** Which motor a car has. Undefined for an engine, or one that was altered. */
export function motorIn(car: CarSpec): Motor | undefined {
  const { type, torque_curve, power_limit } = car.powertrain;
  if (type !== "ev") return undefined;
  return motorsFor(car).find(
    (motor) =>
      same(motor.torque_curve, torque_curve) &&
      motor.power_limit === power_limit,
  );
}

/** The one of these that comes closest to some power, W. */
const closest = <T>(all: T[], power: number, of: (one: T) => number) =>
  all.toSorted((a, b) => Math.abs(of(a) - power) - Math.abs(of(b) - power))[0];

/**
 * Which engine a car has, or had before somebody altered it in the settings.
 * Undefined for a motor.
 */
export function engineLike(car: CarSpec): Engine | undefined {
  const { type, torque_curve, gear_ratios, final_drive } = car.powertrain;
  if (type !== "cv") return undefined;
  // One with another torque curve still has its own gearbox. If that was altered
  // too, its power is the best clue.
  const engines = enginesFor(car);
  const gears = [gear_ratios, final_drive];
  const power = powerOf({ torque_curve: torque_curve as [number, number][] });
  return (
    engineIn(car) ??
    engines.find((one) => same([one.gear_ratios, one.final_drive], gears)) ??
    closest(engines, power, powerOf)
  );
}

/** What drives a car now, kg. */
function massOfDrive(car: CarSpec): number {
  const drive =
    engineLike(car) ??
    motorIn(car) ??
    closest(
      motorsFor(car),
      car.powertrain.power_limit ?? 0,
      ({ power_limit }) => power_limit,
    );
  return drive?.mass ?? 0;
}

/** The same car with something else driving it. Other changes to it stay. */
function withDrive(
  car: CarSpec,
  mass: number,
  powertrain: CarSpec["powertrain"],
): CarSpec {
  const next = car.chassis.mass + mass - massOfDrive(car);
  return { ...car, chassis: { ...car.chassis, mass: next }, powertrain };
}

/** `usual` is a car with an engine, for what doesn't come with one. */
export function withEngine(
  car: CarSpec,
  engine: Engine,
  usual: CarSpec,
): CarSpec {
  const { mass, torque_curve, gear_ratios, final_drive } = engine;
  const base = car.powertrain.type === "cv" ? car.powertrain : usual.powertrain;
  return withDrive(car, mass, {
    ...base,
    torque_curve,
    gear_ratios,
    final_drive,
  });
}

/** `usual` is a car with a motor, for what doesn't come with one. */
export function withMotor(car: CarSpec, motor: Motor, usual: CarSpec): CarSpec {
  const { mass, torque_curve, power_limit, gear_ratio } = motor;
  const base = car.powertrain.type === "ev" ? car.powertrain : usual.powertrain;
  return withDrive(car, mass, {
    ...base,
    torque_curve,
    power_limit,
    gear_ratio,
  });
}
