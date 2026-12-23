// The colours of the car, kept in the browser.
import type { Store } from "./saved-list.ts";

export interface Look {
  body: string;
  stripes: string;
  /** Springs, helmet and the edges of the wings. */
  details: string;
}

/** What the materials that can be repainted are called in the model. */
export const PAINT: Record<keyof Look, string> = {
  body: "crimson",
  stripes: "chalk",
  details: "marking",
};

/** The first car had no name in it, and its colours are still kept there. */
const keyOf = (car: string) =>
  car === "one" ? "outlap.look" : `outlap.look.${car}`;

const isColour = (value: unknown) =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

export const isLook = (value: unknown): value is Look =>
  (["body", "stripes", "details"] as const).every((name) =>
    isColour((value as Partial<Look> | undefined)?.[name]),
  );

/** The colours of one of the game's cars, or `usual` if none were picked. */
export function loadLook(store: Store, car: string, usual: Look): Look {
  try {
    const stored = JSON.parse(store.getItem(keyOf(car)) ?? "null") ?? {};
    const colour = (name: keyof Look) =>
      isColour(stored[name]) ? stored[name] : usual[name];
    return {
      body: colour("body"),
      stripes: colour("stripes"),
      details: colour("details"),
    };
  } catch {
    return usual;
  }
}

export function saveLook(store: Store, car: string, look: Look) {
  try {
    store.setItem(keyOf(car), JSON.stringify(look));
  } catch {
    // The browser won't store it, so it lasts until the page closes.
  }
}
