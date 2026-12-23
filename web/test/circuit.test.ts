// Tests for circuits measured from real ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CarState } from "../src/car-state.ts";
import { type Circuit, Lap, standing, TYRE, toPoint } from "../src/circuit.ts";
import { STEPS_PER_SECOND } from "../src/fixed-steps.ts";
import { boxOf, crossing, Run } from "../src/run.ts";
import {
  distanceTo,
  fenced,
  isInside,
  type Point,
  type Track,
} from "../src/track.ts";
import { ARUANI, KARI, MECO, TRACKS } from "../src/tracks.ts";
import { box, Drive, driveAlong, KARTS, spec } from "./drive.ts";

const CIRCUITS = [KARI, MECO, ARUANI];
const circuit = KARI.circuit as Circuit;
const middle = KARI.middle as Point[];
/** Once round by the middle, and a little further. */
const roundOf = ({ middle = [] }: Track) => [...middle, ...middle.slice(0, 40)];
const round = roundOf(KARI);
const near = (actual: number, wanted: number, within: number) =>
  assert.ok(Math.abs(actual - wanted) <= within, `${actual}, not ${wanted}`);

test("Kari is as long as the FIA says, and goes round once clockwise", () => {
  // The FIA's list of licensed circuits gives 2.2 km.
  near(new Lap(circuit).length, 2200, 50);
  let turned = 0;
  middle.forEach((b, i) => {
    const a = middle.at(i - 1) as Point;
    const c = middle[(i + 1) % middle.length] as Point;
    const turn =
      Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    turned += Math.atan2(Math.sin(turn), Math.cos(turn));
  });
  near(turned, -2 * Math.PI, 0.01);
});

test("Kari is about 12.5 m wide, and never narrower than cars need", () => {
  const widths = circuit.line.map(([, , left, right]) => left + right);
  near(widths.toSorted((a, b) => a - b)[widths.length >> 1] ?? 0, 12.6, 0.3);
  assert.ok(Math.min(...widths) > 11.5 && Math.max(...widths) < 18);
});

test("the first corners come where the reports of the rebuild put them", () => {
  // A left and then a right, after what is left of the 700 m straight.
  const lap = new Lap(circuit);
  const turn = (from: number, to: number) => {
    const change = lap.at(to).heading - lap.at(from).heading;
    return Math.atan2(Math.sin(change), Math.cos(change));
  };
  assert.ok(Math.abs(turn(0, 290)) < 0.15, "straight to begin with");
  assert.ok(turn(295, 335) > 0.8, "then left");
  assert.ok(turn(335, 375) < -0.8, "then right");
});

test("the car starts on pole, 2 m behind the line and on the right", () => {
  const [line] = KARI.gates;
  assert.ok(line);
  near((line.left.x + line.right.x) / 2, 2, 0.6);
  near((line.left.y + line.right.y) / 2, 3.2, 0.6);
  assert.ok(line.left.y > line.right.y);
});

for (const track of CIRCUITS) {
  const { name, gates, lanes, middle = [] } = track;
  const walls = [...(track.barriers ?? []), ...(track.tyres ?? [])];

  test(`${name}: following the road crosses every gate in order`, () => {
    const crossed: number[] = [];
    // From just behind the line, all the way round and over it again.
    const line = [...middle.slice(-3), ...middle, ...middle.slice(0, 3)];
    for (let i = 1; i < line.length; i++) {
      gates.slice(0, -1).forEach((gate, index) => {
        if (crossing(gate, line[i - 1] as Point, line[i] as Point)) {
          crossed.push(index);
        }
      });
    }
    assert.deepEqual(crossed, [...[...gates.keys()].slice(0, -1), 0]);
  });

  test(`${name}: no barrier stands on the track or cuts across it`, () => {
    for (const point of walls.flat()) {
      const off = lanes.reduce(
        (least, lane) =>
          Math.min(least, distanceTo(lane.line, point) - lane.halfWidth),
        Number.POSITIVE_INFINITY,
      );
      assert.ok(
        off > 0.9,
        `a barrier ${off.toFixed(2)} m from the edge at ${point.x.toFixed()}, ${point.y.toFixed()}`,
      );
    }
    const round = roundOf(track);
    const pieces = walls.flatMap((line) =>
      line.slice(1).map((to, i) => [line[i] as Point, to] as const),
    );
    for (let i = 1; i < round.length; i++) {
      const [a, b] = [round[i - 1] as Point, round[i] as Point];
      for (const [left, right] of pieces) {
        assert.equal(crossing({ left, right }, a, b), undefined);
        assert.equal(crossing({ left: right, right: left }, a, b), undefined);
      }
    }
  });
}

