// The page for choosing a track: circuits, events, then the player's own.
import { ConeFileError, readCones, trackFromCones } from "./cone-file.ts";
import { mountDesigner } from "./designer.ts";
import { make } from "./make.ts";
import { Minimap } from "./minimap.ts";
import {
  type ConeTrack,
  idOf,
  LONGEST_FILE,
  type OwnTrack,
  OwnTracks,
  toTrack,
} from "./own-tracks.ts";
import type { Store } from "./saved-list.ts";
import type { Track } from "./track.ts";

const ABOUT: Record<string, string> = {
  kari: "2.2 km near Coimbatore, India. Lap after lap.",
  meco: "A 1.1 km kart track in Bengaluru, India. Long straights and hairpins.",
  aruani:
    "A 900 m kart track in Bengaluru, India. Wide, with fourteen corners.",
  skidpad: "Two laps each way round a figure of eight.",
  acceleration: "75 m, flat out.",
  autocross: "456 m of cones, with a slalom and a hairpin.",
};

interface Options {
  store: Store;
  /** The tracks that come with the game. */
  events: Track[];
  /** The one the game starts on. */
  first: Track;
  /** The screen for drawing a track. */
  dialog: HTMLDialogElement;
  /** Called when the player goes to another track. */
  onPick(track: Track): void;
  /** Called before a dialog opens. */
  onLeave(): void;
  /** Something to put at the end, about the track that is chosen. */
  footer(chosen: () => OwnTrack | string): HTMLElement;
  /** Called when the player wants to drive a track straight away. */
  onRace(): void;
}

