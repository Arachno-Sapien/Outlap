// Turns a measured circuit, such as tracks/kari.json, into a track.
import {
  type Gate,
  gateAt,
  isInside,
  moveTo,
  type Point,
  type Track,
} from "./track.ts";

type Side = "left" | "right";

/** A circuit as it is stored: metres, x east and y north of its origin. */
export interface Circuit {
  name: string;
  /** Points along the middle, with the distance to each edge. */
  line: [x: number, y: number, left: number, right: number][];
  /** Metres from one point to the next. */
  spacing: number;
  /**
   * Metres from the start line back to pole, between slots on one side, in from
   * the edge to the middle of a slot, and across one.
   */
  grid: {
    first: number;
    gap: number;
    slots: number;
    out: number;
    width: number;
  };
  /** Where the pit lane starts and ends. It is always on the left. */
  pits?: [from: number, to: number];
  /** The part of the world that gets painted. */
  land: { x: number; y: number; width: number; height: number };
  /** How far from the middle of the track plants start to grow. */
  clear: number;
  paint: { kerbs: [string, string]; tyres: string[] };
  kerbs: [from: number, to: number, side: Side][];
  /** Paving beside the track, with its width where it is widest. */
  runoffs: [from: number, to: number, side: Side, width: number][];
  /** How far past the edge the barriers stand, at places round the lap. */
  barriers?: Record<Side, [at: number, out: number][]>;
  /** Or one fence round the whole place, back to where it began. */
  fence?: Point2[];
  /** Walls that stand between the track and the barriers. */
  walls: Wall[];
  /** The same, but made of old tyres. */
  tyres: Wall[];
  /** Bands painted right across the road. */
  hatches: number[];
  /** Poles with floodlights on. */
  masts: Point2[];
  trees: Point2[];
  buildings: {
    at: Point2;
    size: [length: number, width: number, height: number];
    angle: number;
    roof: string;
    wall: string;
  }[];
  bridge?: { from: Point2; to: Point2; width: number; clearance: number };
  roads: { width: number; line: Point2[] }[];
  old: Point2[][];
  fields: [grows: string, corners: Point2[]][];
}
type Point2 = [x: number, y: number];
export type Wall = [from: number, to: number, side: Side, out: number];

export const toPoint = ([x, y]: Point2): Point => ({ x, y });

/** Close enough together that a lap can't be cut short, m. */
const GATE_GAP = 20;
/** How far a kerb reaches past the edge, m. */
export const KERB = 0.95;
/** From the middle of a stack of tyres to its outside, m. */
export const TYRE = 0.3;
/** Room between a barrier and any other part of the track, m. */
const CLEARANCE = 1.5;

/** Places round the lap, by distance from the start line. */
export class Lap {
  readonly length: number;
  readonly #circuit: Circuit;

  constructor(circuit: Circuit) {
    this.#circuit = circuit;
    this.length = circuit.line.length * circuit.spacing;
  }

  /** The middle of the track, which way it goes, and how far the edges are. */
  at(distance: number) {
    const { line, spacing } = this.#circuit;
    const place =
      (((distance / spacing) % line.length) + line.length) % line.length;
    const index = Math.floor(place);
    const share = place - index;
    const point = (offset: number) =>
      line[
        (index + offset + line.length) % line.length
      ] as Circuit["line"][number];
    const [a, b, before, after] = [point(0), point(1), point(-1), point(2)];
    const mix = (k: 0 | 1 | 2 | 3) => a[k] + (b[k] - a[k]) * share;
    // Smoothly from the direction at one point to the direction at the next.
    const [ax, ay] = [b[0] - before[0], b[1] - before[1]];
    const [bx, by] = [after[0] - a[0], after[1] - a[1]];
    const heading = Math.atan2(ay + (by - ay) * share, ax + (bx - ax) * share);
    return { x: mix(0), y: mix(1), left: mix(2), right: mix(3), heading };
  }