test("there are no holes in the two barriers round Kari", () => {
  for (const line of (KARI.barriers as Point[][]).slice(0, 2)) {
    line.slice(1).forEach((point, i) => {
      const last = line[i] as Point;
      const gap = Math.hypot(point.x - last.x, point.y - last.y);
      assert.ok(gap < 45, `${gap.toFixed(0)} m between two posts`);
    });
  }
});

test("the kart tracks are inside a fence that goes all the way round", () => {
  for (const { name, barriers = [], middle = [] } of [MECO, ARUANI]) {
    const [fence = []] = barriers;
    assert.deepEqual(fence.at(-1), fence[0], name);
    for (const place of middle) assert.ok(isInside(fence, place), name);
  }
});

test("nothing inside the fence only looks solid, or only looks like road", () => {
  for (const { name, circuit } of [MECO, ARUANI]) {
    const fence = circuit?.fence?.map(toPoint) ?? [];
    // Trees are only drawn, so a car would go straight through one.
    for (const tree of circuit?.trees.map(toPoint) ?? []) {
      assert.ok(!isInside(fence, tree), `${name}: a tree at ${tree.x}`);
    }
    // Roads are only painted on the land, and drive like the grass beside them.
    for (const { width, line } of circuit?.roads ?? []) {
      line.slice(1).forEach((to, i) => {
        const [a, b] = [toPoint(line[i] ?? to), toPoint(to)];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        for (let along = 0; along <= length; along += 1) {
          for (const out of [-width / 2, 0, width / 2]) {
            const place = {
              x: a.x + ((b.x - a.x) * along - (b.y - a.y) * out) / length,
              y: a.y + ((b.y - a.y) * along + (b.x - a.x) * out) / length,
            };
            assert.ok(!isInside(fence, place), `${name}: road at ${place.x}`);
          }
        }
      });
    }
  }
});

test("a wall of tyres is as thick as it looks, all the way to its ends", () => {
  for (const { circuit, tyres = [], origin } of [MECO, ARUANI]) {
    assert.ok(circuit && origin);
    const lap = new Lap(circuit);
    assert.equal(tyres.length, circuit.tyres.length);
    circuit.tyres.forEach((wall, i) => {
      // Back in the circuit's own axes, where the stacks are drawn.
      const [cos, sin] = [Math.cos(origin.heading), Math.sin(origin.heading)];
      const outside = (tyres[i] ?? []).map(({ x, y }) => ({
        x: origin.x + x * cos - y * sin,
        y: origin.y + x * sin + y * cos,
      }));
      for (const stack of standing(lap, wall)) {
        assert.ok(isInside(outside, stack));
        near(distanceTo(outside, stack), TYRE, 0.05);
      }
    });
  }
});

/** Slides a car along a line at one speed, lap after lap. */
function follow(line: Point[], speed: number) {
  let run = new Run(KARI, box);
  const laps: Run[] = [];
  let last: CarState | undefined;
  let left = 0;
  for (let i = 1; i < line.length; i++) {
    const [from, to] = [line[i - 1] as Point, line[i] as Point];
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const length = Math.hypot(dx, dy);
    for (; left < length; left += speed / STEPS_PER_SECOND) {
      const now = {
        x: from.x + (dx * left) / length,
        y: from.y + (dy * left) / length,
        heading: Math.atan2(dy, dx),
      } as CarState;
      if (last) run.step(last, now);
      last = now;
      if (!run.isLapOver) continue;
      laps.push(run);
      run = run.nextLap();
    }
    left -= length;
  }
  return { laps, run };
}

