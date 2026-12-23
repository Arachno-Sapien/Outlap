// Tests for circuits measured from real ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CarState } from "../src/car-state.ts";
import { type Circuit, Lap } from "../src/circuit.ts";
import { STEPS_PER_SECOND } from "../src/fixed-steps.ts";
import { boxOf, crossing, Run } from "../src/run.ts";
import {
  distanceTo,
  fenced,
  isInside,
  type Point,
  type Track,
} from "../src/track.ts";
import { KARI, TRACKS } from "../src/tracks.ts";
import { box, driveAlong, KARTS } from "./drive.ts";

const circuit = KARI.circuit as Circuit;
const middle = KARI.middle as Point[];
const round = [...middle, ...middle.slice(0, 40)];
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

test("following the road crosses every gate in order", () => {
  const crossed: number[] = [];
  // From just behind the line, all the way round and over it again.
  const line = [...middle.slice(-3), ...middle, ...middle.slice(0, 3)];
  for (let i = 1; i < line.length; i++) {
    KARI.gates.slice(0, -1).forEach((gate, index) => {
      if (crossing(gate, line[i - 1] as Point, line[i] as Point)) {
        crossed.push(index);
      }
    });
  }
  const gates = [...KARI.gates.keys()].slice(0, -1);
  assert.deepEqual(crossed, [...gates, 0]);
});

test("no barrier stands on the track, and there are no holes in the main two", () => {
  const barriers = KARI.barriers as Point[][];
  for (const line of barriers) {
    for (const point of line) {
      const off = KARI.lanes.reduce(
        (least, lane) =>
          Math.min(least, distanceTo(lane.line, point) - lane.halfWidth),
        Number.POSITIVE_INFINITY,
      );
      assert.ok(off > 0.9, `a barrier ${off.toFixed(2)} m from the edge`);
    }
  }
  for (const line of barriers.slice(0, 2)) {
    line.slice(1).forEach((point, i) => {
      const last = line[i] as Point;
      const gap = Math.hypot(point.x - last.x, point.y - last.y);
      assert.ok(gap < 45, `${gap.toFixed(0)} m between two posts`);
    });
  }
});

test("barriers never cut across the road", () => {
  const walls = (KARI.barriers as Point[][]).flatMap((line) =>
    line.slice(1).map((to, i) => [line[i] as Point, to] as const),
  );
  for (let i = 1; i < round.length; i++) {
    const [a, b] = [round[i - 1] as Point, round[i] as Point];
    for (const [left, right] of walls) {
      assert.equal(crossing({ left, right }, a, b), undefined);
      assert.equal(crossing({ left: right, right: left }, a, b), undefined);
    }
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
  const lap = new Lap(circuit);
  const origin = KARI.origin as Point & { heading: number };
  const [cos, sin] = [Math.cos(origin.heading), Math.sin(origin.heading)];
  const isPaved = ({ x, y }: Point) => {
    // The track is stored as seen from the start.
    const [dx, dy] = [x - origin.x, y - origin.y];
    const place = { x: dx * cos + dy * sin, y: dy * cos - dx * sin };
    return KARI.paved?.some((area) => isInside(area, place)) ?? false;
  };
  for (const [from, to, side] of circuit.kerbs) {
    for (const at of lap.steps(from + 1, to - 1, 5)) {
      const place = lap.beside(at, side, 0.5);
      assert.ok(
        isPaved(place),
        `the kerb at ${at.toFixed(0)} m on the ${side}`,
      );
    }
  }
});

test("Kari can be driven for a whole lap without leaving the road", () => {
  const run = new Run(KARI, box);
  driveAlong([...middle.slice(-4), ...round], run, 9);
  console.log(`Kari: ${run.result?.toFixed(1)} s for a lap by the middle`);
  assert.equal(run.offCourse, 0);
  // This driver is careful. Formula 4 cars take a little over a minute.
  near(run.result ?? 0, 85, 25);
});

test("both karts get round Kari without leaving the road", () => {
  for (const kart of KARTS) {
    const run = new Run(KARI, boxOf(kart));
    const line = [...middle.slice(-4), ...round];
    const slide = driveAlong(line, run, 9, kart);
    console.log(`${kart.name} at Kari: ${run.result?.toFixed(1)} s`);
    assert.equal(run.offCourse, 0, kart.name);
    assert.ok(slide < 0.3, `${kart.name}: ${slide} rad sideways`);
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