  /** A place beside the track, `out` metres past one edge. */
  beside(distance: number, side: Side, out: number): Point {
    const { x, y, left, right, heading } = this.at(distance);
    const across = side === "left" ? left + out : -(right + out);
    return {
      x: x - Math.sin(heading) * across,
      y: y + Math.cos(heading) * across,
    };
  }

  /** Distances from one place to another, `gap` metres apart at most. */
  steps(from: number, to: number, gap: number): number[] {
    const count = Math.max(1, Math.ceil((to - from) / gap));
    return Array.from(
      { length: count + 1 },
      (_, i) => from + ((to - from) * i) / count,
    );
  }
}

/** Reads a value off a list of places, in a straight line between them. */
function between(places: [at: number, value: number][], at: number): number {
  const next = places.findIndex(([place]) => place >= at);
  const [a, b] = [places[Math.max(next - 1, 0)], places[next]];
  if (!a || !b) return places.at(-1)?.[1] ?? 0;
  return b[0] === a[0]
    ? b[1]
    : a[1] + ((b[1] - a[1]) * (at - a[0])) / (b[0] - a[0]);
}

/** One long barrier on a side, all the way round. */
function barrier(
  lap: Lap,
  side: Side,
  stands: [at: number, out: number][],
): Point[] {
  const places = lap.steps(0, lap.length, 4).slice(0, -1);
  const middle = lap
    .steps(0, lap.length, 4)
    .map((at) => ({ at, ...lap.at(at) }));
  const line: Point[] = [];
  for (const at of places) {
    const edge = lap.beside(at, side, 0);
    let out = between(stands, at);
    for (const other of middle) {
      const along = Math.abs(other.at - at);
      if (Math.min(along, lap.length - along) < 40) continue;
      // Halfway to another part of the track is the furthest it can stand.
      const gap = Math.hypot(other.x - edge.x, other.y - edge.y) - other.left;
      out = Math.min(out, gap / 2);
    }
    const place = lap.beside(at, side, out);
    // On the inside of a tight bend the line would cross over itself.
    const isClear = middle.every(
      ({ x, y, left }) =>
        Math.hypot(x - place.x, y - place.y) > left + Math.min(out, CLEARANCE),
    );
    const last = line.at(-1);
    const { heading } = lap.at(at);
    const isForward =
      !last ||
      (place.x - last.x) * Math.cos(heading) +
        (place.y - last.y) * Math.sin(heading) >
        0.5;
    if (isClear && isForward) line.push(place);
  }
  return [...line, line[0] as Point];
}

/** Where a wall beside the track goes. */
export const standing = (lap: Lap, [from, to, side, out]: Wall): Point[] =>
  lap.steps(from, to, 4).map((at) => lap.beside(at, side, out));

/** The outside of a wall of tyres, which is what a car runs into. */
function roundTyres(line: Point[]): Point[] {
  const sides = line.map((at, i) => {
    const [a, b] = [line[i - 1] ?? at, line[i + 1] ?? at];
    const reach = TYRE / Math.hypot(b.x - a.x, b.y - a.y);
    const [dx, dy] = [(b.x - a.x) * reach, (b.y - a.y) * reach];
    // The first and the last stack also reach past the ends of the line.
    const past = i === 0 ? -1 : i === line.length - 1 ? 1 : 0;
    const [x, y] = [at.x + dx * past, at.y + dy * past];
    return { left: { x: x - dy, y: y + dx }, right: { x: x + dy, y: y - dx } };
  });
  const left = sides.map(({ left }) => left);
  const right = sides.map(({ right }) => right);
  return [...left, ...right.toReversed(), left[0] as Point];
}

/** A wall round something standing at a place, turned by an angle in degrees. */
function wallRound(
  [x, y]: Point2,
  length: number,
  width: number,
  angle = 0,
): Point[] {
  const turn = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn) / 2, Math.sin(turn) / 2];
  return [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
    [1, 1],
  ].map(([a = 0, b = 0]) => ({
    x: x + a * length * cos - b * width * sin,
    y: y + a * length * sin + b * width * cos,
  }));
}

