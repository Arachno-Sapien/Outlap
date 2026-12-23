// The part of the Car page for choosing a body: the game's own, or one that the
// player has brought.
import type { Object3D } from "three";
import { readModel } from "./car.ts";
import { type CarStore, type OwnCar, sizedLike } from "./car-store.ts";
import type { Defaults } from "./draft.ts";
import type { Brought } from "./fitting.ts";
import { make } from "./make.ts";
import type { Store } from "./saved-list.ts";
import type { TrackScene } from "./scene.ts";
import type { CarSpec } from "./spec.ts";

const KEY = "outlap.body";

interface Options {
  root: HTMLElement;
  cars: CarStore;
  store: Store;
  scene: TrackScene;
  /** The model that comes with the game. A box car if there is none. */
  model: Object3D | undefined;
  /**
   * The recommended cars. They take on the size of the player's own car while
   * it is in use, so that a reset doesn't squash it.
   */
  defaults: Defaults;
  isValid(spec: unknown): boolean;
  current(): CarSpec;
  /** Called with the car to use from now on, after its body has changed. */
  onCar(spec: CarSpec): void;
  /** Goes through the steps for bringing a car. */
  fit(file: File): Promise<Brought | undefined>;
}

export type Bodies = Awaited<ReturnType<typeof mountBodies>>;