export function mountTracks(
  root: HTMLElement,
  { store, events, first, dialog, footer, onPick, onLeave, onRace }: Options,
) {
  const tracks = new OwnTracks(store);
  let driven = first.id;
  /** Set while the track being driven is one of the player's own. */
  let drivenName: string | undefined;
  /** Whether that is the one open in the designer. */
  let isEditingDriven = false;

  const button = (textContent: string, onClick: () => void) => {
    const element = make("button", { type: "button", textContent });
    element.addEventListener("click", onClick);
    return element;
  };
  /** A track as a button with its map on it. */
  const card = (track: Track, onClick: () => void) => {
    const map = new Minimap({ width: 200, height: 120 });
    map.setTrack(track);
    map.show();
    map.element.ariaHidden = "true";
    const element = button("", onClick);
    element.className = "track";
    element.append(
      map.element,
      make("strong", { textContent: track.name }),
      make("small", { textContent: ABOUT[track.id] ?? "" }),
    );
    return element;
  };
  const eventButtons = events.map((track) => ({
    id: track.id,
    isCircuit: track.circuit !== undefined,
    button: card(track, () => pick(track)),
  }));
  const inRow = (isCircuit: boolean) =>
    eventButtons
      .filter((event) => event.isCircuit === isCircuit)
      .map(({ button }) => button);
  const own = make("ul", { className: "cards own" });
  const none = make("p", {
    className: "hint",
    textContent:
      "None yet. Draw one, or load a CSV file of cone positions from a simulator.",
  });
  const message = make("p", { className: "message" });
  const text = make("span", { role: "status" });
  const undo = make("button", { type: "button", textContent: "Undo" });
  message.append(text, undo);
  const file = make("input", { type: "file", accept: ".csv,text/csv" });
  file.hidden = true;

  root.append(
    make("h3", { textContent: "Circuits" }),
    make("div", { className: "cards" }, ...inRow(true)),
    make("h3", { textContent: "Formula Student events" }),
    make("div", { className: "cards" }, ...inRow(false)),
    make("h3", { textContent: "Your tracks" }),
    none,
    own,
    make(
      "div",
      { className: "choices" },
      button("Draw a track", () => design()),
      button("Load cone file", () => file.click()),
    ),
    file,
    message,
  );

  const designer = mountDesigner(dialog, tracks, (name) => {
    driveOwn(name);
    onRace();
  });
  dialog.addEventListener("close", () => {
    // It can have been given another name.
    if (isEditingDriven) drivenName = designer.name;
    // Changes to the track being driven take effect, if it still works.
    const own = tracks.saved.find(({ name }) => name === drivenName);
    if (own && idOf(own) !== driven && toTrack(own)) driveOwn(own.name);
    else if (drivenName !== undefined && !own) pick(first);
    else show();
  });

  function say(what: string, onUndo?: () => void) {
    text.textContent = what;
    message.hidden = what === "";
    undo.hidden = !onUndo;
    undo.onclick = () => {
      onUndo?.();
      say("");
    };
  }

  function pick(track: Track, name?: string) {
    [driven, drivenName] = [track.id, name];
    say("");
    show();
    onPick(track);
  }

  function driveOwn(name: string) {
    const own = tracks.saved.find((track) => track.name === name);
    const track = own && toTrack(own);
    if (track) pick(track, name);
    // A drawing that isn't finished opens where it can be.
    else design(name);
  }

  function design(name?: string) {
    onLeave();
    say("");
    isEditingDriven = name !== undefined && name === drivenName;
    designer.open(name);
  }

  function show() {
    for (const { id, button } of eventButtons) {
      button.ariaPressed = String(id === driven);
    }
    own.replaceChildren(
      ...tracks.saved.map((track) => {
        const drawn = toTrack(track);
        const go = drawn
          ? card(drawn, () => driveOwn(track.name))
          : button(`${track.name}, not finished`, () => design(track.name));
        go.ariaPressed = String(idOf(track) === driven);
        const change =
          track.kind === "drawing"
            ? button("Edit", () => design(track.name))
            : button("Delete", () => remove(track));
        change.ariaLabel = `${change.textContent} ${track.name}`;
        return make("li", {}, go, change);
      }),
    );
    own.hidden = tracks.saved.length === 0;
    none.hidden = !own.hidden;
  }

  function remove(track: ConeTrack) {
    tracks.remove(track.name);
    if (track.name === drivenName) pick(first);
    else show();
    say(`Deleted ${track.name}.`, () => {
      tracks.save(track);
      show();
    });
  }

  file.addEventListener("change", async () => {
    const chosen = file.files?.[0];
    // Lets the same file be chosen again after it has been put right.
    file.value = "";
    if (!chosen) return;
    if (chosen.size > LONGEST_FILE) {
      say(`${chosen.name} is too big for a cone file.`);
      return;
    }
    try {
      const contents = await chosen.text();
      const name = tracks.freeName(
        chosen.name
          .replace(/\.csv$/i, "")
          .replaceAll("_", " ")
          .slice(0, 40),
      );
      trackFromCones(name, contents);
      const { cones, skipped } = readCones(contents);
      const isStored = tracks.save({ kind: "cones", name, text: contents });
      driveOwn(name);
      say(
        [
          `Loaded ${name}, with ${cones.length} cones.`,
          skipped.length > 0
            ? `Lines that aren't cones were left out: ${skipped.slice(0, 5).join(", ")}.`
            : "",
          isStored
            ? ""
            : "This browser is blocking storage, so it will be lost when you close the page.",
        ].join(" "),
      );
    } catch (error) {
      if (!(error instanceof ConeFileError)) throw error;
      say(`${chosen.name} can't be used. ${error.message}`);
    }
  });

  /** The player's own track, or the id of one of the game's. */
  const chosen = () =>
    tracks.saved.find(({ name }) => name === drivenName) ?? driven;
  root.append(footer(chosen));

  say("");
  show();
  return {
    chosen,
    /** Goes to a track, adding it to the player's own if it isn't there yet. */
    take(track: OwnTrack | string) {
      if (typeof track === "string") {
        pick(events.find(({ id }) => id === track) ?? first);
        return;
      }
      const same = tracks.saved.find((own) => idOf(own) === idOf(track));
      const name = same?.name ?? tracks.freeName(track.name || "Track");
      if (!same) tracks.save({ ...track, name });
      driveOwn(name);
    },
  };
}
