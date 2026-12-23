// Tests for driving with thumbs on the screen.
import assert from "node:assert/strict";
import { test } from "node:test";
import { demandFromKeys } from "../src/input.ts";
import { Fingers } from "../src/touch.ts";

test("two thumbs drive and steer at once", () => {
  const held = new Set<string>();
  const fingers = new Fingers(held);
  fingers.put(1, "ArrowUp");
  fingers.put(2, "ArrowLeft");
  assert.deepEqual(demandFromKeys(held), {
    throttle: 1,
    brake: 0,
    steer: 1,
    keyboard: true,
  });
  fingers.lift(2);
  assert.deepEqual([...held], ["ArrowUp"]);
  fingers.lift(1);
  assert.equal(held.size, 0);
});

test("a thumb can slide to the next button, or wander off the edge", () => {
  const held = new Set<string>();
  const fingers = new Fingers(held);
  fingers.put(1, "ArrowUp");
  fingers.put(1, undefined);
  assert.deepEqual([...held], ["ArrowUp"], "just beside the button");
  fingers.put(1, "ArrowDown");
  assert.deepEqual([...held], ["ArrowDown"], "one thumb, one pedal");
  fingers.lift(1);
  assert.equal(held.size, 0);
  // Another finger, that isn't on any button.
  fingers.lift(7);
  assert.equal(fingers.has(7), false);
});
