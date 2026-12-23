// Tests for moving between pages, and for the colours that go with them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadLook, saveLook } from "../src/look.ts";
import { PAGES, pageBeside, pageFrom } from "../src/pages.ts";
import { FIRST_CAR } from "../src/stock-cars.ts";

const { look: USUAL_LOOK } = FIRST_CAR;

test("the address says which page to open", () => {
  for (const page of PAGES) assert.equal(pageFrom(`#${page}`), page);
  for (const other of ["", "#", "#nowhere", "#Race", "#constructor"]) {
    assert.equal(pageFrom(other), "home", other);
  }
});

test("back and next go through the pages in order and stop at the ends", () => {
  assert.equal(pageBeside("home", -1), undefined);
  assert.equal(pageBeside("home", 1), "car");
  assert.equal(pageBeside("car", 1), "track");
  assert.equal(pageBeside("race", -1), "track");
  assert.equal(pageBeside("race", 1), undefined);
});

test("colours are kept, and nonsense is painted over", () => {
  const kept = new Map<string, string>();
  const store = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  assert.deepEqual(loadLook(store, "one", USUAL_LOOK), USUAL_LOOK);
  const mine = { ...USUAL_LOOK, body: "#0a3f8f" };
  saveLook(store, "one", mine);
  assert.deepEqual(loadLook(store, "one", USUAL_LOOK), mine);
  // Another car has colours of its own.
  assert.deepEqual(loadLook(store, "superkart", USUAL_LOOK), USUAL_LOOK);
  for (const text of ["{", "4", '{"body":"red","stripes":7}', "null"]) {
    kept.set("outlap.look", text);
    assert.deepEqual(loadLook(store, "one", USUAL_LOOK), USUAL_LOOK, text);
  }
});