test("laps follow on from each other without losing any time", () => {
  const line = [
    ...middle.slice(-5),
    ...middle,
    ...middle,
    ...middle.slice(0, 20),
  ];
  const { laps, run } = follow(line, 20);
  assert.equal(laps.length, 2);
  for (const lap of laps)
    near(lap.result ?? 0, new Lap(circuit).length / 20, 0.3);
  assert.ok(run.clock > 0.5 && run.clock < 3, `${run.clock} s into the third`);
});

test("cutting a corner spoils that lap but not the next", () => {
  // Straight across the infield from one part of the lap to another.
  const cut = [
    ...middle.slice(-5),
    ...middle.slice(0, 700),
    ...middle.slice(900),
  ];
  const { laps } = follow([...cut, ...middle, ...middle.slice(0, 9)], 20);
  assert.equal(laps.length, 2);
  assert.equal(laps[0]?.result, undefined);
  near(laps[1]?.result ?? 0, new Lap(circuit).length / 20, 0.3);
});

test("grass is only where there is no road, runoff or pit lane", () => {
  const lap = new Lap(circuit);
  const on = (at: number, side: "left" | "right", out: number) => {
    const { x, y } = lap.beside(at, side, out);
    const { heading } = lap.at(at);
    // Back into the track's own axes, as the car would report it.
    const start = KARI.origin as Point & { heading: number };
    const [sin, cos] = [Math.sin(start.heading), Math.cos(start.heading)];
    const [dx, dy] = [x - start.x, y - start.y];
    const car = {
      x: dx * cos + dy * sin,
      y: dy * cos - dx * sin,
      heading: heading - start.heading,
    } as CarState;
    const run = new Run(KARI, box);
    run.step(car, car);
    return run.wheelsOnGrass;
  };
  assert.equal(on(1000, "left", -6), 0, "on the back straight");
  assert.equal(on(1000, "left", 5), 4, "beside it");
  assert.equal(on(100, "left", 6), 0, "in the pit lane");
  assert.equal(on(1555, "left", 5), 0, "on the runoff at the far end");
});

test("kerbs grip like the road, not like the grass behind them", () => {
  for (const { name, circuit, origin, paved } of CIRCUITS) {
    assert.ok(circuit && origin);
    const lap = new Lap(circuit);
    const [cos, sin] = [Math.cos(origin.heading), Math.sin(origin.heading)];
    const isPaved = ({ x, y }: Point) => {
      // The track is stored as seen from the start.
      const [dx, dy] = [x - origin.x, y - origin.y];
      const place = { x: dx * cos + dy * sin, y: dy * cos - dx * sin };
      return paved?.some((area) => isInside(area, place)) ?? false;
    };
    for (const [from, to, side] of circuit.kerbs) {
      for (const at of lap.steps(from + 1, to - 1, 5)) {
        assert.ok(
          isPaved(lap.beside(at, side, 0.5)),
          `${name}: the kerb at ${at.toFixed(0)} m on the ${side}`,
        );
      }
    }
  }
});

