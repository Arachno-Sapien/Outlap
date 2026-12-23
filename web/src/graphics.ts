// How much to draw: the player's choice, and a way out for slow computers.
import { make } from "./make.ts";
import type { Store } from "./saved-list.ts";
import type { Graphics } from "./scene.ts";

const KEY = "outlap.graphics";

export function mountGraphics(
  store: Store,
  onChoose: (choice: Graphics) => void,
) {
  const names: Record<Graphics, string> = {
    full: "Full",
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
  if (chosen === "light") use("light");
  return {
    element: make(
      "div",
      { className: "graphics" },
      make("label", { htmlFor: "graphics", textContent: "Graphics" }),
      picker,
      note,
    ),
    /** Changes it without the player asking, unless they have chosen. */
    use(choice: Graphics) {
      if (chosen !== null || picker.value === choice) return;
      note.textContent = "Set to light, because it was running slowly.";
      use(choice);
    },
  };
}

/** Below this it stops feeling smooth, frames a second. */
const SLOW = 40;
/** Long enough not to mind a hitch, s. */
const WATCH = 5;

/** Notices when the game keeps running too slowly. */
export class Pace {
  readonly #onSlow: () => void;
  #seconds = 0;
  #frames = 0;

  constructor(onSlow: () => void) {
    this.#onSlow = onSlow;
  }

  forget() {
    [this.#seconds, this.#frames] = [0, 0];
  }

  /** Call every frame with how long it took. */
  see(seconds: number) {
    // A hidden tab hardly draws at all, which says nothing about the computer.
    if (seconds > 0.25) return this.forget();
    this.#seconds += seconds;
    this.#frames += 1;
    if (this.#seconds < WATCH) return;
    if (this.#frames / this.#seconds < SLOW) this.#onSlow();
    this.forget();
  }
}
