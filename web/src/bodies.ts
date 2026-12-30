// The part of the Car page for choosing a body: the game's own, or one that the
// player has brought.
import type { Object3D } from "three";
import { loadModel, readModel } from "./car.ts";
import { type CarStore, type OwnCar, sizedLike } from "./car-store.ts";
import type { Defaults } from "./draft.ts";
import type { Brought } from "./fitting.ts";
import { make } from "./make.ts";
import type { Store } from "./saved-list.ts";
import type { TrackScene } from "./scene.ts";
import type { CarSpec } from "./spec.ts";
import {
  FIRST_CAR,
  STOCK_CARS,
  type StockCar,
  stockFor,
  usualFor,
} from "./stock-cars.ts";

const KEY = "outlap.body";

interface Options {
  root: HTMLElement;
  cars: CarStore;
  store: Store;
  scene: TrackScene;
  /** The model of the first of the game's cars. A box car if there is none. */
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
  /** Called when one of the game's cars is put on, for its colours. */
  onStock(car: StockCar): void;
  /** Goes through the steps for bringing a car. */
  fit(file: File): Promise<Brought | undefined>;
}

export type Bodies = Awaited<ReturnType<typeof mountBodies>>;

export async function mountBodies(options: Options) {
  const { root, cars, store, scene, model, defaults, isValid } = options;
  /** The car in use, if it is the player's own. */
  let own: OwnCar | undefined;
  /** The one of the game's cars that is in use, or was before that. */
  let stock = FIRST_CAR;
  /**
   * The id of the car that the set-up in use was made for, if that is another
   * one. That is so for a moment, when a saved set-up has just been loaded.
   */
  let meantFor: string | undefined;
  /** How each of the game's cars was set up when it was last used. */
  const setUps = new Map<string, CarSpec>();
  const setUpOf = (car: StockCar) =>
    setUps.get(car.id) ?? car.usual[car.kinds[0] ?? "ev"];
  /** Models are only fetched when they are first wanted. */
  const models = new Map<string, Promise<Object3D | undefined>>([
    [FIRST_CAR.id, Promise.resolve(model)],
  ]);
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
      ...STOCK_CARS.map((car) =>
        card(car.name, car.about, !own && car === stock, () => choose(car.id)),
      ),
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
      const set = Object.fromEntries(setUps);
      store.setItem(
        KEY,
        JSON.stringify({ id: own?.id, stock: stock.id, setUps: set }),
      );
    } catch {
      // The browser won't store it, so the next visit starts with ours.
    }
  }

  /** Puts a body on, without changing how the car is set up. */
  function wear(car: OwnCar | StockCar, body: Object3D | undefined) {
    if ("made" in car) own = car;
    else [own, stock] = [undefined, car];
    meantFor = undefined;
    scene.setModel(body);
    const usual = own ? usualFor(own.made.class) : stock.usual;
    defaults.ev = own ? sizedLike(usual.ev, own) : usual.ev;
    defaults.cv = own ? sizedLike(usual.cv, own) : usual.cv;
    show();
  }

  /** The one of the game's cars that the set-up in use was made for. */
  const wantedBy = (spec: CarSpec) => stockFor(spec, meantFor ?? stock.id);

  /** Remembers a set-up with the car it was made for. */
  function fileAway(spec: CarSpec) {
    setUps.set(wantedBy(spec).id, spec);
  }

  /** Changes to another car, by its id. False if that didn't work. */
  async function choose(id: string): Promise<boolean> {
    say("");
    choices += 1;
    const choice = choices;
    const ours = STOCK_CARS.find((other) => other.id === id);
    const car = ours ?? cars.cars.find((other) => other.id === id);
    const body = car && (await ("made" in car ? open(car) : fetchModel(car)));
    // A big car can take longer to open than a smaller one chosen after it.
    if (choice !== choices) return false;
    // Without its model the first car is a box, which drives just as well.
    if (!car || (!body && car !== FIRST_CAR)) {
      show();
      return false;
    }
    if (!own) fileAway(options.current());
    wear(car, body);
    remember();
    if (ours) options.onStock(ours);
    options.onCar("made" in car ? car.spec : setUpOf(car));
    return true;
  }

  /**
   * Changes to the one of the game's cars that this set-up was made for. `made`
   * is its id, if that is known. Otherwise the car in use stays, if it is of the
   * right kind. Gives back an undo, or nothing if that car didn't load.
   */
  async function useStock(
    spec: CarSpec,
    made = own ? undefined : stock.id,
  ): Promise<(() => Promise<void>) | undefined> {
    const [before, id] = [options.current(), own?.id ?? stock.id];
    const wanted = stockFor(spec, made);
    const kept = setUps.get(wanted.id);
    if (!(await choose(wanted.id))) return undefined;
    const replaced = options.current();
    options.onCar(spec);
    return async () => {
      options.onCar(replaced);
      await choose(id);
      options.onCar(before);
      if (wanted.id !== id && kept) setUps.set(wanted.id, kept);
      remember();
    };
  }

  async function fetchModel(car: StockCar): Promise<Object3D | undefined> {
    const fetched = models.get(car.id) ?? loadModel(car.file);
    models.set(car.id, fetched);
    try {
      return await fetched;
    } catch (error) {
      console.warn("A car didn't load.", error);
      models.delete(car.id);
      say(`${car.name} didn't load. Check your connection and try again.`);
      return undefined;
    }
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
    // The first car is always there, whatever the connection does.
    if (wasOwn && !(await choose(stock.id))) await choose(FIRST_CAR.id);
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
  let last: { id?: unknown; stock?: unknown; setUps?: unknown } | null = null;
  try {
    last = JSON.parse(store.getItem(KEY) ?? "null");
  } catch {
    // Storage is blocked, or holds something else.
  }
  for (const [id, spec] of Object.entries(last?.setUps ?? {})) {
    if (isValid(spec) && stockFor(spec as CarSpec, id).id === id) {
      setUps.set(id, spec as CarSpec);
    }
  }
  stock = STOCK_CARS.find(({ id }) => id === last?.stock) ?? FIRST_CAR;
  const car = cars.cars.find(({ id }) => id === last?.id);
  const body = car && (await open(car));
  const isLost = last?.id !== undefined && !body;
  if (car && body) {
    wear(car, body);
  } else if (stock !== FIRST_CAR) {
    const fetched = await fetchModel(stock);
    // Offline, perhaps. The first car is always there, and this one is still
    // the one to come back to next time.
    if (fetched) wear(stock, fetched);
    else wear(FIRST_CAR, model);
  } else {
    show();
  }
  if (isLost && !cars.cars.some(({ id }) => id === last?.id)) {
    remember();
    if (!car) {
      say("Your own car is no longer in this browser. Bring it from its file.");
    }
  }

  return {
    get isFitting() {
      return isFitting;
    },
    /** The one of the game's cars in use. Undefined for the player's own. */
    get stock(): StockCar | undefined {
      return own ? undefined : stock;
    },
    /** What can be put in the car in use. */
    get kinds(): StockCar["kinds"] {
      if (!own) return stock.kinds;
      return own.made.class === "road" ? ["cv"] : ["ev", "cv"];
    },
    /**
     * How the car to start with is set up, if this knows better than what was
     * last in use. Another tab may have been set up since, with another car.
     */
    get start(): CarSpec | undefined {
      if (own) return own.spec;
      const isOther = isLost || wantedBy(options.current()) !== stock;
      return isOther ? setUpOf(stock) : setUps.get(stock.id);
    },
    useStock,
    /**
     * Puts on the body that the set-up in use was made for, if another is on.
     * A set-up saved with one of the game's cars can be loaded in any of them.
     */
    async follow() {
      const spec = options.current();
      const wanted = wantedBy(spec);
      if (own || wanted === stock) return;
      if (await useStock(spec, wanted.id)) {
        say(`Changed to ${wanted.name}, the car ${spec.name} was made for.`);
      } else {
        options.onCar(setUpOf(stock));
      }
    },
    /**
     * Keeps how the car in use is set up. `made` is the id of the car it was made
     * for, if that is another one.
     */
    keep(spec: CarSpec, made?: string) {
      if (own) {
        cars.setUp(own.id, spec);
        return;
      }
      meantFor = made;
      // One for another car can still be undone, which must leave that car as it
      // was. `choose` files it once that car is really put on.
      if (wantedBy(spec) === stock) fileAway(spec);
      remember();
    },
  };
}
