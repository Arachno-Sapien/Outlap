// The page for choosing a car: what drives it, how it looks and how it is set up.
import {
  ENGINES,
  type Engine,
  engineIn,
  powerOf,
  withEngine,
  withMotor,
} from "./engines.ts";
import { type Look, USUAL_LOOK } from "./look.ts";
import { make } from "./make.ts";
import type { CarSpec, SpecError } from "./spec.ts";

interface Options {
  /** The recommended car for each kind of powertrain. */
  defaults: { ev: CarSpec; cv: CarSpec };
  look: Look;
  current(): CarSpec;
  /** Says what is wrong with a car, if anything. */
  check(spec: CarSpec): SpecError | undefined;
  onCar(spec: CarSpec): void;
  onLook(look: Look): void;
  /** Opens the sheet with every value. */
  onSettings(): void;
  /** What to put under the settings, for sharing the car. */
  link: HTMLElement;
  /** Whether the car is the player's own, which keeps its own colours. */
  isOwn(): boolean;
}

const kilowatts = (watts: number) => `${(watts / 1000).toFixed(0)} kW`;

export function mountGarage(root: HTMLElement, options: Options) {
  const { defaults, current, check, link, onCar, onLook, onSettings } = options;
  let { look } = options;

  const facts = make("dl");
  const note = make("p", { className: "hint", role: "status" });
  const choice = (
    value: string,
    title: string,
    facts: string,
    text: string,
  ) => {
    const radio = make("input", { type: "radio", name: "power", value });
    return {
      radio,
      card: make(
        "label",
        { className: "card" },
        radio,
        make("strong", { textContent: title }),
        make("span", { className: "facts", textContent: facts }),
        make("small", { textContent: text }),
      ),
    };
  };
  const motor = choice(
    "motor",
    "Electric motor",
    "80 kW, one gear",
    "All its pull from standstill. The quickest car here.",
  );
  const engines = ENGINES.map((engine) => ({
    engine,
    ...choice(
      engine.id,
      engine.name,
      `${kilowatts(powerOf(engine))}, ${engine.gear_ratios.length} gears, ${engine.mass} kg`,
      engine.character,
    ),
  }));
  motor.radio.addEventListener("change", () =>
    use(withMotor(current(), defaults.ev)),
  );
  for (const { engine, radio } of engines) {
    radio.addEventListener("change", () => fit(engine));
  }

  const fit = (engine: Engine) =>
    use(withEngine(current(), engine, defaults.cv));
  function use(spec: CarSpec) {
    // A car nobody has named is called after what drives it.
    const names = Object.values(defaults).map(({ name }) => name);
    const { name } = defaults[spec.powertrain.type];
    const car = names.includes(spec.name) ? { ...spec, name } : spec;
    // An engine changes the weight, which can end up outside what is allowed.
    const error = check(car);
    if (!error) onCar(car);
    refresh();
    if (error) say("That engine doesn't go with the weight in your settings.");
  }

  const paint = (["body", "stripes", "details"] as const).map((name) => {
    const input = make("input", { type: "color", value: look[name] });
    input.addEventListener("input", () => {
      look = { ...look, [name]: input.value };
      onLook(look);
    });
    const title = { body: "Body", stripes: "Stripes", details: "Details" }[
      name
    ];
    return { name, input, label: make("label", {}, input, title) };
  });
  function repaint(next: Look) {
    look = next;
    for (const { name, input } of paint) input.value = look[name];
    onLook(look);
  }
  const action = (textContent: string, onClick: () => void) => {
    const button = make("button", { type: "button", textContent });
    button.addEventListener("click", onClick);
    return button;
  };

  const colours = make(
    "section",
    {},
    make("h3", { textContent: "Colours" }),
    make(
      "div",
      { className: "paint" },
      ...paint.map(({ label }) => label),
      action("Reset", () => {
        repaint(USUAL_LOOK);
      }),
    ),
  );
  root.append(
    facts,
    colours,
    make("h3", { textContent: "What drives it" }),
    note,
    make(
      "fieldset",
      { className: "cards", ariaLabel: "What drives it" },
      motor.card,
      ...engines.map(({ card }) => card),
    ),
    make("h3", { textContent: "Set-up" }),
    make("p", {
      className: "hint",
      textContent:
        "Weight, tyres, wings, brakes, steering and more. Save your own set-ups there too.",
    }),
    make(
      "div",
      { className: "choices" },
      action("All car settings", onSettings),
    ),
    link,
    make("p", {
      className: "hint",
      textContent: "Go-karts come later. They need physics of their own.",
    }),
  );

  function say(text: string) {
    note.textContent = text;
    note.hidden = text === "";
  }

  /** Brings the page in line with the car as it is now. */
  function refresh() {
    const car = current();
    const engine = engineIn(car);
    const isMotor = car.powertrain.type === "ev";
    colours.hidden = options.isOwn();
    motor.radio.checked = isMotor;
    for (const other of engines) other.radio.checked = other.engine === engine;
    say(
      isMotor || engine ? "" : "You have altered this engine in the settings.",
    );
    const rows: [string, string][] = [
      ["Set-up", car.name],
      ["Weight with driver", `${car.chassis.mass.toFixed(0)} kg`],
      [
        "Weight on the front",
        `${(car.chassis.front_weight * 100).toFixed(0)}%`,
      ],
    ];
    facts.replaceChildren(
      ...rows.flatMap(([term, value]) => [
        make("dt", { textContent: term }),
        make("dd", { textContent: value }),
      ]),
    );
  }
  refresh();
  return {
    refresh,
    get look() {
      return look;
    },
    /** Paints the car, as if the player had. */
    paint: repaint,
  };
}
