// Panels over the view that can be hidden, pinned and moved.
import { make } from "./make.ts";
import type { Store } from "./saved-list.ts";

export interface PanelState {
  shown: boolean;
  /** Pinned panels stay while driving. */
  pinned: boolean;
  /**
   * Where it is, as a share of the free room: 0 is against the left or top edge
   * and 1 against the right or bottom. So it stays on screen at any size.
   */
  x: number;
  y: number;
}

const KEY = "outlap.panels";

const isPanelState = (value: unknown): value is PanelState => {
  const { shown, pinned, x, y } = (value ?? {}) as Partial<PanelState>;
  const isShare = (at: unknown) => typeof at === "number" && at >= 0 && at <= 1;
  return (
    typeof shown === "boolean" &&
    typeof pinned === "boolean" &&
    isShare(x) &&
    isShare(y)
  );
};

/** Which panels are where, kept in the browser. */
export class Layout {
  readonly #store: Store;
  readonly #defaults = new Map<string, PanelState>();
  #changed: Record<string, unknown>;

  constructor(store: Store) {
    this.#store = store;
    this.#changed = this.#read();
  }

  /** Says where a panel goes until it is moved. */
  add(id: string, state: PanelState) {
    this.#defaults.set(id, state);
  }

  /** Moves where a panel goes until it is moved. */
  place(id: string, at: Pick<PanelState, "x" | "y">) {
    this.#defaults.set(id, { ...this.#usual(id), ...at });
  }

  get(id: string): PanelState {
    const state = { ...this.#usual(id), ...this.#changesTo(id) };
    return isPanelState(state) ? state : this.#usual(id);
  }

  change(id: string, to: Partial<PanelState>) {
    const share = (at: number) => Math.min(Math.max(at, 0), 1);
    const next = { ...to };
    if (next.x !== undefined) next.x = share(next.x);
    if (next.y !== undefined) next.y = share(next.y);
    this.#changed[id] = { ...this.#changesTo(id), ...next };
    this.#write();
  }

  #usual(id: string): PanelState {
    const state = this.#defaults.get(id);
    if (!state) throw new Error(`there is no panel called ${id}`);
    return state;
  }

  #changesTo(id: string): object {
    const changed = Object.hasOwn(this.#changed, id) ? this.#changed[id] : {};
    return typeof changed === "object" && changed !== null ? changed : {};
  }

  /** Puts everything back where it was to begin with. */
  reset() {
    this.#changed = {};
    this.#write();
  }

  #read(): Record<string, unknown> {
    try {
      return { ...JSON.parse(this.#store.getItem(KEY) ?? "null") };
    } catch {
      return {};
    }
  }

  #write() {
    try {
      this.#store.setItem(KEY, JSON.stringify(this.#changed));
    } catch {
      // The browser won't store it, so it lasts until the page closes.
    }
  }
}

/** Faster than this counts as driving, m/s. */
const DRIVING = 3;
/** Menus stay for this long after the mouse has moved, s. */
const LINGER = 2.5;

/** Decides when the menus make way for the view. */
export class Quiet {
  #driven = 0;
  #sincePointer = Number.POSITIVE_INFINITY;
  #isQuiet = false;

  get isQuiet(): boolean {
    return this.#isQuiet;
  }

  pointerMoved() {
    this.#sincePointer = 0;
    this.#isQuiet = false;
  }

  /** Call every frame. */
  update(speed: number, seconds: number) {
    this.#sincePointer += seconds;
    // Not at once, so that rolling back a little doesn't make them blink.
    this.#driven = speed > DRIVING ? this.#driven + seconds : 0;
    this.#isQuiet = this.#driven > 0.8 && this.#sincePointer > LINGER;
  }
}

interface Shown {
  id: string;
  element: HTMLElement;
  /** Its button in the bar. */
  button: HTMLButtonElement;
  pin: HTMLButtonElement;
}

export class Panels {
  readonly #root: HTMLElement;
  readonly #bar: HTMLElement;
  readonly #layout: Layout;
  readonly #quiet = new Quiet();
  readonly #panels: Shown[] = [];
  readonly #hide: HTMLButtonElement;
  #isHidden = false;
  #wasQuiet = false;
  /** Called when the menus make way for the view, and when they come back. */
  onQuiet: (isQuiet: boolean) => void = () => {};

