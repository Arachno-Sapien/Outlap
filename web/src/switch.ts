// A button that is on or off, and stays that way between visits.
import { make } from "./make.ts";
import type { Store } from "./saved-list.ts";

interface Options {
  store: Store;
  /** Where it is kept in the browser. */
  key: string;
  text: string;
  title: string;
  /** What it is until the player chooses. */
  usual: boolean;
  /** Called with every change, and once to begin with. */
  onChange(isOn: boolean): void;
}

export function mountSwitch(options: Options) {
  const { store, key, text, title, usual, onChange } = options;
  const element = make("button", { type: "button", textContent: text, title });
  let isOn = usual;
  try {
    isOn = { on: true, off: false }[store.getItem(key) ?? ""] ?? usual;
  } catch {
    // Storage is blocked, so there is nothing to go by.
  }
  const show = () => {
    element.ariaPressed = String(isOn);
    onChange(isOn);
  };
  const toggle = () => {
    isOn = !isOn;
    show();
    try {
      store.setItem(key, isOn ? "on" : "off");
    } catch {
      // The browser won't store it, so it lasts until the page closes.
    }
  };
  element.addEventListener("click", toggle);
  show();
  return { element, toggle };
}
