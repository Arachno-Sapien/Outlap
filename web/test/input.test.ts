import assert from "node:assert/strict";
import { test } from "node:test";
import { Bindings } from "../src/bindings.ts";
import { demandFromKeys, demandFromPad, Input } from "../src/input.ts";
import { ROAD_CARS, withGearbox } from "./drive.ts";

/** A gamepad in the browser's standard layout. */
const pad = (stick: number, pressed: Record<number, number> = {}) => ({
  axes: [stick, 0, 0, 0],
  buttons: Array.from({ length: 17 }, (_, i) => ({ value: pressed[i] ?? 0 })),
});

const usual = new Bindings({ getItem: () => null, setItem: () => {} });

test("arrow keys and WASD both drive", () => {
  const demand = (...codes: string[]) =>
    demandFromKeys(
      new Set(codes.flatMap((code) => usual.actionOf(code) ?? [])),
    );
  for (const [up, down, left, right] of [
    ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
    ["KeyW", "KeyS", "KeyA", "KeyD"],
  ] as const) {
    assert.equal(demand(up).throttle, 1);
    assert.equal(demand(down).brake, 1);
    assert.equal(demand(left).steer, 1, "left is positive");
    assert.equal(demand(right).steer, -1);
    assert.equal(demand(left, right).steer, 0);
  }
});

test("triggers are the pedals and the left stick steers", () => {
  const demand = demandFromPad(pad(-1, { 7: 0.6, 6: 0.25 }), usual);
  assert.deepEqual(demand, {
    throttle: 0.6,
    brake: 0.25,
    steer: 1,
    nitro: false,
    keyboard: false,
  });
  assert.equal(demandFromPad(pad(1), usual).steer, -1);
});

test("a stick that doesn't quite centre is ignored, and small moves are gentle", () => {
  assert.equal(demandFromPad(pad(0.07), usual).steer, 0);
  assert.equal(demandFromPad(pad(-0.07), usual).steer, 0);
  const half = demandFromPad(pad(-0.5), usual).steer;
  assert.ok(half > 0.2 && half < 0.45, `${half}`);
});

/** As much of a browser as the game listens to. */
function browser() {
  const listeners = new Map<string, (event: object) => void>();
  const pads: object[] = [];
  Object.assign(globalThis, {
    addEventListener: (type: string, listener: (event: object) => void) =>
      listeners.set(type, listener),
    HTMLInputElement: class {},
    HTMLSelectElement: class {},
  });
  Object.defineProperty(navigator, "getGamepads", {
    value: () => pads,
    configurable: true,
  });
  /** Returns whether the browser is still going to do something with the key. */
  const key = (type: "keydown" | "keyup", code: string) => {
    let isLeft = true;
    const preventDefault = () => {
      isLeft = false;
    };
    listeners.get(type)?.({ code, preventDefault });
    return isLeft;
  };
  const plugIn = (steer: number, pressed: Record<number, number>) => {
    const { axes, buttons } = pad(steer, pressed);
    pads[0] = {
      mapping: "standard",
      connected: true,
      axes,
      buttons: buttons.map(({ value }) => ({ value, pressed: value > 0.5 })),
    };
  };
  return { key, plugIn };
}

test("nitro reaches the physics from keys and from a gamepad", () => {
  const [tarn] = ROAD_CARS;
  assert.ok(tarn);
  const held = (...codes: string[]) =>
    demandFromKeys(
      new Set(codes.flatMap((code) => usual.actionOf(code) ?? [])),
    );
  const left = (demand: ReturnType<typeof held>) => {
    const drive = withGearbox(tarn);
    drive.hold(demand, 0.5);
    return drive.state.nitro;
  };
  for (const demand of [
    held("ArrowUp", "Space"),
    held("KeyW", "KeyN"),
    demandFromPad(pad(0, { 7: 1, 0: 1 }), usual),
  ]) {
    assert.ok(left(demand) < 0.95);
  }
  assert.equal(left(held("ArrowUp")), 1);
  assert.equal(left(demandFromPad(pad(0, { 7: 1 }), usual)), 1);
});

test("the space bar is only for nitro while racing", () => {
  const { key } = browser();
  const did: string[] = [];
  const note = (what: string) => () => void did.push(what);
  let isPaused = false;
  const actions = {
    reset: note("reset"),
    shift: note("shift"),
    view: note("view"),
    gearbox: note("gearbox"),
  };
  const input = new Input(actions, usual, () => isPaused);
  // Going down it would scroll, and coming up it would press a button.
  assert.equal(key("keydown", "Space"), false);
  assert.equal(input.read().nitro, true);
  assert.equal(key("keyup", "Space"), false);
  assert.equal(input.read().nitro, false);
  isPaused = true;
  assert.equal(key("keydown", "Space"), true, "as ever on the other pages");
  assert.equal(key("keyup", "Space"), true);
  assert.deepEqual(did, []);
});

test("the nitro key goes with a gamepad, and its B button changes the gearbox", () => {
  const { key, plugIn } = browser();
  let changed = 0;
  const nothing = () => {};
  const input = new Input(
    { reset: nothing, shift: nothing, view: nothing, gearbox: () => changed++ },
    usual,
    () => false,
  );
  plugIn(-1, { 7: 0.6, 1: 1 });
  key("keydown", "Space");
  const { throttle, steer, nitro } = input.read();
  assert.deepEqual([throttle, steer, nitro], [0.6, 1, true]);
  input.read();
  assert.equal(changed, 1, "once, however long it is held");
  key("keydown", "ArrowDown");
  assert.deepEqual([input.read().throttle, input.read().brake], [0, 1]);
});
