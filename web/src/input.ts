import type { Action, Bindings } from "./bindings.ts";
import type { Demand } from "./controls.ts";
import {
  connectedDevices,
  demandFromWheel,
  pressedOnWheel,
  type WheelSetup,
} from "./wheel.ts";

/** What is held, and not pressed once. */
const DRIVING: ReadonlySet<Action> = new Set([
  ...(["throttle", "brake", "left", "right", "nitro"] as const),
]);

/** Worn sticks rest a little off centre. */
const DEAD_ZONE = 0.08;

/** What keys and buttons on the screen ask for, which are held or not. */
export function demandFromKeys(held: ReadonlySet<Action>): Demand {
  const pressed = (action: Action) => (held.has(action) ? 1 : 0);
  return {
    throttle: pressed("throttle"),
    brake: pressed("brake"),
    steer: pressed("left") - pressed("right"),
    nitro: held.has("nitro"),
    keyboard: true,
  };
}

interface Pad {
  axes: readonly number[];
  buttons: readonly { value: number }[];
}

export function demandFromPad(
  { axes, buttons }: Pad,
  bindings: Pick<Bindings, "buttonFor">,
): Demand {
  const pressed = (action: Action) =>
    buttons[bindings.buttonFor(action) ?? -1]?.value ?? 0;
  const stick = axes[0] ?? 0;
  const pushed = Math.max(0, Math.abs(stick) - DEAD_ZONE) / (1 - DEAD_ZONE);
  return {
    throttle: pressed("throttle"),
    brake: pressed("brake"),
    // Sticks count right as positive, the physics left. The curve makes small
    // corrections easier.
    steer: pushed === 0 ? 0 : -Math.sign(stick) * pushed ** 1.5,
    nitro: pressed("nitro") > 0.5,
    keyboard: false,
  };
}

interface Actions {
  reset(): void;
  /** Changes gear by one, up or down. */
  shift(by: 1 | -1): void;
  /** Goes to the driver's view, or back. */
  view(): void;
  /** Changes between automatic and manual gears. */
  gearbox(): void;
}

/** Listens to the keyboard and polls the wheel or gamepad. */
export class Input {
  /** The wheel the player has set up. It comes before a gamepad. */
  wheel: WheelSetup | undefined;
  readonly #held = new Set<string>();
  /** Keys held with a finger on the screen. */
  readonly touched = new Set<Action>();
  readonly #actions: Actions;
  readonly #bindings: Bindings;
  #buttonsHeld = new Set<Action>();

  /** `isPaused` stops the keys driving while the player types in settings. */
  constructor(actions: Actions, bindings: Bindings, isPaused: () => boolean) {
    this.#actions = actions;
    this.#bindings = bindings;
    addEventListener("keydown", (event) => {
      if (isPaused() || event.ctrlKey || event.metaKey || event.altKey) return;
      // Sliders and lists need the arrow keys for themselves.
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const action = bindings.actionOf(event.code);
      if (!action) return;
      if (DRIVING.has(action)) {
        this.#held.add(event.code);
        // Otherwise the arrow keys and the space bar would also scroll the panel.
        event.preventDefault();
      } else if (!event.repeat) {
        if (action === "reset") actions.reset();
        if (action === "gearUp") actions.shift(1);
        if (action === "gearDown") actions.shift(-1);
      }
    });
    addEventListener("keyup", (event) => {
      // The space bar presses the focused button when it comes up again.
      if (this.#held.delete(event.code)) event.preventDefault();
    });
    // Key releases aren't reported while another window has the keyboard.
    addEventListener("blur", () => this.letGo());
  }

  letGo() {
    this.#held.clear();
    this.touched.clear();
  }

  /** What the player wants now. Call once a frame. */
  read(): Demand {
    const devices = connectedDevices();
    const wheel = devices.some(({ id }) => id === this.wheel?.steer.device)
      ? this.wheel
      : undefined;
    const pad = devices.find(({ mapping }) => mapping === "standard");
    this.#press(
      wheel
        ? pressedOnWheel(wheel, devices)
        : new Set(
            (
              ["reset", "gearUp", "gearDown", "gearbox", "view"] as const
            ).filter(
              (action) =>
                pad?.buttons[this.#bindings.buttonFor(action) ?? -1]?.pressed,
            ),
          ),
    );
    const held = new Set(this.touched);
    for (const code of this.#held) {
      const action = this.#bindings.actionOf(code);
      if (action) held.add(action);
    }
    const keys = demandFromKeys(held);
    // Not every wheel has a button to spare for the nitro. So its key goes with
    // any pedals, while the other keys take over from them.
    held.delete("nitro");
    if (held.size > 0 || !(wheel || pad)) return keys;
    const demand = wheel
      ? demandFromWheel(wheel, devices)
      : demandFromPad(pad as Gamepad, this.#bindings);
    return { ...demand, nitro: demand.nitro || keys.nitro };
  }

  /** Acts on buttons that have gone down since the last frame. */
  #press(held: Set<Action>) {
    const isNew = (action: Action) =>
      held.has(action) && !this.#buttonsHeld.has(action);
    if (isNew("reset")) this.#actions.reset();
    if (isNew("gearUp")) this.#actions.shift(1);
    if (isNew("gearDown")) this.#actions.shift(-1);
    if (isNew("gearbox")) this.#actions.gearbox();
    if (isNew("view")) this.#actions.view();
    this.#buttonsHeld = held;
  }
}
