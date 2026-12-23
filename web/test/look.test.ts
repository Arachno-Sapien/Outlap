// Tests for the photographs, and for the parts of the look that can be worked out
// without a screen.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import {
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Texture,
} from "three";
import { bendWrist, finish, wrists } from "../src/finish.ts";
import { Pace } from "../src/graphics.ts";
import { PHOTOS, simplify } from "../src/surfaces.ts";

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
});

/** A hand and an arm, named as in the game's own cars. */
function armed() {
  const model = new Group();
  const [hand, forearm] = [new Group(), new Group()];
  [hand.name, forearm.name] = ["Hand_L", "Forearm_L"];
  const from = new MeshStandardMaterial();
  from.name = "crimson";
  const glove = new Mesh(undefined, from);
  glove.name = "Hand_L_crimson";
  hand.position.set(0.1, 0.2, 0.3);
  forearm.position.set(0.18, 0.15, 0.53);
  model.add(hand.add(glove), forearm);
  return { model, hand, glove, elbow: forearm.position };
}

test("the end of a glove goes along with the arm, however the wheel is turned", () => {
  const { model, hand, glove, elbow } = armed();
  finish(model);
  const wrist = wrists.get(glove.material);
  assert.ok(wrist);
  for (const turn of [0, 0.9, -1.8]) {
    hand.rotation.z = turn;
    hand.updateMatrixWorld(true);
    bendWrist(hand, elbow);
    // The way the sleeve goes off, put back into the world.
    const way = wrist.arm
      .clone()
      .applyQuaternion(wrist.bend)
      .applyQuaternion(hand.quaternion);
    const wanted = elbow.clone().sub(hand.position).normalize();
    assert.ok(way.distanceTo(wanted) < 1e-6, `at ${turn}`);
  }
});

test("nothing that a car file says about itself is taken for the game's own notes", () => {
  const { model, hand, glove, elbow } = armed();
  const junk = { bend: "yes", arm: 7, bumps: { image: 1 }, coat: "thick" };
  // This is where a file's own notes end up.
  glove.material.userData = { ...junk };
  model.userData = { isFinished: true, ...junk };
  bendWrist(hand, elbow);
  const bumps = new Texture();
  const lacquer = new MeshPhysicalMaterial({
    clearcoat: 0.7,
    normalMap: bumps,
  });
  lacquer.userData = { ...junk };
  // Twice each way, because the second time it has notes of its own.
  for (const isPlain of [true, true, false, false, true, false]) {
    simplify(lacquer, isPlain);
    assert.equal(lacquer.clearcoat, isPlain ? 0 : 0.7);
    assert.equal(lacquer.normalMap, isPlain ? null : bumps);
  }
  finish(model);
  assert.ok(wrists.get(glove.material), "it still gets its real materials");
});

test("no name in a car file is taken for a finish that isn't there", () => {
  // These are on every object in JavaScript, whether anyone put them there or not.
  for (const name of ["toString", "valueOf", "__proto__", "constructor"]) {
    const { model } = armed();
    const from = new MeshStandardMaterial();
    from.name = name;
    const part = new Mesh(undefined, from);
    model.add(part);
    finish(model);
    assert.equal(part.material, from, name);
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
