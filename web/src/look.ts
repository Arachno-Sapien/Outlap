// The colours of the car, kept in the browser.
import type { Store } from "./saved-list.ts";

export interface Look {
  body: string;
  stripes: string;
  /** Springs, helmet and the edges of the wings. */
  details: string;
}

export const USUAL_LOOK: Look = {
  body: "#8f0a1f",
  stripes: "#f3f1ea",
  details: "#ffc21a",
};

/** What the materials that can be repainted are called in the model. */
export const PAINT: Record<keyof Look, string> = {
  body: "crimson",
  stripes: "chalk",
  details: "marking",
};

const KEY = "outlap.look";

export function loadLook(store: Store): Look {
  try {
    const stored = JSON.parse(store.getItem(KEY) ?? "null") ?? {};
    const colour = (name: keyof Look) =>
      /^#[0-9a-f]{6}$/i.test(stored[name]) ? stored[name] : USUAL_LOOK[name];
    return {
      body: colour("body"),
      stripes: colour("stripes"),
      details: colour("details"),
    };
  } catch {
    return USUAL_LOOK;
  }
}

export function saveLook(store: Store, look: Look) {
  try {
    store.setItem(KEY, JSON.stringify(look));
  } catch {
    // The browser won't store it, so it lasts until the page closes.
  }
}
