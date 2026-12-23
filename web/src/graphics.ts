// How much to draw: the player's choice, and a way out for slow computers.
import { make } from "./make.ts";
import type { Store } from "./saved-list.ts";
import type { Graphics } from "./scene.ts";

const KEY = "outlap.graphics";

export function mountGraphics(
  store: Store,
  onChoose: (choice: Graphics) => void,
  /** Whether this computer can draw everything. */
  isStrong: () => boolean,
) {
  const names: Record<Graphics, string> = {
    full: "Full",
    medium: "Medium, without camera effects",
    light: "Light, for slow computers",
  };
  const picker = make(
    "select",
    { id: "graphics" },
    ...Object.entries(names).map(([value, textContent]) =>
      make("option", { value, textContent }),
    ),
  );
  const note = make("p", { className: "name-note", role: "status" });
  const use = (choice: Graphics) => {
    picker.value = choice;
    onChoose(choice);
  };
  let chosen: string | null = null;
  picker.addEventListener("change", () => {
    note.textContent = "";
    chosen = picker.value;
    use(picker.value as Graphics);
    // Or the arrow keys would change the graphics instead of steering.
    picker.blur();
    try {
      store.setItem(KEY, picker.value);
    } catch {
      // The browser won't store it, so it lasts until the page closes.
    }
  });
  try {
    chosen = store.getItem(KEY);
  } catch {
    // Storage is blocked, so there is nothing to go by.
  }
  if (chosen !== null && chosen in names) use(chosen as Graphics);
  // A phone would only get hot from the camera effects.
  else if (matchMedia("(pointer: coarse)").matches) use("medium");
  else use(isStrong() ? "full" : "medium");
  return {
    element: make(
      "div",
      { className: "graphics" },
      make("label", { htmlFor: "graphics", textContent: "Graphics" }),
      picker,
      note,
    ),
    /** Goes down a step when it runs slowly, unless the player has chosen. */
    ease() {
      if (chosen !== null || picker.value === "light") return;
      use(picker.value === "full" ? "medium" : "light");
      note.textContent = `Set to ${picker.value}, because it was running slowly.`;
    },
  };
}

/** Below this it stops feeling smooth, frames a second. */
const SLOW = 40;
/** Long enough not to mind a hitch, s. */
const WATCH = 5;

/** This many pictures in a row that take very long are enough to act on. */
const STUCK = 5;

/** Notices when the game keeps running too slowly. */
export class Pace {
  readonly #onSlow: () => void;
  #seconds = 0;
  #frames = 0;
  /** Pictures in a row that took very long. */
  #stuck = 0;

  constructor(onSlow: () => void) {
    this.#onSlow = onSlow;
  }

  forget() {
    [this.#seconds, this.#frames] = [0, 0];
  }

  /** Call every frame with how long it took. */
  see(seconds: number) {
    // Coming back to a hidden tab is one long wait, which says nothing about the
    // computer. Several in a row do.
    this.#stuck = seconds > 0.2 ? this.#stuck + 1 : 0;
    if (this.#stuck > 0) {
      this.forget();
      if (this.#stuck < STUCK) return;
      this.#stuck = 0;
      this.#onSlow();
      return;
    }
    this.#seconds += seconds;
    this.#frames += 1;
    if (this.#seconds < WATCH) return;
    if (this.#frames / this.#seconds < SLOW) this.#onSlow();
    this.forget();
  }
}
