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

/** What an older version stored, before there was a gearbox or nitro. */
function olderThanNitro(change: (bindings: Bindings) => void) {
  const store = memory();
  const bindings = new Bindings(store);
  bindings.reset();
  change(bindings);
  const kept = JSON.parse(store.getItem("outlap.controls") ?? "");
  for (const action of ["gearbox", "nitro"]) {
    delete kept.keys[action];
    delete kept.buttons[action];
  }
  return new Bindings(memory(JSON.stringify(kept)));
}

test("controls from before there was nitro keep every choice", () => {
  const same = olderThanNitro(() => {});
  assert.ok(same.isUsual, "nothing was changed, so nothing is now");

  const bindings = olderThanNitro((old) => {
    old.setKey("sound", 0, "KeyN");
    old.setKey("throttle", 1, "KeyG");
    old.setButton("reset", 0);
  });
  assert.equal(bindings.actionOf("KeyN"), "sound");
  assert.equal(bindings.actionOf("KeyG"), "throttle");
  assert.equal(bindings.buttonFor("reset"), 0);
  assert.equal(bindings.buttonFor("throttle"), 7);
  assert.equal(bindings.actionOf("KeyH"), "menus");
  // The new ones get what is left of their usual keys and buttons.
  assert.deepEqual(bindings.keysFor("nitro"), ["Space", null]);
  assert.deepEqual(bindings.keysFor("gearbox"), [null, null]);
  assert.equal(bindings.buttonFor("nitro"), undefined);
  assert.equal(bindings.buttonFor("gearbox"), 1);
});

test("a new action that the player leaves without a key stays that way", () => {
  const store = memory();
  const bindings = new Bindings(store);
  bindings.setKey("sound", 1, "KeyG");
  bindings.setButton("reset", 1);
  const again = new Bindings(store);
  assert.deepEqual(again.keysFor("gearbox"), [null, null]);
  assert.equal(again.buttonFor("gearbox"), undefined);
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