  /** `bar` gets a button for each panel, and `root` is where they float. */
  constructor(root: HTMLElement, bar: HTMLElement, store: Store) {
    this.#root = root;
    this.#bar = bar;
    this.#layout = new Layout(store);
    this.#hide = make("button", {
      type: "button",
      textContent: "Hide all",
      title: "H",
    });
    this.#hide.addEventListener("click", () => this.toggleAll());
    bar.append(this.#hide);
    for (const type of ["pointermove", "pointerdown"] as const) {
      addEventListener(type, ({ target }) => {
        // Thumbs on the buttons are driving, not looking for a menu.
        if (target instanceof Element && target.closest("#touch")) return;
        this.#quiet.pointerMoved();
        this.#showQuiet();
      });
    }
    // Tabbing to a button has to bring the menus back too.
    addEventListener("focusin", () => {
      this.#quiet.pointerMoved();
      this.#showQuiet();
    });
  }

  add(id: string, title: string, content: HTMLElement, state: PanelState) {
    this.#layout.add(id, state);
    const small = (label: string, text: string, onClick: () => void) => {
      const element = make("button", { type: "button", textContent: text });
      element.title = element.ariaLabel = label;
      element.addEventListener("click", onClick);
      return element;
    };
    const toggle = () =>
      this.#change(id, { shown: !this.#layout.get(id).shown });
    const pin = small(`Keep ${title} on screen while driving`, "Pin", () =>
      this.#change(id, { pinned: !this.#layout.get(id).pinned }),
    );
    const handle = make("h2", { textContent: title, tabIndex: 0 });
    handle.title = "Drag to move, or use the arrow keys";
    const element = make(
      "section",
      { className: "panel", id: `panel-${id}`, ariaLabel: title },
      make("header", {}, handle, pin, small(`Close ${title}`, "Close", toggle)),
      content,
    );
    const button = make("button", { type: "button", textContent: title });
    button.addEventListener("click", toggle);
    this.#panels.push({ id, element, button, pin });
    this.#root.append(element);
    this.#bar.insertBefore(button, this.#hide);
    this.#makeMovable(id, element, handle);
    this.#show();
  }

  /** Puts another button in the bar. */
  addButton(button: HTMLButtonElement) {
    this.#bar.insertBefore(button, this.#hide);
  }

  /** Moves where a panel goes until the player moves it. */
  place(id: string, x: number, y: number) {
    this.#layout.place(id, { x, y });
    this.#show();
  }

  /** Call every frame, with the speed of the car in m/s. */
  update(speed: number, seconds: number) {
    this.#quiet.update(speed, seconds);
    this.#showQuiet();
  }

  /** Hides everything but the view, or brings it back. */
  toggleAll() {
    this.#isHidden = !this.#isHidden;
    this.#show();
  }

  reset() {
    this.#layout.reset();
    this.#show();
  }

  #change(id: string, to: Partial<PanelState>) {
    this.#layout.change(id, to);
    this.#show();
  }

  #show() {
    for (const { id, element, button, pin } of this.#panels) {
      const { shown, pinned, x, y } = this.#layout.get(id);
      element.hidden = !shown || this.#isHidden;
      element.classList.toggle("pinned", pinned);
      element.style.setProperty("--x", String(x));
      element.style.setProperty("--y", String(y));
      button.ariaPressed = String(shown);
      pin.ariaPressed = String(pinned);
      pin.textContent = pinned ? "Pinned" : "Pin";
    }
    this.#bar.classList.toggle("alone", this.#isHidden);
    this.#hide.textContent = this.#isHidden ? "Show menus" : "Hide all";
  }

  /** Only touches the page when something changes. */
  #showQuiet() {
    const { isQuiet } = this.#quiet;
    if (isQuiet === this.#wasQuiet) return;
    this.#wasQuiet = isQuiet;
    document.body.classList.toggle("quiet", isQuiet);
    this.onQuiet(isQuiet);
  }

  #makeMovable(id: string, element: HTMLElement, handle: HTMLElement) {
    /** Room there is to move in, in pixels. */
    const room = () => ({
      x: Math.max(this.#root.clientWidth - element.offsetWidth, 1),
      y: Math.max(this.#root.clientHeight - element.offsetHeight, 1),
    });
    const move = (dx: number, dy: number, from = this.#layout.get(id)) => {
      const { x, y } = room();
      this.#change(id, { x: from.x + dx / x, y: from.y + dy / y });
    };
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(event.pointerId);
      const from = this.#layout.get(id);
      const follow = (moved: PointerEvent) =>
        move(
          moved.clientX - event.clientX,
          moved.clientY - event.clientY,
          from,
        );
      const stop = () => {
        handle.removeEventListener("pointermove", follow);
        handle.removeEventListener("pointerup", stop);
        handle.removeEventListener("pointercancel", stop);
        // Or the arrow keys would go on moving it instead of the car.
        handle.blur();
      };
      handle.addEventListener("pointermove", follow);
      handle.addEventListener("pointerup", stop);
      handle.addEventListener("pointercancel", stop);
    });
    handle.addEventListener("keydown", (event) => {
      const step = event.shiftKey ? 50 : 10;
      const by = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }[event.key];
      if (!by) return;
      // The car would steer as well.
      event.preventDefault();
      event.stopPropagation();
      move(by[0] ?? 0, by[1] ?? 0);
    });
  }
}