export async function mountBodies(options: Options) {
  const { root, cars, store, scene, model, defaults, isValid } = options;
  const usual = { ...defaults };
  /** The car in use, if it is the player's own. */
  let own: OwnCar | undefined;
  /** How the game's own car was set up when it was last used. */
  let stock = defaults.ev;
  let isFitting = false;
  /** Counts the choices, to tell when one has been overtaken by another. */
  let choices = 0;

  const list = make("fieldset", { className: "cards" });
  list.ariaLabel = "Body";
  const text = make("span", { role: "status" });
  const undo = make("button", { type: "button", textContent: "Undo" });
  const message = make("p", { className: "message" }, text, undo);
  const file = make("input", { type: "file", accept: ".glb,.gltf" });
  file.hidden = true;
  const button = (textContent: string, onClick: () => void) => {
    const element = make("button", { type: "button", textContent });
    element.addEventListener("click", onClick);
    return element;
  };
  const bring = button("Bring your own car", () => file.click());
  root.append(
    make("h3", { textContent: "Body" }),
    list,
    make("div", { className: "choices" }, bring),
    make("p", {
      className: "hint",
      textContent:
        "A GLB file from your CAD program or from Blender. It stays in this browser and is never uploaded.",
    }),
    file,
    message,
  );

  function say(what: string, onUndo?: () => void) {
    text.textContent = what;
    message.hidden = what === "";
    undo.hidden = !onUndo;
    undo.onclick = () => {
      say("");
      onUndo?.();
    };
  }

  function show() {
    const card = (
      name: string,
      about: string,
      isChosen: boolean,
      onChoose: () => void,
      ...more: HTMLElement[]
    ) => {
      const radio = make("input", {
        type: "radio",
        name: "body",
        checked: isChosen,
      });
      radio.addEventListener("change", onChoose);
      return make(
        "div",
        { className: "body" },
        make(
          "label",
          { className: "card" },
          radio,
          make("strong", { textContent: name }),
          make("small", { textContent: about }),
        ),
        ...more,
      );
    };
    list.replaceChildren(
      card("Outlap One", "The game's own car.", !own, () => choose()),
      ...cars.cars.map((car) => {
        const { wheelbase, mass } = car.made.chassis;
        const save = button("Save to file", () => download(car));
        const remove = button("Delete", () => forget(car));
        save.ariaLabel = `Save ${car.name} to a file`;
        remove.ariaLabel = `Delete ${car.name}`;
        return card(
          car.name,
          `Your own. Wheelbase ${wheelbase.toFixed(2)} m, ${mass.toFixed(0)} kg.`,
          own?.id === car.id,
          () => choose(car.id),
          make("div", { className: "choices" }, save, remove),
        );
      }),
    );
  }

  /** Remembers which car is in use for next time. */
  function remember() {
    try {
      store.setItem(KEY, JSON.stringify({ id: own?.id, stock }));
    } catch {
      // The browser won't store it, so the next visit starts with ours.
    }
  }

  /** Puts a body on, without changing how the car is set up. */
  function wear(car: OwnCar | undefined, body: Object3D | undefined) {
    own = car;
    scene.setModel(body);
    defaults.ev = car ? sizedLike(usual.ev, car) : usual.ev;
    defaults.cv = car ? sizedLike(usual.cv, car) : usual.cv;
    remember();
    show();
  }

  /** Changes to another car. Without an id, to the one that comes with the game. */
  async function choose(id?: string) {
    say("");
    choices += 1;
    const choice = choices;
    const car = cars.cars.find((other) => other.id === id);
    if (!own) stock = options.current();
    if (!car) {
      wear(undefined, model);
      options.onCar(stock);
      return;
    }
    const body = await open(car);
    // A big car can take longer to open than a smaller one chosen after it.
    if (choice !== choices) return;
    if (!body) return show();
    wear(car, body);
    options.onCar(car.spec);
  }

  async function open(car: OwnCar): Promise<Object3D | undefined> {
    try {
      const model = await cars.model(car.id);
      if (model) return await readModel(model);
    } catch (error) {
      // It may well open next time, so it stays where it is.
      console.warn("A saved car didn't open.", error);
      say(`${car.name} didn't open. Reload the page and try again.`);
      return undefined;
    }
    await cars.remove(car.id);
    say(
      `This browser has cleared ${car.name} from its storage. Bring it again from its file.`,
    );
    return undefined;
  }

  async function forget({ id }: OwnCar) {
    // As it is set up now, which can be later than when its card was made.
    const car = cars.cars.find((other) => other.id === id);
    if (!car) return show();
    const model = await cars.model(id).catch(() => undefined);
    const wasOwn = own?.id === car.id;
    if (wasOwn) await choose();
    await cars.remove(car.id);
    show();
    const undo = async () => {
      if (model) await cars.add(car, model);
      if (wasOwn) await choose(id);
      show();
    };
    // Without its model there is nothing to bring back.
    say(`Deleted ${car.name}.`, model && undo);
  }

  async function download(car: OwnCar) {
    const body = await open(car);
    if (!body) return show();
    // Written again, so that the file has the car as it is set up now.
    const { writeFile } = await import("./own-car.ts");
    const latest = cars.cars.find(({ id }) => id === car.id) ?? car;
    const contents = await writeFile(body, latest);
    const link = make("a", {
      href: URL.createObjectURL(
        new Blob([contents], { type: "model/gltf-binary" }),
      ),
      download: `${car.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "car"}.glb`,
    });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    say(
      `Saved ${car.name} to a file. Send it to a friend, or keep it as a backup.`,
    );
  }

  file.addEventListener("change", async () => {
    const chosen = file.files?.[0];
    // Lets the same file be chosen again after it has been put right.
    file.value = "";
    if (!chosen) return;
    say(`Opening ${chosen.name}. A big file can take a while.`);
    bring.disabled = true;
    isFitting = true;
    try {
      const brought = await options.fit(chosen);
      if (!brought) return say("");
      const id = crypto.randomUUID();
      const isKept = await cars.add({ id, ...brought.car }, brought.file);
      await choose(id);
      say(
        isKept
          ? `${brought.car.name} is ready to drive.`
          : `${brought.car.name} is ready to drive, but this browser won't keep it. Save it to a file before you close the page.`,
      );
    } catch (error) {
      const isKnown = error instanceof Error && error.name === "CarFileError";
      if (!isKnown) console.error(error);
      say(
        isKnown
          ? `${chosen.name} can't be used. ${error.message}`
          : `${chosen.name} didn't load. Reload the page and try again.`,
      );
    } finally {
      isFitting = false;
      bring.disabled = false;
    }
  });

  say("");
  // Picks up the car from the last visit.
  let last: { id?: unknown; stock?: unknown } | null = null;
  try {
    last = JSON.parse(store.getItem(KEY) ?? "null");
  } catch {
    // Storage is blocked, or holds something else.
  }
  if (isValid(last?.stock)) stock = last?.stock as CarSpec;
  const car = cars.cars.find(({ id }) => id === last?.id);
  const body = car && (await open(car));
  if (car && body) wear(car, body);
  else show();
  const isLost = last?.id !== undefined && !own;
  if (isLost) {
    remember();
    if (!car) {
      say("Your own car is no longer in this browser. Bring it from its file.");
    }
  }

  return {
    get isFitting() {
      return isFitting;
    },
    get isOwn() {
      return own !== undefined;
    },
    /**
     * How the car to start with is set up, if this knows better than what was
     * last in use. Another tab may have been set up since, with another car.
     */
    get start(): CarSpec | undefined {
      return isLost ? stock : own?.spec;
    },
    /** Changes to the game's own car, set up like this. Gives back an undo. */
    async useStock(spec: CarSpec): Promise<() => void> {
      const [before, id] = [options.current(), own?.id];
      if (id) await choose();
      const kept = stock;
      options.onCar(spec);
      return async () => {
        if (id) await choose(id);
        options.onCar(before);
        // Choosing a car took the set-up from the link for ours.
        stock = kept;
        remember();
      };
    },
    /** Keeps how the player's own car is set up. */
    keep(spec: CarSpec) {
      if (own) cars.setUp(own.id, spec);
    },
  };
}
