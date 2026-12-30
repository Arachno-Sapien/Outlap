import { SavedList, type Store } from "./saved-list.ts";
import type { CarSpec } from "./spec.ts";

// Kept apart, so that changing the car in one tab can't undo a save in another.
const CURRENT = "outlap.current";
const SAVED = "outlap.setups";
const CARS = "outlap.setup-cars";

/** The car being set up and the setups saved by name, kept in the browser. */
export class Setups extends SavedList<CarSpec> {
  /** The car in use, saved under a name or not. */
  current: CarSpec;
  /**
   * Called with every change to it, and with the id of the car that it was made
   * for if that is another one than is in use.
   */
  onChange: (spec: CarSpec, car?: string) => void = () => {};
  /** The id of the one of the game's cars in use, if it isn't the player's own. */
  carInUse: () => string | undefined = () => undefined;

  constructor(
    store: Store,
    defaultCar: CarSpec,
    isValid: (spec: unknown) => boolean,
  ) {
    super(store, SAVED, isValid);
    const current = this.read(CURRENT);
    this.current = isValid(current) ? (current as CarSpec) : defaultCar;
  }

  /** Returns false if the browser refused to store it. */
  setCurrent(spec: CarSpec, car?: string): boolean {
    this.current = spec;
    this.onChange(spec, car);
    return this.write(CURRENT, spec);
  }

  /** The id of the car that a saved set-up was made for, if that is known. */
  carOf(name: string): string | undefined {
    return this.#cars().find(([saved]) => saved === name)?.[1];
  }

  /**
   * Notes which car a saved set-up was made for. That is kept beside the set-ups,
   * because a set-up only holds what the physics has to know.
   */
  setCarOf(name: string, car: string | undefined) {
    const others = this.#cars().filter(([saved]) => saved !== name);
    this.write(CARS, car === undefined ? others : [...others, [name, car]]);
  }

  #cars(): [name: string, car: string][] {
    const stored = this.read(CARS);
    if (!Array.isArray(stored)) return [];
    return stored.filter(
      (pair) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((part) => typeof part === "string"),
    );
  }
}
