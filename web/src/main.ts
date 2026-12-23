import cv from "../../cars/reference-cv.json" with { type: "json" };
import ev from "../../cars/reference-ev.json" with { type: "json" };
import { BestTimes } from "./best-times.ts";
import { loadModel } from "./car.ts";
import { Game } from "./game.ts";
import { mountGraphics, Pace } from "./graphics.ts";
import { make } from "./make.ts";
import { Minimap } from "./minimap.ts";
import { Dash, Panel } from "./panel.ts";
import { Panels } from "./panels.ts";
import { RunPanel } from "./run-panel.ts";
import type { Store } from "./saved-list.ts";
import { TrackScene } from "./scene.ts";
import { mountSettings } from "./settings.ts";
import { Setups } from "./setups.ts";
import { mountSound } from "./sound.ts";
import type { CarSpec, SpecError } from "./spec.ts";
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

try {
  const [model] = await Promise.all([
    // A box car drives just as well, so a missing model is no reason to stop.
    loadModel("/cars/outlap-one.glb").catch((error: unknown) => {
      console.warn("Driving a box car, because the model didn't load.", error);
      return undefined;
    }),
    init(),
  ]);
  const scene = new TrackScene(find<HTMLCanvasElement>("view"), model);

  const defaults = { ev: ev as CarSpec, cv: cv as CarSpec };
  const check = (spec: unknown): SpecError | undefined => {
    const error = checkSpec(JSON.stringify(spec));
    return error === undefined ? undefined : JSON.parse(error);
  };
  // Reading `localStorage` itself can throw when the browser blocks it.
  const store: Store = {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
  };
  const setups = new Setups(
    store,
    defaults.ev,
    (spec) => check(spec) === undefined,
  );

  const dialog = find<HTMLDialogElement>("settings");
  const settings = mountSettings(dialog, { setups, defaults, check });

  const wheelDialog = find<HTMLDialogElement>("wheel");
  const designer = find<HTMLDialogElement>("designer");

  const panels = new Panels(find("panels"), find("bar"), store);
  const holder = (tag: "div" | "fieldset" = "div") => make(tag);
  const [timer, dash, telemetry] = [holder(), holder(), holder()];
  const tracks = Object.assign(holder("fieldset"), { id: "tracks" });
  tracks.ariaLabel = "Track";
  const map = new Minimap();
  const help = holder();
  help.append(find<HTMLTemplateElement>("controls").content.cloneNode(true));

  let driven = setups.current;
  const pace = new Pace(() => graphics.use("light"));
  const sound = mountSound(store);
  const game = new Game(
    driven,
    KARI,
    scene,
    {
      telemetry: new Panel(telemetry, peakSlip()),
      dash: new Dash(dash),
      run: new RunPanel(timer, new BestTimes(store)),
      map,
      sound,
      onFrame: (speed, seconds) => {
        panels.update(speed, seconds);
        pace.see(seconds);
      },
    },
    () => dialog.open || wheelDialog.open || designer.open,
  );

  mountTracks(tracks, {
    store,
    events: TRACKS,
    first: KARI,
    dialog: designer,
    onPick: (track) => game.setTrack(track),
    onLeave: () => game.letGo(),
  });

  const action = (textContent: string, onClick: () => void) => {
    const button = make("button", { type: "button", textContent });
    button.addEventListener("click", onClick);
    return button;
  };
  const graphics = mountGraphics(store, (choice) => {
    scene.setGraphics(choice);
    pace.forget();
  });
  help.append(
    sound.element,
    graphics.element,
    make(
      "div",
      { className: "choices" },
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
  panels.add("tracks", "Tracks", tracks, at(0, 0, isWide));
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
  panels.add("controls", "Controls", help, at(1, 1, isWide));
  addEventListener("keydown", (event) => {
    const isTyping = event.target instanceof HTMLInputElement;
    const isBusy = dialog.open || wheelDialog.open || designer.open;
    if (event.repeat || isTyping || isBusy) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === "KeyH") panels.toggleAll();
    if (event.code === "KeyM") sound.toggle();
  });

  const wheel = loadWheel(store);
  game.setWheel(wheel);
  const wheelSetup = mountWheelSetup(wheelDialog, wheel, (setup) => {
    game.setWheel(setup);
    return saveWheel(store, setup);
  });
  find("open-settings").addEventListener("click", () => {
    game.letGo();
    dialog.showModal();
  });
  find("leave-settings").addEventListener("submit", (event) => {
    if (!settings.isReady()) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    settings.discard();
    // Carry on from the same place unless the car itself has changed.
    const nameless = (spec: CarSpec) => JSON.stringify({ ...spec, name: "" });
    if (nameless(setups.current) !== nameless(driven)) {
      driven = setups.current;
      game.setCar(driven);
    }
  });
  loading.remove();
  find("top").hidden = false;
  find("panels").hidden = false;
} catch (error) {
  loading.textContent =
    "Outlap could not start. It needs WebGL and WebAssembly, so try a newer browser, or turn on hardware acceleration in this one.";
  throw error;
}
