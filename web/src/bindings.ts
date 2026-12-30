// Which key and which gamepad button does what. The player can change them.
import type { Store } from "./saved-list.ts";

export const ACTIONS = {
  throttle: "Accelerate",
  brake: "Brake",
  left: "Steer left",
  right: "Steer right",
  gearUp: "Gear up",
  gearDown: "Gear down",
  gearbox: "Automatic or manual gears",
  nitro: "Nitro",
  reset: "Start again",
  view: "Driver's view",
  menus: "Hide the menus",
  sound: "Sound on and off",
};
export type Action = keyof typeof ACTIONS;
const NAMES = Object.keys(ACTIONS) as Action[];

/** A gamepad steers with its left stick, and has buttons for these. */
export const ON_PAD: ReadonlySet<Action> = new Set([
  ...(["throttle", "brake", "gearUp", "gearDown"] as const),
  ...(["gearbox", "nitro", "reset", "view"] as const),
]);
/** Each action can have this many keys. */
export const SLOTS = 2;

type Keys = Record<Action, (string | null)[]>;
type Buttons = Partial<Record<Action, number>>;

const USUAL_KEYS: Keys = {
  throttle: ["ArrowUp", "KeyW"],
  brake: ["ArrowDown", "KeyS"],
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
  gearUp: ["KeyE", null],
  gearDown: ["KeyQ", null],
  gearbox: ["KeyG", null],
  nitro: ["Space", "KeyN"],
  reset: ["KeyR", null],
  view: ["KeyC", null],
  menus: ["KeyH", null],
  sound: ["KeyM", null],
};
/** Button numbers in the browser's standard gamepad layout. */
const USUAL_BUTTONS: Buttons = {
  throttle: 7,
  brake: 6,
  gearUp: 5,
  gearDown: 4,
  gearbox: 1,
  nitro: 0,
  reset: 3,
  view: 2,
};

const KEY = "outlap.controls";

/** Keys that the browser or the page needs for itself. */
export const isFree = (code: string) =>
  code !== "" && !/^(Escape|Tab|Meta|Control|Alt|F\d|ContextMenu)/.test(code);

export class Bindings {
  readonly #store: Store;
  #keys = structuredClone(USUAL_KEYS);
  #buttons = { ...USUAL_BUTTONS };
  /** Called after every change. */
  onChange: () => void = () => {};

  constructor(store: Store) {
    this.#store = store;
    this.#read();
  }

  keysFor(action: Action): (string | null)[] {
    return this.#keys[action];
  }

  buttonFor(action: Action): number | undefined {
    return this.#buttons[action];
  }

  /** What this key does, if anything. */
  actionOf(code: string): Action | undefined {
    return NAMES.find((action) => this.#keys[action].includes(code));
  }

  get isUsual(): boolean {
    return NAMES.every(
      (action) =>
        this.#buttons[action] === USUAL_BUTTONS[action] &&
        String(this.#keys[action]) === String(USUAL_KEYS[action]),
    );
  }

  /** Gives an action a key. Returns the action that had it before. */
  setKey(action: Action, slot: number, code: string): Action | undefined {
    const before = this.actionOf(code);
    if (before) {
      this.#keys[before] = this.#keys[before].map((key) =>
        key === code ? null : key,
      );
    }
    this.#keys[action][slot] = code;
    this.#changed();
    return before === action ? undefined : before;
  }

  /** Gives an action a gamepad button. Returns the action that had it before. */
  setButton(action: Action, button: number): Action | undefined {
    const before = NAMES.find((name) => this.#buttons[name] === button);
    if (before) delete this.#buttons[before];
    this.#buttons[action] = button;
    this.#changed();
    return before === action ? undefined : before;
  }

  reset() {
    this.#keys = structuredClone(USUAL_KEYS);
    this.#buttons = { ...USUAL_BUTTONS };
    this.#changed();
  }

  #changed() {
    try {
      const kept = { keys: this.#keys, buttons: this.#buttons };
      this.#store.setItem(KEY, JSON.stringify(kept));
    } catch {
      // The browser won't store it, so it lasts until the page closes.
    }
    this.onChange();
  }

  /** Takes over what makes sense, and leaves the rest as usual. */
  #read() {
    let kept: { keys?: Partial<Keys>; buttons?: Buttons } | null = null;
    try {
      kept = JSON.parse(this.#store.getItem(KEY) ?? "null");
    } catch {
      // Storage is blocked, or holds something else.
    }
    if (typeof kept?.keys !== "object" || typeof kept.buttons !== "object") {
      return;
    }
    // `null` is an object too.
    const keptKeys = kept.keys ?? {};
    const keptButtons = kept.buttons ?? {};
    const used = new Set<unknown>();
    /** Each key once, or it would do two things. */
    const once = (code: unknown) => {
      if (typeof code !== "string" || !isFree(code) || used.has(code)) {
        return null;
      }
      used.add(code);
      return code;
    };
    const isKept = (action: Action) => Array.isArray(keptKeys[action]);
    const usedButtons = new Set<unknown>(Object.values(keptButtons));
    // What the game couldn't do yet when this was stored comes last. It gets its
    // usual keys and button, but only those that the player left free.
    for (const action of [
      ...NAMES.filter(isKept),
      ...NAMES.filter((name) => !isKept(name)),
    ]) {
      const keys = isKept(action) ? keptKeys[action] : USUAL_KEYS[action];
      this.#keys[action] = Array.from({ length: SLOTS }, (_, i) =>
        once(keys?.[i]),
      );
      const usual = USUAL_BUTTONS[action];
      const isFreeButton = !isKept(action) && !usedButtons.has(usual);
      const button = isFreeButton ? usual : keptButtons[action];
      delete this.#buttons[action];
      const isButton = Number.isInteger(button) && Number(button) >= 0;
      if (ON_PAD.has(action) && isButton) this.#buttons[action] = button;
    }
  }
}

const KEY_NAMES: Record<string, string> = {
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ShiftLeft: "Left Shift",
  ShiftRight: "Right Shift",
};

/** What is printed on a key, on most keyboards. */
export function keyName(code: string | null | undefined): string {
  if (!code) return "None";
  const name = KEY_NAMES[code] ?? code.replace(/^(Key|Digit)/, "");
  return name.replace(/([a-z])([A-Z\d])/g, "$1 $2");
}

const BUTTON_NAMES = [
  ...["A", "B", "X", "Y", "Left bumper", "Right bumper"],
  ...["Left trigger", "Right trigger", "Back", "Start"],
  ...["Left stick press", "Right stick press"],
  ...["D-pad up", "D-pad down", "D-pad left", "D-pad right", "Home"],
];

/** Named as on an Xbox gamepad. */
export const buttonName = (button: number | undefined): string =>
  button === undefined
    ? "None"
    : (BUTTON_NAMES[button] ?? `Button ${button + 1}`);
