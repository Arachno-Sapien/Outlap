// The cars that come with the game.
import kartCv from "../../cars/kart-cv.json" with { type: "json" };
import kartEv from "../../cars/kart-ev.json" with { type: "json" };
import cv from "../../cars/reference-cv.json" with { type: "json" };
import ev from "../../cars/reference-ev.json" with { type: "json" };
import bulwark from "../../cars/road-bulwark.json" with { type: "json" };
import perigee from "../../cars/road-perigee.json" with { type: "json" };
import tarn from "../../cars/road-tarn.json" with { type: "json" };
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
/**
 * Road cars only come with an engine. Nothing offers a motor for one, so anyone
 * who asks for the electric one gets the only one there is.
 */
const engineOnly = (cv: CarSpec): Defaults => ({ ev: cv, cv });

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
const TARN: StockCar = {
  id: "tarn",
  name: "Tarn",
  about: "A light roadster with a turbocharged engine behind the seats.",
  file: "/cars/road-tarn.glb",
  look: { body: "#d9472b", stripes: "#f3ead6", details: "#20242a" },
  usual: engineOnly(tarn as CarSpec),
  kinds: ["cv"],
};
const BULWARK: StockCar = {
  id: "bulwark",
  name: "Bulwark GT",
  about: "Built to race, with a V8 in front, wide arches and a big wing.",
  file: "/cars/road-bulwark.glb",
  look: { body: "#1f4a37", stripes: "#efe6cf", details: "#ff7a1a" },
  usual: engineOnly(bulwark as CarSpec),
  kinds: ["cv"],
};
const PERIGEE: StockCar = {
  id: "perigee",
  name: "Perigee",
  about: "Low and wide, with a howling V10 in the middle. The fastest here.",
  file: "/cars/road-perigee.glb",
  look: { body: "#0b6b74", stripes: "#15181c", details: "#ff9a5c" },
  usual: engineOnly(perigee as CarSpec),
  kinds: ["cv"],
};
export const STOCK_CARS = [
  OUTLAP_ONE,
  ELECTRIC_KART,
  SUPERKART,
  TARN,
  BULWARK,
  PERIGEE,
];
export const FIRST_CAR = OUTLAP_ONE;

/**
 * The recommended set-ups for a class of car. A player's own road car starts from
 * the Tarn, because it is the least like a racing car.
 */
export const usualFor = (kind: CarSpec["class"]): Defaults =>
  ({ formula, kart, road: TARN.usual })[kind];

/**
 * Which of the game's cars a set-up was made for. `likely` is the id of the one
 * that it is said to be for, or that is in use. That is right unless it is
 * another kind of car, because a player can change every value there is.
 */
export function stockFor(spec: CarSpec, likely?: string): StockCar {
  const possible = STOCK_CARS.filter(
    ({ usual, kinds }) =>
      usual.cv.class === spec.class &&
      // The two karts are told apart by what drives them.
      (spec.class !== "kart" || kinds.includes(spec.powertrain.type)),
  );
  // With nothing else to go by, it is the one nearest in size and weight.
  const difference = ({ usual }: StockCar) =>
    (["wheelbase", "track_front", "track_rear", "mass"] as const).reduce(
      (sum, name) =>
        sum + Math.abs(Math.log(spec.chassis[name] / usual.cv.chassis[name])),
      0,
    );
  const [nearest = FIRST_CAR] = possible.toSorted(
    (a, b) => difference(a) - difference(b),
  );
  return possible.find(({ id }) => id === likely) ?? nearest;
}
