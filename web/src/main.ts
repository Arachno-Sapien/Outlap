import { BestTimes } from "./best-times.ts";
import { Bindings } from "./bindings.ts";
import { mountBodies } from "./bodies.ts";
import { loadModel } from "./car.ts";
import { CarStore } from "./car-store.ts";
import { explainControls, mountControlsPage } from "./controls-page.ts";
import { engineIn, engineLike, motorIn } from "./engines.ts";
import { Game } from "./game.ts";
import { mountGarage } from "./garage.ts";
import { mountGraphics, Pace } from "./graphics.ts";
import { loadLook, saveLook } from "./look.ts";
import { make } from "./make.ts";
import { Minimap } from "./minimap.ts";
import { mountPages } from "./pages.ts";
import { Dash, Panel } from "./panel.ts";
import { Panels } from "./panels.ts";
import { DownloadError, retry } from "./retry.ts";
import { RunPanel } from "./run-panel.ts";
import type { Store } from "./saved-list.ts";
import { TrackScene } from "./scene.ts";
import { mountSettings } from "./settings.ts";
import { Setups } from "./setups.ts";
import { linkButton, mountReceived } from "./sharing.ts";
import { mountShowroom } from "./showroom.ts";
import { mountSound } from "./sound.ts";
import type { CarSpec, SpecError } from "./spec.ts";
import { FIRST_CAR, usualFor } from "./stock-cars.ts";
import { mountSwitch } from "./switch.ts";
import { mountTouch } from "./touch.ts";
import { mountTracks } from "./track-picker.ts";
import { KARI, TRACKS } from "./tracks.ts";
import init, { checkSpec, peakSlip } from "./wasm/outlap_wasm.js";
import { loadWheel, saveWheel } from "./wheel.ts";
import { mountWheelSetup } from "./wheel-setup.ts";

function find<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`index.html has no #${id}`);
  return element as T;
}

const loading = find("loading");

/** Downloads the physics. An old browser can't run it, however often it tries. */
function startPhysics() {
  if (typeof WebAssembly === "undefined") throw new Error("no WebAssembly");
  return retry(() => init());
}

