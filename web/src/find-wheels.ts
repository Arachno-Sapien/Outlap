// Finds the wheels of a car by their shape alone.
//
// Nothing in a CAD file says what is a wheel, which way is up or what the units
// are. But a tyre is round and stands on the ground. So each point on a tread,
// with the way it faces, fits one wheel only: if the wheel's centre is R above
// the ground and the point is R from the centre, then R = height / (1 + nz),
// where nz is how much the tread faces up there. Every point votes for its
// wheel, and the real ones get far more votes than anything else.
import { Matrix4 } from "three";
import type { Dots } from "./shapes.ts";

/** Two wheels on one axle, in the units of the model. */
export interface Axle {
  /** Middle of the wheels: along the car, and above 0. */
  x: number;
  z: number;
  radius: number;
  /** Middle of the left and the right wheel. */
  left: number;
  right: number;
  /** Width of a tyre. */
  width: number;
}
export interface Wheels {
  front: Axle;
  rear: Axle;
}

/** A tyre's radius as a share of the car's length: a dragster to a go-kart. */
const SMALLEST = 0.035;
const LARGEST = 0.16;
/** How finely votes are counted, as a share of the car's length. */
const CELL = { x: 0.008, radius: 0.004 };
/** The rim of a wheel is looked at in this many pieces. */
const PIECES = 24;

/** Numbers kept for each dot: x, y, z, then the way it faces. */
const FIELDS = 6;

interface Extent {
  low: [number, number, number];
  high: [number, number, number];
}

export function extentOf(dots: Dots): Extent {
  const low: Extent["low"] = [Infinity, Infinity, Infinity];
  const high: Extent["high"] = [-Infinity, -Infinity, -Infinity];
  const { values, count } = dots;
  for (let i = 0; i < count; i++) {
    for (const k of [0, 1, 2] as const) {
      const value = values[FIELDS * i + k] as number;
      if (value < low[k]) low[k] = value;
      if (value > high[k]) high[k] = value;
    }
  }
  return { low, high };
}

/** How much of a circle seen from the side has tread on it, 0 to 1. */
class Rim {
  readonly #pieces = new Uint8Array(PIECES);
  add(x: number, z: number) {
    const turn = Math.atan2(z, x) / (2 * Math.PI) + 0.5;
    this.#pieces[Math.min(Math.floor(turn * PIECES), PIECES - 1)] = 1;
  }
  get share(): number {
    return this.#pieces.reduce((sum, piece) => sum + piece, 0) / PIECES;
  }
}

interface Circle {
  x: number;
  z: number;
  radius: number;
}

/** Calls back for each dot on a tread of this size, facing out from its middle. */
function eachOnTread(
  { values, count }: Dots,
  { x, z, radius }: Circle,
  within: number,
  seen: (dx: number, dz: number, dot: number) => void,
) {
  for (let dot = 0; dot < count * FIELDS; dot += FIELDS) {
    const dx = (values[dot] as number) - x;
    if (Math.abs(dx) > radius + within) continue;
    const dz = (values[dot + 2] as number) - z;
    const distance = Math.hypot(dx, dz);
    if (Math.abs(distance - radius) > within) continue;
    // Either way round, because CAD files are often inside out.
    const facing =
      (values[dot + 3] as number) * dx + (values[dot + 5] as number) * dz;
    if (Math.abs(facing) > 0.85 * distance) seen(dx, dz, dot);
  }
}

