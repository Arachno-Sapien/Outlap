// Buttons on the screen, for phones and tablets.
import { make } from "./make.ts";

/** Which button each finger is on. A finger can slide from one to another. */
export class Fingers {
  readonly #on = new Map<number, string>();
  readonly #held: Set<string>;

  /** Keeps `held` up to date with the keys that are pressed. */
  constructor(held: Set<string>) {
    this.#held = held;
  }

  /**
   * A finger is here now. Between the buttons it still presses the last one,
   * because thumbs wander when nobody is looking at them.
   */
  put(finger: number, key: string | undefined) {
    if (key !== undefined) this.#on.set(finger, key);
    this.#update();
  }

  lift(finger: number) {
    this.#on.delete(finger);
    this.#update();
  }

  has(finger: number): boolean {
    return this.#on.has(finger);
  }

  #update() {
    this.#held.clear();
    for (const key of this.#on.values()) this.#held.add(key);
  }
}

interface Options {
  /** The keys held on the screen, for the game to read. */
  held: Set<string>;
  reset(): void;
  /** Changes gear by one, up or down. */
  shift(by: 1 | -1): void;
}

const ARROW =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16.5 12 7.5l8 9" /></svg>';

export function mountTouch(root: HTMLElement, { held, reset, shift }: Options) {
  const fingers = new Fingers(held);
  const button = (className: string, ariaLabel: string, text = "") => {
    const element = make("button", { type: "button", className, ariaLabel });
    // Tab goes past them. Whoever has a keyboard drives with that.
    element.tabIndex = -1;
    if (text) element.textContent = text;
    else element.innerHTML = ARROW;
    return element;
  };
  const drive = (key: string, className: string, label: string) => {
    const element = button(className, label);
    element.dataset.key = key;
    return element;
  };
  const tap = (text: string, label: string, onTap: () => void) => {
    const element = button("tap", label, text);
    element.addEventListener("pointerdown", onTap);
    return element;
  };
  const keys = [
    drive("ArrowUp", "up", "Accelerate"),
    drive("ArrowDown", "down", "Brake"),
    drive("ArrowLeft", "left", "Steer left"),
    drive("ArrowRight", "right", "Steer right"),
  ] as const;
  const [up, down, left, right] = keys;
  root.append(
    make(
      "div",
      { className: "pads" },
      make(
        "div",
        { className: "gears" },
        tap("G−", "Gear down", () => shift(-1)),
        tap("G+", "Gear up", () => shift(1)),
      ),
      up,
      down,
    ),
    make(
      "div",
      { className: "pads" },
      tap("R", "Start again", reset),
      left,
      right,
    ),
  );

  const show = () => {
    for (const key of keys) {
      key.classList.toggle("held", held.has(key.dataset.key ?? ""));
    }
  };
  const keyAt = ({ clientX, clientY }: PointerEvent) =>
    document
      .elementFromPoint(clientX, clientY)
      ?.closest<HTMLElement>("#touch [data-key]")?.dataset.key;
  root.addEventListener("pointerdown", (event) => {
    // Or the button would take the keyboard's place, and text get selected.
    event.preventDefault();
    const key = keyAt(event);
    if (!key) return;
    (event.target as Element).setPointerCapture(event.pointerId);
    fingers.put(event.pointerId, key);
    show();
  });
  root.addEventListener("pointermove", (event) => {
    if (!fingers.has(event.pointerId)) return;
    fingers.put(event.pointerId, keyAt(event));
    show();
  });
  for (const end of ["pointerup", "pointercancel"] as const) {
    root.addEventListener(end, (event) => {
      fingers.lift(event.pointerId);
      show();
    });
  }
  // A long press would open a menu.
  root.addEventListener("contextmenu", (event) => event.preventDefault());
}
