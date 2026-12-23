// Tests for the photographs, and for the parts of the look that can be worked out
// without a screen.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { bendWrist } from "../src/finish.ts";
import { Pace } from "../src/graphics.ts";
import { SUN } from "../src/sky.ts";
import { PHOTOS } from "../src/surfaces.ts";

const LOOK = new URL("../../assets/look/", import.meta.url);
const textOf = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

test("every photograph that the game asks for is there", () => {
  for (const name of Object.keys(PHOTOS)) {
    assert.ok(
      existsSync(new URL(`${name}-bumps.webp`, LOOK)) || name === "grass",
    );
    // Only the bumps of the metal sheet are used.
    assert.ok(existsSync(new URL(`${name}.webp`, LOOK)) || name === "sheet");
  }
  for (const name of ["sky.webp", "light.hdr"]) {
    assert.ok(existsSync(new URL(name, LOOK)), name);
  }
});

test("the photographs stay small enough for a phone", () => {
  const total = readdirSync(LOOK).reduce(
    (sum, name) => sum + statSync(new URL(name, LOOK)).size,
    0,
  );
  assert.ok(total < 3e6, `${total} bytes`);
});

test("the sky is as bright in the game as in its photograph", () => {
  const range = (text: string) => Number(/RANGE = ([\d.]+)/.exec(text)?.[1]);
  const inGame = range(textOf("../src/sky.ts"));
  assert.ok(inGame > 0);
  assert.equal(inGame, range(textOf("../tools/shrink-materials.py")));
  assert.ok(Math.abs(SUN.length() - 1) < 1e-9);
});

test("the end of a glove goes along with the arm, however the wheel is turned", () => {
  const [bend, arm] = [
    new Quaternion(),
    new Vector3(0.3, -0.2, 0.9).normalize(),
  ];
  const material = new MeshStandardMaterial();
  material.userData = { bend, arm };
  const hand = new Group().add(new Mesh(undefined, material));
  hand.position.set(0.1, 0.2, 0.3);
  const elbow = hand.localToWorld(arm.clone().multiplyScalar(0.25));
  for (const turn of [0, 0.9, -1.8]) {
    hand.rotation.z = turn;
    hand.updateMatrixWorld(true);
    bendWrist(hand, elbow);
    // The way the sleeve goes off, put back into the world.
    const way = arm
      .clone()
      .applyQuaternion(bend)
      .applyQuaternion(hand.quaternion);
    const wanted = elbow.clone().sub(hand.position).normalize();
    assert.ok(way.distanceTo(wanted) < 1e-6, `at ${turn}`);
  }
});

test("the graphics step down on a slow computer, and not for a hidden tab", () => {
  const stepsAt = (frames: number[]) => {
    let steps = 0;
    const pace = new Pace(() => steps++);
    for (const seconds of frames) pace.see(seconds);
    return steps;
  };
  const many = (count: number, seconds: number) =>
    Array.from({ length: count }, () => seconds);
  assert.equal(stepsAt(many(600, 1 / 60)), 0);
  assert.equal(stepsAt(many(150, 1 / 25)), 1);
  // So slow that every picture looks like a pause.
  assert.equal(stepsAt(many(5, 0.4)), 1);
  // One long wait, in a game that is quick before and after it.
  assert.equal(stepsAt([...many(200, 1 / 60), 90, ...many(200, 1 / 60)]), 0);
});
