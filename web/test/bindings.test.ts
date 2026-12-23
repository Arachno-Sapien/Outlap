// Tests for changing the controls.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Bindings, buttonName, isFree, keyName } from "../src/bindings.ts";

function memory(text?: string) {
  const kept = new Map(text === undefined ? [] : [["outlap.controls", text]]);
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}

test("a key does what the player says, also after a reload", () => {
  const store = memory();
  const bindings = new Bindings(store);
  assert.ok(bindings.isUsual);
  assert.equal(bindings.setKey("throttle", 0, "KeyI"), undefined);
  assert.equal(bindings.setButton("reset", 9), undefined);
  for (const now of [bindings, new Bindings(store)]) {
    assert.equal(now.actionOf("KeyI"), "throttle");
    assert.equal(now.actionOf("KeyW"), "throttle", "the other key stays");
    assert.equal(now.actionOf("ArrowUp"), undefined);
    assert.equal(now.buttonFor("reset"), 9);
    assert.ok(!now.isUsual);
  }
  bindings.reset();
  assert.ok(bindings.isUsual && new Bindings(store).isUsual);
});

test("a key or button that moves is taken from what it did before", () => {
  const bindings = new Bindings(memory());
  assert.equal(bindings.setKey("brake", 1, "KeyW"), "throttle");
  assert.deepEqual(bindings.keysFor("throttle"), ["ArrowUp", null]);
  assert.equal(bindings.actionOf("KeyW"), "brake");
  assert.equal(bindings.setKey("brake", 0, "KeyW"), undefined, "its own key");
  assert.deepEqual(bindings.keysFor("brake"), ["KeyW", null]);
  assert.equal(bindings.setButton("brake", 7), "throttle");
  assert.equal(bindings.buttonFor("throttle"), undefined);
});

test("stored nonsense leaves the usual controls", () => {
  for (const text of ["{", "7", "null", "[]", '{"keys":7,"buttons":{}}']) {
    assert.ok(new Bindings(memory(text)).isUsual, text);
  }
  // One key for two things, one that isn't free, and a button that isn't one.
  const { keys, buttons } = JSON.parse(
    (() => {
      const store = memory();
      new Bindings(store).setKey("sound", 1, "KeyP");
      return store.getItem("outlap.controls") ?? "";
    })(),
  );
  keys.brake = ["ArrowUp", "Escape"];
  buttons.reset = "3";
  const bindings = new Bindings(memory(JSON.stringify({ keys, buttons })));
  assert.equal(bindings.actionOf("ArrowUp"), "throttle");
  assert.deepEqual(bindings.keysFor("brake"), [null, null]);
  assert.equal(bindings.buttonFor("reset"), undefined);
});

test("keys and buttons have names that people know", () => {
  assert.deepEqual(
    ["ArrowUp", "KeyW", "Digit1", "ShiftLeft", "BracketLeft", null].map(
      keyName,
    ),
    ["Up", "W", "1", "Left Shift", "Bracket Left", "None"],
  );
  assert.equal(buttonName(7), "Right trigger");
  assert.equal(buttonName(40), "Button 41");
  assert.equal(buttonName(undefined), "None");
  assert.ok(isFree("Space") && !isFree("F5") && !isFree("Tab"));
});