/** The area between the edge and a line `out` metres past it. */
export function strip(
  lap: Lap,
  [from, to, side]: [number, number, Side, ...unknown[]],
  out: (share: number) => number,
): { inner: Point[]; outer: Point[] } {
  const places = lap.steps(from, to, 3);
  const share = (at: number) => (at - from) / (to - from);
  return {
    inner: places.map((at) => lap.beside(at, side, 0)),
    outer: places.map((at) => lap.beside(at, side, out(share(at)))),
  };
}

/** Widest in the middle, and nothing at the ends. */
export const bulge = (width: number) => (share: number) =>
  width * Math.min(1, 2.2 * Math.sin(Math.PI * share));

export function trackFromCircuit(id: string, circuit: Circuit): Track {
  const lap = new Lap(circuit);
  const points = circuit.line.map(([x, y]) => ({ x, y }));
  const lanes = circuit.line.map(([x, y, left, right], index) => {
    const [nx, ny] = circuit.line[(index + 1) % circuit.line.length] ?? [x, y];
    return {
      line: [
        { x, y },
        { x: nx, y: ny },
      ],
      halfWidth: Math.max(left, right),
    };
  });
  const gates: Gate[] = lap.steps(0, lap.length, GATE_GAP).map((at) => {
    const place = lap.at(at);
    return gateAt(place, place.heading, Math.max(place.left, place.right));
  });
  const round = lap.steps(0, lap.length, circuit.spacing);
  const closed = (side: Side) => round.map((at) => lap.beside(at, side, 0));

  const fence = circuit.fence?.map(toPoint);
  const barriers = [
    ...(circuit.barriers
      ? [
          barrier(lap, "left", circuit.barriers.left),
          barrier(lap, "right", circuit.barriers.right),
        ]
      : []),
    ...(fence ? [fence] : []),
    ...circuit.walls.map((wall) => standing(lap, wall)),
    ...circuit.masts.map((at) => wallRound(at, 1, 1)),
    ...circuit.buildings
      .filter(({ at }) => fence && isInside(fence, toPoint(at)))
      .map(({ at, size: [length, width], angle }) =>
        wallRound(at, length + 1, width + 1, angle),
      ),
  ];
  const area = ({ inner, outer }: ReturnType<typeof strip>) => [
    ...inner,
    ...outer.toReversed(),
  ];
  const paved = [
    ...circuit.old.map((corners) => corners.map(toPoint)),
    ...circuit.runoffs.map((runoff) =>
      area(strip(lap, runoff, bulge(runoff[3]))),
    ),
    ...circuit.kerbs.map((kerb) => area(strip(lap, kerb, () => KERB))),
    pitLane(circuit, lap),
  ].filter((area) => area.length > 0);

  // Pole is on the right, just behind the line.
  // The car faces down the straight, even where a bend ends at the line.
  const [line, ahead] = [lap.at(0), lap.at(50)];
  const heading = Math.atan2(ahead.y - line.y, ahead.x - line.x);
  const slot = lap.beside(-circuit.grid.first, "right", -circuit.grid.out);
  const start = { ...slot, heading };
  return moveTo(start, {
    id,
    name: circuit.name,
    cones: [],
    markings: [closed("left"), closed("right")],
    lanes,
    gates,
    timed: [[0, gates.length - 1]],
    maySkip: 2,
    conePenalty: 0,
    offCoursePenalty: null,
    hints: ["Cross the line to start your lap.", "Lap under way."],
    barriers,
    tyres: circuit.tyres.map((wall) => roundTyres(standing(lap, wall))),
    paved,
    middle: points,
    circuit,
    origin: start,
  });
}

/** Everything between the track and the barrier along the pits, if any. */
export function pitLane({ pits, barriers }: Circuit, lap: Lap): Point[] {
  if (!pits || !barriers) return [];
  // It starts before the line and ends after it.
  const places = lap.steps(pits[0] - lap.length, pits[1], 4);
  const out = (at: number) =>
    between(barriers.left, at < 0 ? at + lap.length : at);
  return [
    ...places.map((at) => lap.beside(at, "left", 0)),
    ...places.toReversed().map((at) => lap.beside(at, "left", out(at))),
  ];
}