/** How far each bend of more than 30 degrees turns, in order. Left is positive. */
function bends({ circuit }: Track): number[] {
  const lap = new Lap(circuit as Circuit);
  const found: number[] = [];
  let turned = 0;
  const places = lap.steps(0, lap.length, 2);
  places.slice(1).forEach((at, i) => {
    const change = lap.at(at).heading - lap.at(places[i] as number).heading;
    const bend = Math.atan2(Math.sin(change), Math.cos(change));
    // Anything wider than a 60 m radius is a straight, and ends the bend.
    const isBend = Math.abs(bend) > 2 / 60;
    if (turned !== 0 && (!isBend || bend * turned < 0)) {
      found.push((turned * 180) / Math.PI);
      turned = 0;
    }
    if (isBend) turned += bend;
  });
  // The last one can go on right up to the line.
  found.push((turned * 180) / Math.PI);
  return found.filter((turn) => Math.abs(turn) > 30);
}
const sides = (turns: number[]) =>
  turns.map((turn) => (turn > 0 ? "L" : "R")).join("");

test("Meco Kartopia has the corners its record holder describes", () => {
  // redbull.com, May 2020: "Turn 6 is a blind left. Turn 7 is a right", and so
  // on, with hairpins at 2, 4, 5, 9 and 10 and a hard right to end the lap.
  const turns = bends(MECO);
  assert.equal(sides(turns), "RRLLRLRRRLLR");
  const isHairpin = (turn: number) => Math.abs(turn) > 150;
  assert.deepEqual(
    turns.flatMap((turn, i) => (isHairpin(turn) ? [i + 1] : [])),
    [2, 4, 5, 9, 10],
  );
  // The circuit gives 1.2 km, along a line nobody has published.
  near(new Lap(MECO.circuit as Circuit).length, 1200, 60);
});

test("Aruani Grid has the corners and the width on its own map", () => {
  // Its map numbers 14 corners, 5 to the right and 9 to the left, and says 9 m.
  const all = sides(bends(ARUANI));
  assert.equal(all, "LLRRLLLRRLLLRL");
  const circuit = ARUANI.circuit as Circuit;
  const widths = circuit.line.map(([, , left, right]) => left + right);
  near(widths.reduce((sum, width) => sum + width) / widths.length, 9, 0.2);
  // It also says 1 km, but that is further than the middle of the road goes.
  near(new Lap(circuit).length, 896, 10);
});

test("Kari can be driven for a whole lap without leaving the road", () => {
  const run = new Run(KARI, box);
  driveAlong([...middle.slice(-4), ...round], run, 9);
  console.log(`Kari: ${run.result?.toFixed(1)} s for a lap by the middle`);
  assert.equal(run.offCourse, 0);
  // This driver is careful. Formula 4 cars take a little over a minute.
  near(run.result ?? 0, 85, 25);
});

test("the car starts facing down the straight", () => {
  for (const track of CIRCUITS) {
    for (const car of [spec, ...KARTS]) {
      const drive = new Drive(car);
      const run = new Run(track, boxOf(car));
      // Nobody touches the steering.
      while (drive.state.x < 60) {
        const before = drive.state;
        drive.step({ throttle: 1 });
        run.step(before, drive.state);
        assert.equal(run.wheelsOnGrass, 0, `${car.name} at ${track.name}`);
      }
    }
  }
});

test("both karts get round every circuit without leaving the road", () => {
  for (const track of CIRCUITS) {
    for (const kart of KARTS) {
      const run = new Run(track, boxOf(kart));
      const line = [...(track.middle ?? []).slice(-4), ...roundOf(track)];
      const slide = driveAlong(line, run, 9, kart);
      const what = `${kart.name} at ${track.name}`;
      console.log(`${what}: ${run.result?.toFixed(1)} s`);
      assert.equal(run.offCourse, 0, what);
      assert.ok(slide < 0.3, `${what}: ${slide} rad sideways`);
    }
  }
});

test("every other track gets a fence that leaves the lanes clear", () => {
  for (const track of TRACKS.filter(({ circuit }) => !circuit)) {
    const { barriers } = fenced(track) as Track & { barriers: Point[][] };
    const [fence] = barriers;
    assert.ok(fence);
    for (const { line, halfWidth } of track.lanes) {
      for (const point of line) {
        assert.ok(distanceTo(fence, point) > halfWidth + 5);
      }
    }
  }
});
