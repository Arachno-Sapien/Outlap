// The cars a player has brought, kept in the browser and nowhere else.
//
// The models are too big for localStorage, which stops at 5 MB for everything.
// IndexedDB is made for files and allows gigabytes.
import type { Object3D } from "three";
import type { CarSpec } from "./spec.ts";

/** A player's own car, apart from its model. */
export interface OwnCar {
  id: string;
  name: string;
  /** As it was brought in, with its real measurements. */
  made: CarSpec;
  /** As it is set up now. */
  spec: CarSpec;
}

export const isOwnCar = (
  value: unknown,
  isValid: (spec: unknown) => boolean,
): value is OwnCar => {
  const { id, name, made, spec } = (value ?? {}) as Partial<OwnCar>;
  return (
    typeof id === "string" &&
    typeof name === "string" &&
    name.length > 0 &&
    name.length <= LONGEST_NAME &&
    isValid(made) &&
    isValid(spec)
  );
};
export const LONGEST_NAME = 40;

/** The usual chassis at another size and weight. */
export function resized(
  usual: CarSpec["chassis"],
  size: Pick<
    CarSpec["chassis"],
    "mass" | "wheelbase" | "track_front" | "track_rear"
  >,
): CarSpec["chassis"] {
  const { mass, wheelbase, yaw_inertia } = usual;
  if (yaw_inertia === undefined) return { ...usual, ...size };
  // How hard it is to turn goes with the weight and the square of the length.
  const grown = (size.mass / mass) * (size.wheelbase / wheelbase) ** 2;
  return { ...usual, ...size, yaw_inertia: yaw_inertia * grown };
}

/** The usual car, with the size and weight of this one. */
export function sizedLike(usual: CarSpec, { name, made }: OwnCar): CarSpec {
  const { mass, wheelbase, track_front, track_rear } = made.chassis;
  const { radius, width } = made.tyres;
  const kind = { ev: "electric", cv: "engine" }[usual.powertrain.type];
  return {
    ...usual,
    name: `${name} (${kind})`,
    chassis: resized(usual.chassis, {
      mass,
      wheelbase,
      track_front,
      track_rear,
    }),
    tyres: { ...usual.tyres, radius, width },
  };
}

/** What a saved car file says about the car in it, if it came from here. */
export function detailsIn(
  model: Object3D,
  isValid: (spec: unknown) => boolean,
): Omit<OwnCar, "id"> | undefined {
  let found: Omit<OwnCar, "id"> | undefined;
  model.traverse(({ userData }) => {
    const car = { ...userData.outlap, id: "" };
    if (!found && isOwnCar(car, isValid)) {
      found = { name: car.name, made: car.made, spec: car.spec };
    }
  });
  return found;
}

const settled = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
const finished = (change: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    change.oncomplete = () => resolve();
    change.onabort = change.onerror = () => reject(change.error);
  });

export class CarStore {
  cars: OwnCar[] = [];
  #base: IDBDatabase | undefined;
  /** Models the browser wouldn't keep. They last until the page closes. */
  readonly #loose = new Map<string, ArrayBuffer>();

  /** Never fails. If storage is blocked, cars last until the page closes. */
  static async open(isValid: (spec: unknown) => boolean): Promise<CarStore> {
    const store = new CarStore();
    try {
      const request = indexedDB.open("outlap", 1);
      request.onupgradeneeded = () => {
        // Apart, so that listing the cars doesn't load every model.
        request.result.createObjectStore("cars", { keyPath: "id" });
        request.result.createObjectStore("models");
      };
      store.#base = await settled(request);
      const all = store.#base.transaction("cars").objectStore("cars").getAll();
      store.cars = (await settled(all)).filter((car) => isOwnCar(car, isValid));
    } catch (error) {
      console.warn("Cars can't be kept in this browser.", error);
    }
    return store;
  }

  /**
   * The file with this car's model. Undefined only if the browser has deleted
   * it. Throws if it can't be read now, which says nothing about whether it is
   * still there.
   */
  async model(id: string): Promise<ArrayBuffer | undefined> {
    const loose = this.#loose.get(id);
    if (loose || !this.#base) return loose;
    const models = this.#base.transaction("models").objectStore("models");
    return await settled(models.get(id));
  }

  /** Returns false if the browser refused to keep it. */
  async add(car: OwnCar, model: ArrayBuffer): Promise<boolean> {
    this.cars = [...this.cars.filter(({ id }) => id !== car.id), car];
    try {
      if (!this.#base) throw new Error("storage is blocked");
      const change = this.#base.transaction(["cars", "models"], "readwrite");
      change.objectStore("cars").put(car);
      change.objectStore("models").put(model, car.id);
      await finished(change);
      this.#loose.delete(car.id);
      // Asks the browser not to clear it out when space runs short.
      navigator.storage?.persist?.().catch(() => false);
      return true;
    } catch (error) {
      console.warn("The car wasn't kept.", error);
      this.#loose.set(car.id, model);
      return false;
    }
  }

  /** Keeps how a car is set up now. */
  async setUp(id: string, spec: CarSpec) {
    const car = this.cars.find((other) => other.id === id);
    if (!car) return;
    const next = { ...car, spec };
    this.cars = this.cars.map((other) => (other.id === id ? next : other));
    if (this.#loose.has(id)) return;
    await this.#write((change) => {
      const kept = change.objectStore("cars");
      const request = kept.get(id);
      // Another tab may have deleted it, and this mustn't bring half of it back.
      request.onsuccess = () => {
        if (request.result) kept.put(next);
      };
    });
  }

  async remove(id: string) {
    this.cars = this.cars.filter((other) => other.id !== id);
    this.#loose.delete(id);
    await this.#write((change) => {
      change.objectStore("cars").delete(id);
      change.objectStore("models").delete(id);
    });
  }

  async #write(use: (change: IDBTransaction) => void) {
    if (!this.#base) return;
    try {
      const change = this.#base.transaction(["cars", "models"], "readwrite");
      use(change);
      await finished(change);
    } catch (error) {
      console.warn("The change to this car wasn't kept.", error);
    }
  }
}