try {
  const [model] = await Promise.all([
    // A box car drives just as well, so a missing model is no reason to stop.
    loadModel(FIRST_CAR.file).catch((error: unknown) => {
      console.warn("Driving a box car, because the model didn't load.", error);
      return undefined;
    }),
    startPhysics(),
  ]);
  const scene = new TrackScene(find<HTMLCanvasElement>("view"), model);

  // These follow the car in use, so they are changed and not replaced.
  const defaults = { ...FIRST_CAR.usual };
  const check = (spec: unknown): SpecError | undefined => {
    // Nothing at all has no JSON, and isn't a car either.
    const error = checkSpec(JSON.stringify(spec) ?? "null");
    return error === undefined ? undefined : JSON.parse(error);
  };
  // Reading `localStorage` itself can throw when the browser blocks it.
  const store: Store = {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
  };
  const isValid = (spec: unknown) => check(spec) === undefined;
  const setups = new Setups(store, defaults.ev, isValid);

  const dialog = find<HTMLDialogElement>("settings");

  const wheelDialog = find<HTMLDialogElement>("wheel");
  const designer = find<HTMLDialogElement>("designer");
  const controlsDialog = find<HTMLDialogElement>("change-controls");
  const bindings = new Bindings(store);

  const isBusy = () =>
    dialog.open ||
    wheelDialog.open ||
    designer.open ||
    controlsDialog.open ||
    bodies.isFitting;

  const showroom = mountShowroom(scene, find("view"));
  const bodies = await mountBodies({
    root: find("bodies"),
    cars: await CarStore.open(isValid),
    store,
    scene,
    model,
    defaults,
    isValid,
    current: () => setups.current,
    onCar: (spec) => {
      setups.setCurrent(spec);
      drive(spec, true);
      garage.refresh();
    },
    onStock: ({ id, look }) => garage.paint(loadLook(store, id, look)),
    fit: async (file) => {
      const page = find("page-car");
      const { bringCar } = await import("./fitting.ts");
      try {
        return await bringCar(file, {
          root: find("fitting"),
          view: find("view"),
          scene,
          usualFor: (kind) => usualFor(kind)[setups.current.powertrain.type],
          check,
          onReady: () => {
            page.classList.add("fitting");
            page.scrollTop = 0;
            showroom.hold(true);
          },
        });
      } finally {
        page.classList.remove("fitting");
        showroom.hold(false);
      }
    },
  });
  if (bodies.start) setups.setCurrent(bodies.start);
  setups.onChange = (spec, car) => bodies.keep(spec, car);
  setups.carInUse = () => bodies.stock?.id;
  const kinds = () => bodies.kinds;
  const settings = mountSettings(dialog, {
    setups,
    defaults,
    check,
    kinds,
    isStock: () => bodies.stock !== undefined,
  });
  const { id: carId, look: usualLook } = bodies.stock ?? FIRST_CAR;
  const look = loadLook(store, carId, usualLook);
  if (bodies.stock) scene.setLook(look);
  const pages = mountPages(find, {
    canLeave: () => !isBusy(),
    onOpen: (page) => {
      if (page === "car") garage.refresh();
      if (page === "race") game.reset();
      else game.letGo();
    },
  });

  const name = find<HTMLInputElement>("driver");
  const NAME = "outlap.name";
  try {
    name.value = (store.getItem(NAME) ?? "").slice(0, 20);
  } catch {
    // Storage is blocked, so the name has to be typed again.
  }
  name.addEventListener("input", () => {
    try {
      store.setItem(NAME, name.value.trim());
    } catch {
      // The browser won't store it, so it lasts until the page closes.
    }
  });
  name.addEventListener("keydown", (event) => {
    if (event.key === "Enter") pages.go("car");
  });

  const panels = new Panels(find("panels"), find("bar"), store);
  const [timer, dash, telemetry] = [make("div"), make("div"), make("div")];
  const map = new Minimap();
  const help = make("div");
  const keys = make("dl");
  help.append(keys);
  let driven = setups.current;
  const explain = () => explainControls(keys, bindings, driven);
  bindings.onChange = explain;

  const drive = (spec: CarSpec, hasNewBody = false) => {
    // The name counts too, because best times are kept with it.
    if (!hasNewBody && JSON.stringify(spec) === JSON.stringify(driven)) return;
    driven = spec;
    game.setCar(spec);
    suit(spec);
  };
  /** Makes the page and the sound fit the car. */
  const suit = (spec: CarSpec) => {
    const { gear_ratios = [1], reverse_ratio } = spec.powertrain;
    const hasGears = gear_ratios.length > 1 || reverse_ratio !== undefined;
    document.body.classList.toggle("has-gears", hasGears);
    document.body.classList.toggle("has-nitro", spec.nitro !== undefined);
    explain();
    sound.tune({
      // One that was altered still sounds like the one it was made from.
      cylinders: engineLike(spec)?.cylinders,
      motors: motorIn(spec)?.count,
    });
  };
  const pace = new Pace(() => graphics.ease());
  const sound = mountSound(store);
  const game = new Game(
    driven,
    KARI,
    scene,
    {
      telemetry: new Panel(telemetry, peakSlip()),
      dash: new Dash(dash),
      run: new RunPanel(
        timer,
        new BestTimes(store),
        () => name.value.trim() || "Driver",
      ),
      map,
      sound,
      onShow: (seconds) => {
        if (pages.open === "race") return false;
        showroom.draw(seconds);
        return true;
      },
      onView: () => seat.toggle(),
      onGearbox: () => gearbox.toggle(),
      onFrame: (speed, seconds) => {
        panels.update(speed, seconds);
        pace.see(seconds);
      },
    },
    bindings,
    () => pages.open !== "race" || isBusy(),
  );

  suit(driven);
  const garage = mountGarage(find("garage"), {
    defaults,
    look,
    current: () => setups.current,
    check,
    onCar: (spec) => {
      setups.setCurrent(spec);
      drive(spec);
    },
    onLook: (next) => {
      scene.setLook(next);
      if (bodies.stock) saveLook(store, bodies.stock.id, next);
    },
    onSettings: () => {
      // The engine may have been changed on the page since it was last open.
      settings.discard();
      dialog.showModal();
    },
    usualLook: () => bodies.stock?.look,
    kinds,
    link: linkButton("Copy a link to this set-up", () => ({
      shared: {
        spec: setups.current,
        look: garage.look,
        car: bodies.stock?.id,
      },
      said: !bodies.stock
        ? "It has the set-up, but not your 3D model. To share that, save it to a file and send it."
        : "It has the set-up and the colours.",
    })),
  });
  find("leave-race").addEventListener("click", () => pages.go("track"));

  const tracks = mountTracks(find("tracks"), {
    store,
    events: TRACKS,
    first: KARI,
    dialog: designer,
    onPick: (track) => game.setTrack(track),
    onLeave: () => game.letGo(),
    onRace: () => pages.go("race"),
    footer: (chosen) =>
      linkButton("Copy a link to this track and car", () => ({
        shared: {
          spec: setups.current,
          look: garage.look,
          car: bodies.stock?.id,
          track: chosen(),
        },
        said: "It has the track, the set-up and the colours.",
      })),
  });

  const action = (textContent: string, onClick: () => void) => {
    const button = make("button", { type: "button", textContent });
    button.addEventListener("click", onClick);
    return button;
  };
  const graphics = mountGraphics(
    store,
    (choice) => {
      scene.setGraphics(choice);
      pace.forget();
    },
    () => scene.isStrong(),
  );
  const gearbox = mountSwitch({
    store,
    key: "outlap.gearbox",
    text: "Automatic gears",
    title: "The car changes gear by itself",
    usual: true,
    onChange: (isOn) => {
      game.isAutomatic = isOn;
    },
  });
  help.append(
    make("div", { className: "choices" }, gearbox.element),
    sound.element,
    graphics.element,
    make(
      "div",
      { className: "choices" },
      action("Change controls", () => {
        game.letGo();
        controlsPage.open();
      }),
      action("Steering wheel", () => {
        game.letGo();
        wheelSetup.open();
      }),
      action("Reset menus", () => panels.reset()),
    ),
  );

  const isWide = innerWidth >= 700;
  const at = (x: number, y: number, shown = true, pinned = false) => ({
    shown,
    pinned,
    x,
    y,
  });
  panels.add("timer", "Timer", timer, at(0.5, 0, true, true));
  // On a phone it would cover the speed.
  panels.add(
    "map",
    "Map",
    map.element,
    at(isWide ? 0 : 1, isWide ? 1 : 0.4, true, true),
  );
  panels.add("dash", "Speed", dash, at(0.5, 1, true, true));
  panels.add("telemetry", "Telemetry", telemetry, at(1, 0, false));
  const hasMouse = !matchMedia("(pointer: coarse)").matches;
  panels.add("controls", "Controls", help, at(1, 1, isWide && hasMouse));

  mountTouch(find("touch"), {
    held: game.touched,
    reset: () => game.reset(),
    shift: (by) => game.shift(by),
    isAutomatic: () => game.isAutomatic,
  });
  let isTouch = false;
  let isInside = false;
  let isSwapped = false;
  let isQuiet = false;
  /** Keeps the panels off the thumbs, the road and the steering wheel. */
  const arrange = () => {
    // From the driver's seat the speed is at the top too. In a narrow window the
    // timer makes room for it, and in a very narrow one it goes underneath.
    const isTight = !isTouch && isInside && innerWidth < 900;
    const below = isTight && innerWidth < 600 ? (isQuiet ? 0.12 : 0.27) : 0;
    panels.place("timer", isTight ? 0 : 0.5, 0);
    if (isTouch) {
      // Upright there is only room for them below the timer, which shrinks once
      // the car is moving.
      const isTall = innerHeight > innerWidth;
      const down = isTall ? (isQuiet ? 0.13 : 0.45) : 0;
      // The gears reach higher than the steering, so the smaller one goes there.
      panels.place("dash", isSwapped ? 1 : 0, down);
      panels.place("map", isSwapped ? 0 : 1, down);
      panels.place("controls", 0.5, 0.3);
    } else {
      panels.place("dash", isInside ? 1 : 0.5, isInside ? below : 1);
      panels.place("map", isWide ? 0 : 1, isWide ? 1 : below > 0 ? 0.5 : 0.4);
      panels.place("controls", 1, 1);
    }
  };
  addEventListener("resize", arrange);
  panels.onQuiet = (is) => {
    isQuiet = is;
    arrange();
  };
  const seat = mountSwitch({
    store,
    key: "outlap.driver-view",
    text: "Driver's view",
    title: "See the race from the driver's seat",
    usual: false,
    onChange: (isOn) => {
      isInside = isOn;
      scene.view = isOn ? "driver" : "chase";
      document.body.classList.toggle("inside", isOn);
      arrange();
    },
  });
  panels.addButton(seat.element);
  const touchChoices: HTMLElement[] = [];
  // Without a touch screen nobody could press two of them at once.
  if (matchMedia("(any-pointer: coarse)").matches) {
    const buttons = mountSwitch({
      store,
      key: "outlap.touch",
      text: "Buttons",
      title: "Buttons on the screen to drive with",
      // A laptop that also has a touch screen starts without them.
      usual: !hasMouse,
      onChange: (isOn) => {
        isTouch = isOn;
        document.body.classList.toggle("touch", isOn);
        game.letGo();
        arrange();
      },
    });
    panels.addButton(buttons.element);
    const choice = (
      key: string,
      text: string,
      title: string,
      onChange: (isOn: boolean) => void,
    ) =>
      mountSwitch({ store, key, text, title, usual: false, onChange }).element;
    const pads = find("touch").classList;
    touchChoices.push(
      choice("outlap.swapped", "Swap sides", "Pedals on the right", (isOn) => {
        isSwapped = isOn;
        pads.toggle("swapped", isOn);
        arrange();
      }),
      choice("outlap.big", "Bigger buttons", "For big hands", (isOn) => {
        pads.toggle("big", isOn);
      }),
    );
  }
  addEventListener("keydown", (event) => {
    const isTyping = event.target instanceof HTMLInputElement;
    if (event.repeat || isTyping || isBusy()) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const wanted = bindings.actionOf(event.code);
    if (wanted === "menus" && pages.open === "race") panels.toggleAll();
    if (wanted === "view" && pages.open === "race") seat.toggle();
    if (wanted === "gearbox" && pages.open === "race") gearbox.toggle();
    if (wanted === "sound") sound.toggle();
  });

  const wheel = loadWheel(store);
  game.setWheel(wheel);
  const wheelSetup = mountWheelSetup(wheelDialog, wheel, (setup) => {
    game.setWheel(setup);
    return saveWheel(store, setup);
  });
  const controlsPage = mountControlsPage(controlsDialog, {
    bindings,
    touch: touchChoices,
    onWheel: () => wheelSetup.open(),
  });
  find("leave-settings").addEventListener("submit", (event) => {
    if (!settings.isReady()) event.preventDefault();
  });
  dialog.addEventListener("close", async () => {
    settings.discard();
    await bodies.follow();
    drive(setups.current);
    garage.refresh();
  });
  await mountReceived({
    root: find("received"),
    isValid,
    describe: ({ spec, track }) => {
      const drive = (motorIn(spec) ?? engineIn(spec))?.name;
      const what = {
        formula: "A set-up",
        kart: "A kart",
        road: "A road car",
      }[spec.class];
      const own = typeof track === "object";
      const name = own
        ? track.name
        : TRACKS.find(({ id }) => id === track)?.name;
      return [
        `${what}: ${spec.name}, ${drive ? drive.charAt(0).toLowerCase() + drive.slice(1) : "tuned by a player"}, ${spec.chassis.mass.toFixed(0)} kg`,
        ...(name ? [`A track: ${name}${own ? ", made by a player" : ""}`] : []),
      ];
    },
    onTake: async ({ spec, look, car: made, track }) => {
      const before = tracks.chosen();
      const undoCar = await bodies.useStock(spec, made);
      if (!undoCar) return undefined;
      // Undoing puts the colours back on the car that they were taken from.
      const [car, colours] = [bodies.stock?.id ?? "", garage.look];
      garage.paint(look);
      if (track) tracks.take(track);
      return async () => {
        saveLook(store, car, colours);
        await undoCar();
        tracks.take(before);
      };
    },
  });
  pages.start();
  loading.remove();
} catch (error) {
  // The page itself has the words for this, for when not even this code came.
  if (error instanceof DownloadError) {
    document.documentElement.dataset.dropped = "";
    throw error;
  }
  loading.textContent =
    "Outlap could not start. It needs WebGL and WebAssembly, so try a newer browser, or turn on hardware acceleration in this one.";
  throw error;
}
