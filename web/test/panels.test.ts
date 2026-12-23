// Tests for where panels go and when they hide.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Layout, type PanelState, Quiet } from "../src/panels.ts";

function memory() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}
const MAP: PanelState = { shown: true, pinned: true, x: 0, y: 1 };

test("a panel stays where it was put, also after a reload", () => {
  const store = memory();
  const layout = new Layout(store);
  layout.add("map", MAP);
  assert.deepEqual(layout.get("map"), MAP);
  layout.change("map", { x: 0.4, pinned: false });
  const again = new Layout(store);
  again.add("map", MAP);
  assert.deepEqual(again.get("map"), { ...MAP, x: 0.4, pinned: false });
  again.reset();
  assert.deepEqual(again.get("map"), MAP);
});

test("a panel that nobody moved goes along with the view, and others stay", () => {
  const layout = new Layout(memory());
  layout.add("map", MAP);
  // Closing it and opening it again isn't moving it.
  layout.change("map", { shown: false });
  layout.change("map", { shown: true });
  layout.place("map", { x: 1, y: 0.4 });
  assert.deepEqual(layout.get("map"), { ...MAP, x: 1, y: 0.4 });
  layout.change("map", { x: 0.2, y: 0.3 });
  layout.place("map", MAP);
  assert.deepEqual(layout.get("map"), { ...MAP, x: 0.2, y: 0.3 });
});

test("no panel can be dragged off the screen", () => {
  const layout = new Layout(memory());
  layout.add("map", MAP);
  layout.change("map", { x: -3, y: 8 });
  assert.deepEqual([layout.get("map").x, layout.get("map").y], [0, 1]);
});

test("stored nonsense and a full store do no harm", () => {
  for (const text of ["{", "7", '{"map":{"x":5}}', '{"map":null}', "[]"]) {
    const store = memory();
    store.kept.set("outlap.panels", text);
    const layout = new Layout(store);
    layout.add("map", MAP);
    assert.deepEqual(layout.get("map"), MAP, text);
  }
  const full = new Layout({
    getItem: () => null,
    setItem: () => {
      throw new Error("full");
    },
  });
  full.add("map", MAP);
  full.change("map", { x: 0.5 });
  assert.equal(full.get("map").x, 0.5);
});

test("menus make way while driving, and come back for the mouse or a stop", () => {
  const quiet = new Quiet();
  const wait = (speed: number, seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) quiet.update(speed, 1 / 60);
  };
  wait(0, 5);
  assert.equal(quiet.isQuiet, false, "standing still");
  wait(12, 0.5);
  assert.equal(quiet.isQuiet, false, "just set off");
  wait(12, 1);
  assert.equal(quiet.isQuiet, true, "driving");
  quiet.pointerMoved();
  assert.equal(quiet.isQuiet, false, "the mouse moved");
  wait(12, 1);
  assert.equal(quiet.isQuiet, false, "still in reach");
  wait(12, 2);
  assert.equal(quiet.isQuiet, true, "left alone again");
  wait(0, 0.1);
  assert.equal(quiet.isQuiet, false, "stopped");
});