/** Where the tread is across the car, with a tyre on each side of the middle. */
function acrossOf(
  dots: Dots,
  circle: Circle,
  { low, high }: Extent,
): Pick<Axle, "left" | "right" | "width"> | undefined {
  const width = high[1] - low[1];
  const slices = 80;
  const rims = Array.from({ length: slices }, () => new Rim());
  eachOnTread(dots, circle, 0.06 * circle.radius, (dx, dz, dot) => {
    const y = dots.values[dot + 1] as number;
    const slice = Math.floor(((y - low[1]) / width) * slices);
    rims[Math.min(slice, slices - 1)]?.add(dx, dz);
  });
  const round = rims.map((rim) => rim.share >= 0.4);
  const placeOf = (slice: number) => low[1] + (slice / slices) * width;
  // The widest unbroken run of round slices on each side.
  const runs: [from: number, to: number][] = [];
  round.forEach((isRound, slice) => {
    if (!isRound) return;
    const last = runs.at(-1);
    // A groove in the tread is not the end of the tyre.
    if (last && slice - last[1] <= 2) last[1] = slice + 1;
    else runs.push([slice, slice + 1]);
  });
  const widest = (side: [number, number][]) =>
    side.toSorted((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
  const middle = slices / 2;
  const right = widest(runs.filter(([from, to]) => (from + to) / 2 < middle));
  const left = widest(runs.filter(([from, to]) => (from + to) / 2 >= middle));
  if (!left || !right) return undefined;
  const wide = Math.max(left[1] - left[0], right[1] - right[0]);
  if (wide < 2) return undefined;
  return {
    left: placeOf((left[0] + left[1]) / 2),
    right: placeOf((right[0] + right[1]) / 2),
    width: (wide / slices) * width,
  };
}

/** The wheels of a car that points along x and stands on its wheels. */
function vote(dots: Dots): { wheels: Wheels; score: number } | undefined {
  const extent = extentOf(dots);
  const { low, high } = extent;
  const length = high[0] - low[0];
  if (length <= 0) return undefined;
  const cellX = CELL.x * length;
  const cellR = CELL.radius * length;
  const across = Math.ceil(1 / CELL.x) + 1;
  const sizes = Math.ceil(LARGEST / CELL.radius) + 1;

  const found: (Circle & { share: number })[] = [];
  // Something can hang a little lower than the tyres, like a skirt.
  for (const lift of [0, 0.004, 0.008, 0.014, 0.022]) {
    const ground = low[2] + lift * length;
    const votes = new Uint32Array(across * sizes);
    /** Where each dot puts the middle of its wheel, and how big it makes it. */
    const cast: number[] = [];
    const { values } = dots;
    for (let dot = 0; dot < dots.count * FIELDS; dot += FIELDS) {
      const [nx, ny, nz] = [3, 4, 5].map((k) => values[dot + k] as number) as [
        number,
        number,
        number,
      ];
      if (Math.abs(ny) > 0.35) continue;
      const flat = Math.hypot(nx, nz);
      for (let side = -1; side <= 1; side += 2) {
        const rise = 1 + (side * nz) / flat;
        // Straight down, every size of wheel fits.
        if (rise < 0.2) continue;
        const radius = ((values[dot + 2] as number) - ground) / rise;
        if (radius < SMALLEST * length || radius > LARGEST * length) continue;
        const x = (values[dot] as number) - (side * nx * radius) / flat;
        cast.push(x, radius);
        const cell =
          Math.round((x - low[0]) / cellX) * sizes + Math.round(radius / cellR);
        if (cell >= 0 && cell < votes.length)
          votes[cell] = (votes[cell] ?? 0) + 1;
      }
    }
    const best = [...votes.keys()]
      .filter((cell) => (votes[cell] ?? 0) > dots.count / 2000)
      .sort((a, b) => (votes[b] ?? 0) - (votes[a] ?? 0))
      .slice(0, 12);
    for (const cell of best) {
      const near = {
        x: low[0] + Math.floor(cell / sizes) * cellX,
        radius: (cell % sizes) * cellR,
      };
      let [sumX, sumR, count] = [0, 0, 0];
      for (let i = 0; i < cast.length; i += 2) {
        const [x, radius] = [cast[i] as number, cast[i + 1] as number];
        if (Math.abs(x - near.x) > 1.5 * cellX) continue;
        if (Math.abs(radius - near.radius) > 1.5 * cellR) continue;
        sumX += x;
        sumR += radius;
        count += 1;
      }
      const radius = sumR / count;
      const circle = { x: sumX / count, z: ground + radius, radius };
      const rim = new Rim();
      eachOnTread(dots, circle, 0.03 * radius, (dx, dz) => rim.add(dx, dz));
      if (rim.share >= 0.6) found.push({ ...circle, share: rim.share });
    }
  }

  let best: { wheels: Wheels; score: number } | undefined;
  const axles = found.flatMap((circle) => {
    const sides = acrossOf(dots, circle, extent);
    return sides ? [{ ...circle, ...sides }] : [];
  });
  for (const front of axles) {
    for (const rear of axles) {
      const apart = (front.x - rear.x) / length;
      const alike = front.radius / rear.radius;
      if (apart < 0.35 || apart > 0.9 || alike < 0.65 || alike > 1.5) continue;
      // A tyre is bigger than its rim, and both are round.
      const size = (front.radius + rear.radius) / length;
      const score = front.share + rear.share + 4 * size;
      if (score > (best?.score ?? 0)) best = { wheels: { front, rear }, score };
    }
  }
  return best;
}

/** The wheels of a model that is already the right way round. */
export const wheelsIn = (dots: Dots): Wheels | undefined => vote(dots)?.wheels;

/** Turns that put each side of the model at the bottom, facing along x or y. */
const TURNS = [
  [0, 0],
  [Math.PI / 2, 0],
  [-Math.PI / 2, 0],
  [Math.PI, 0],
  [0, Math.PI / 2],
  [0, -Math.PI / 2],
].flatMap(([x = 0, y = 0]) =>
  [0, Math.PI / 2].map((z) =>
    new Matrix4()
      .makeRotationZ(z)
      .multiply(new Matrix4().makeRotationX(x))
      .multiply(new Matrix4().makeRotationY(y)),
  ),
);

function turnDots(dots: Dots, matrix: Matrix4): Dots {
  const e = matrix.elements;
  const values = new Float32Array(dots.values.length);
  for (let i = 0; i < values.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      values[i + k] =
        (e[k] as number) * (dots.values[i] as number) +
        (e[4 + k] as number) * (dots.values[i + 1] as number) +
        (e[8 + k] as number) * (dots.values[i + 2] as number);
    }
  }
  return { values, count: dots.count };
}

/**
 * Works out which way round a model is and where its wheels are. Turn the model
 * by `turn` first. Undefined if nothing in it looks like four wheels.
 */
export function findWheels(
  dots: Dots,
): { turn: Matrix4; wheels: Wheels } | undefined {
  let best: { turn: Matrix4; wheels: Wheels; score: number } | undefined;
  for (const turn of TURNS) {
    const turned = turnDots(dots, turn);
    const { low, high } = extentOf(turned);
    // A car is longer than it is wide.
    if (high[0] - low[0] < high[1] - low[1]) continue;
    const found = vote(turned);
    if (!found || found.score <= (best?.score ?? 0)) continue;
    best = { turn, ...found };
    if (!isBackwards(turned)) continue;
    // Half a turn, which moves the front to the back and the left to the right.
    const { front, rear } = found.wheels;
    const around = ({ left, right, x, ...axle }: Axle) => ({
      ...axle,
      x: -x,
      left: -right,
      right: -left,
    });
    best.turn = new Matrix4().makeRotationZ(Math.PI).multiply(turn);
    best.wheels = { front: around(rear), rear: around(front) };
  }
  return best && { turn: best.turn, wheels: best.wheels };
}

/** A racing car is low at the nose, with the roll hoop and wing at the back. */
function isBackwards(dots: Dots): boolean {
  const { low, high } = extentOf(dots);
  const third = (high[0] - low[0]) / 3;
  let [front, back] = [-Infinity, -Infinity];
  for (let i = 0; i < dots.count * FIELDS; i += FIELDS) {
    const [x, z] = [dots.values[i] as number, dots.values[i + 2] as number];
    if (x > high[0] - third) front = Math.max(front, z);
    if (x < low[0] + third) back = Math.max(back, z);
  }
  return front > back;
}

/**
 * The wheel the player clicked on, and its twin on the other side. The biggest
 * round thing that the click is inside of wins. Undefined if there is none.
 */
export function wheelsAt(
  dots: Dots,
  click: { x: number; z: number },
): Axle | undefined {
  const extent = extentOf(dots);
  const length = extent.high[0] - extent.low[0];
  for (let size = LARGEST * 1.2; size >= SMALLEST * 0.8; size -= CELL.radius) {
    const circle = middleNear(dots, click, size * length);
    if (!circle) continue;
    const away = Math.hypot(circle.x - click.x, circle.z - click.z);
    if (away > circle.radius) continue;
    const rim = new Rim();
    eachOnTread(dots, circle, 0.03 * circle.radius, (dx, dz) =>
      rim.add(dx, dz),
    );
    if (rim.share < 0.6) continue;
    const sides = acrossOf(dots, circle, extent);
    if (sides) return { ...circle, ...sides };
  }
  return undefined;
}

/** Where most treads of this size near a place have their middle. */
function middleNear(
  { values, count }: Dots,
  { x, z }: { x: number; z: number },
  radius: number,
): Circle | undefined {
  // Cells of a tenth of a wheel, over the wheels that the place can be part of.
  const across = 21;
  const cell = (2 * radius) / (across - 1);
  const votes = new Uint32Array(across * across);
  const cast: number[] = [];
  for (let dot = 0; dot < count * FIELDS; dot += FIELDS) {
    const [dx, dz] = [
      (values[dot] as number) - x,
      (values[dot + 2] as number) - z,
    ];
    if (Math.abs(dx) > 2 * radius || Math.abs(dz) > 2 * radius) continue;
    const [nx, nz] = [values[dot + 3] as number, values[dot + 5] as number];
    const flat = Math.hypot(nx, nz);
    if (flat < 0.94) continue;
    for (let side = -1; side <= 1; side += 2) {
      const [mx, mz] = [
        dx - (side * nx * radius) / flat,
        dz - (side * nz * radius) / flat,
      ];
      const [i, j] = [
        Math.round((mx + radius) / cell),
        Math.round((mz + radius) / cell),
      ];
      if (i < 0 || j < 0 || i >= across || j >= across) continue;
      votes[i * across + j] = (votes[i * across + j] as number) + 1;
      cast.push(mx, mz);
    }
  }
  const best = votes.indexOf(Math.max(...votes));
  const [bestX, bestZ] = [
    Math.floor(best / across) * cell - radius,
    (best % across) * cell - radius,
  ];
  let [sumX, sumZ, near] = [0, 0, 0];
  for (let i = 0; i < cast.length; i += 2) {
    const [mx, mz] = [cast[i] as number, cast[i + 1] as number];
    if (Math.hypot(mx - bestX, mz - bestZ) > cell) continue;
    [sumX, sumZ, near] = [sumX + mx, sumZ + mz, near + 1];
  }
  return near > 0
    ? { x: x + sumX / near, z: z + sumZ / near, radius }
    : undefined;
}
