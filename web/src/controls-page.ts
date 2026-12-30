// The page for changing the controls.
import {
  ACTIONS,
  type Action,
  type Bindings,
  buttonName,
  isFree,
  keyName,
  ON_PAD,
  SLOTS,
} from "./bindings.ts";
import { make } from "./make.ts";
import type { CarSpec } from "./spec.ts";
import { connectedDevices } from "./wheel.ts";

interface Options {
  bindings: Bindings;
  /** Choices for the buttons on the screen. Empty without a touch screen. */
  touch: HTMLElement[];
  /** Goes to the page for a steering wheel. */
  onWheel(): void;
}

/** Lists the controls as they are now, as far as this car has a use for them. */
export function explainControls(
  list: HTMLElement,
  bindings: Bindings,
  { powertrain, nitro }: CarSpec,
) {
  const key = (action: Action) => {
    const [first, second] = bindings.keysFor(action);
    return keyName(first ?? second);
  };
  const button = (action: Action) => buttonName(bindings.buttonFor(action));
  // The player may already have used the usual keys of a newer action.
  const hasKey = (action: Action) => bindings.keysFor(action).some(Boolean);
  const { isUsual } = bindings;
  const lines = {
    Drive: isUsual
      ? "Arrow keys or WASD"
      : [key("throttle"), key("brake"), key("left"), key("right")].join(", "),
    Reset: key("reset"),
    Gears: `${key("gearUp")} up, ${key("gearDown")} down`,
    ...(hasKey("gearbox") && {
      Gearbox: `${key("gearbox")} for automatic or manual`,
    }),
    ...(powertrain.reverse_ratio && {
      Reverse: `Stop, then hold ${key("brake")}. In manual, ${key("gearDown")} from first`,
    }),
    ...(nitro &&
      hasKey("nitro") && { Nitro: `Hold ${key("nitro")} on the throttle` }),
    Gamepad: isUsual
      ? "Left stick, triggers, Y to reset"
      : `Left stick, ${button("throttle")}, ${button("brake")}`,
    View: `${key("view")} for the driver's view`,
    Menus: `${key("menus")} hides them all`,
    Sound: `${key("sound")} turns it off`,
  };
  list.replaceChildren(
    ...Object.entries(lines).flatMap(([name, text]) => [
      make("dt", { textContent: name }),
      make("dd", { textContent: text }),
    ]),
  );
}

/** What is waiting for a key or a button. */
interface Wait {
  action: Action;
  /** Which of its keys, or undefined for its gamepad button. */
  slot?: number;
}

export function mountControlsPage(
  dialog: HTMLDialogElement,
  { bindings, touch, onWheel }: Options,
) {
  let wait: Wait | undefined;
  /** Gamepad buttons that were down when the wait began. */
  let already = new Set<number>();

  const message = make("p", { role: "status" });
  const table = make("div", { className: "bindings" });
  const button = (textContent: string, onClick: () => void) => {
    const element = make("button", { type: "button", textContent });
    element.addEventListener("click", onClick);
    return element;
  };
  dialog.append(
    message,
    ...(touch.length > 0
      ? [
          make("h3", { textContent: "On the screen" }),
          make("div", { className: "choices" }, ...touch),
        ]
      : []),
    make("h3", { textContent: "Keyboard and gamepad" }),
    table,
    make(
      "div",
      { className: "choices" },
      button("Back to the usual controls", () => {
        wait = undefined;
        bindings.reset();
        say("These are the usual controls.");
        show();
      }),
      button("Set up a steering wheel", () => {
        dialog.close();
        onWheel();
      }),
    ),
  );

  const HELP = "Press one to change it. A gamepad always steers with a stick.";
  function say(text: string) {
    message.textContent = text;
  }

  function show() {
    const focused = document.activeElement?.id;
    const cell = (next: Wait, name: string) => {
      const isWaiting = wait?.action === next.action && wait.slot === next.slot;
      const element = button(
        isWaiting
          ? next.slot === undefined
            ? "Press…"
            : "Press a key…"
          : name,
        () => ask(isWaiting ? undefined : next),
      );
      element.id = `bind-${next.action}-${next.slot ?? "pad"}`;
      element.classList.toggle("waiting", isWaiting);
      element.classList.toggle("none", name === "None");
      const what = next.slot === undefined ? "gamepad button" : "key";
      element.ariaLabel = `${ACTIONS[next.action]}, ${what}: ${name}`;
      return element;
    };
    const head = (textContent: string, columns = 1) => {
      const element = make("span", { className: "head", textContent });
      element.style.gridColumn = `span ${columns}`;
      return element;
    };
    table.replaceChildren(
      head("Does what"),
      head("Keyboard", SLOTS),
      head("Gamepad"),
      ...(Object.keys(ACTIONS) as Action[]).flatMap((action) => [
        make("span", { textContent: ACTIONS[action] }),
        ...Array.from({ length: SLOTS }, (_, slot) =>
          cell({ action, slot }, keyName(bindings.keysFor(action)[slot])),
        ),
        ON_PAD.has(action)
          ? cell({ action }, buttonName(bindings.buttonFor(action)))
          : make("span", {
              className: "fixed",
              textContent: /left|right/.test(action) ? "Left stick" : "",
            }),
      ]),
    );
    if (focused) document.getElementById(focused)?.focus();
  }

  const pressed = () =>
    connectedDevices()
      .filter(({ mapping }) => mapping === "standard")
      .flatMap(({ buttons }) =>
        buttons.flatMap(({ value }, index) => (value > 0.5 ? [index] : [])),
      );

  function ask(next: Wait | undefined) {
    wait = next;
    already = new Set(pressed());
    const what = next?.slot === undefined ? "gamepad button" : "key";
    say(
      next
        ? `Press the ${what} for "${ACTIONS[next.action]}". Esc leaves it as it is.`
        : HELP,
    );
    show();
    if (next?.slot === undefined && next) watch();
  }

  /** Reports a change, and what lost its key because of it. */
  function done(action: Action, name: string, lost: Action | undefined) {
    wait = undefined;
    say(
      lost
        ? `${name} is now "${ACTIONS[action]}". It was "${ACTIONS[lost]}" before, so check that one too.`
        : `${name} is now "${ACTIONS[action]}".`,
    );
    show();
  }

  function watch() {
    if (!wait || wait.slot !== undefined || !dialog.open) return;
    const now = pressed();
    const fresh = now.find((button) => !already.has(button));
    already = new Set(now.filter((button) => already.has(button)));
    if (fresh === undefined) {
      requestAnimationFrame(watch);
      return;
    }
    const { action } = wait;
    done(action, buttonName(fresh), bindings.setButton(action, fresh));
  }

  dialog.addEventListener("keydown", (event) => {
    if (!wait) return;
    // Otherwise the key would also press or leave the button it is for.
    event.preventDefault();
    event.stopPropagation();
    if (event.code === "Escape") {
      ask(undefined);
      return;
    }
    if (wait.slot === undefined) return;
    if (!isFree(event.code)) {
      say("The browser needs that key for itself. Try another one.");
      return;
    }
    const { action, slot } = wait;
    done(
      action,
      keyName(event.code),
      bindings.setKey(action, slot, event.code),
    );
  });
  // Esc would close the page, but while it waits for a key it only stops that.
  dialog.addEventListener("cancel", (event) => {
    if (!wait) return;
    event.preventDefault();
    ask(undefined);
  });
  dialog.addEventListener("close", () => {
    wait = undefined;
  });

  return {
    open() {
      wait = undefined;
      say(HELP);
      show();
      dialog.showModal();
    },
  };
}
