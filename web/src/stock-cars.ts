// The cars that come with the game.
import kartCv from "../../cars/kart-cv.json" with { type: "json" };
import kartEv from "../../cars/kart-ev.json" with { type: "json" };
import cv from "../../cars/reference-cv.json" with { type: "json" };
import ev from "../../cars/reference-ev.json" with { type: "json" };
import type { Defaults } from "./draft.ts";
import type { Look } from "./look.ts";
import type { CarSpec } from "./spec.ts";

type Kind = CarSpec["powertrain"]["type"];

export interface StockCar {
  id: string;
  name: string;
  about: string;
  /** Its model, in assets/cars. */
  file: string;
  /** Its colours, until the player picks others. */
  look: Look;
  /** The recommended set-ups. The first of `kinds` is the one it comes with. */
  usual: Defaults;
  /** What can be put in it. */
  kinds: Kind[];
}

const formula: Defaults = { ev: ev as CarSpec, cv: cv as CarSpec };
const kart: Defaults = { ev: kartEv as CarSpec, cv: kartCv as CarSpec };

const OUTLAP_ONE: StockCar = {
  id: "one",
  name: "Outlap One",
  about: "A Formula Student car, electric or with an engine.",
  file: "/cars/outlap-one.glb",
  look: { body: "#8f0a1f", stripes: "#f3f1ea", details: "#ffc21a" },
  usual: formula,
  kinds: ["ev", "cv"],
};
const ELECTRIC_KART: StockCar = {
  id: "electric-kart",
  name: "Electric kart",
  about: "Low, light and quick to turn, with two fans whirring behind you.",
  file: "/cars/kart-electric.glb",
  look: { body: "#f0ad00", stripes: "#17191c", details: "#f3f1ea" },
  usual: kart,
  kinds: ["ev"],
};
const SUPERKART: StockCar = {
  id: "superkart",
  name: "Superkart",
  about: "Two-stroke engines, full bodywork and a wing, for the big circuits.",
  file: "/cars/kart-super.glb",
  look: { body: "#1246b5", stripes: "#f3f1ea", details: "#ff6a13" },
  usual: kart,
  kinds: ["cv"],
};
export const STOCK_CARS = [OUTLAP_ONE, ELECTRIC_KART, SUPERKART];
export const FIRST_CAR = OUTLAP_ONE;

/** The recommended set-ups for a class of car. */
export const usualFor = (kind: CarSpec["class"]): Defaults =>
  kind === "kart" ? kart : formula;

/** Which of the game's cars a set-up was made for. */
export function stockFor({ class: kind, powertrain }: CarSpec): StockCar {
  if (kind !== "kart") return OUTLAP_ONE;
  return powertrain.type === "ev" ? ELECTRIC_KART : SUPERKART;
}
