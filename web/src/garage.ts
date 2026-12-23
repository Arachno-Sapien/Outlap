// The page for choosing a car: what drives it, how it looks and how it is set up.
import {
  engineIn,
  enginesFor,
  motorIn,
  motorsFor,
  powerOf,
  withEngine,
  withMotor,
} from "./engines.ts";
import type { Look } from "./look.ts";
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
  /**
   * The colours the car comes with. Undefined for the player's own, which keeps
   * the ones in its model.
   */
  usualLook(): Look | undefined;
  /** What can be put in the car. */
  kinds(): CarSpec["powertrain"]["type"][];
}

/** Small ones to a tenth, where it matters. */
const kilowatts = (watts: number) =>
  `${Number((watts / 1000).toFixed(watts < 10_000 ? 1 : 0))} kW`;

export function mountGarage(root: HTMLElement, options: Options) {
  const { defaults, current, check, link, onCar, onLook, onSettings } = options;
  let { look } = options;

  const facts = make("dl");
  const note = make("p", { className: "hint", role: "status" });
  const list = make("fieldset", { className: "cards" });
  list.ariaLabel = "What drives it";
  /** The choices for the car in use, by the id of the motor or engine. */
  let radios = new Map<string, HTMLInputElement>();
  /** Which list is on the page, to leave it alone while it still fits. */
  let listed = "";

  const choice = (
    value: string,
    title: string,
    facts: string,
    text: string,
    onChoose: () => void,
  ) => {
    const radio = make("input", { type: "radio", name: "power", value });
    radio.addEventListener("change", onChoose);
    radios.set(value, radio);
    return make(
      "label",
      { className: "card" },
      radio,
      make("strong", { textContent: title }),
      make("span", { className: "facts", textContent: facts }),
      make("small", { textContent: text }),
    );
  };

  function showChoices(car: CarSpec) {
    const kinds = options.kinds();
    const wanted = [car.class, ...kinds].join();
    if (wanted === listed) return;
    listed = wanted;
    radios = new Map();
    const motors = kinds.includes("ev") ? motorsFor(car) : [];
    const engines = kinds.includes("cv") ? enginesFor(car) : [];
    const gears = (count: number) =>
      count === 1 ? "one gear" : `${count} gears`;
    list.replaceChildren(
      ...motors.map((motor) =>
        choice(
          motor.id,
          motor.name,
          `${kilowatts(motor.power_limit)}, one gear, ${motor.mass} kg`,
          motor.character,
          () => use(withMotor(current(), motor, defaults.ev)),
        ),
      ),
      ...engines.map((engine) =>
        choice(
          engine.id,
          engine.name,
          `${kilowatts(powerOf(engine))}, ${gears(engine.gear_ratios.length)}, ${engine.mass} kg`,
          engine.character,
          () => use(withEngine(current(), engine, defaults.cv)),
        ),
      ),
    );
  }

  function use(spec: CarSpec) {
    // A car nobody has named is called after what drives it.
    const names = Object.values(defaults).map(({ name }) => name);
    const { name } = defaults[spec.powertrain.type];
    const car = names.includes(spec.name) ? { ...spec, name } : spec;
    // An engine changes the weight, which can end up outside what is allowed.
    const error = check(car);
    if (!error) onCar(car);
    refresh();
    if (error) say("That one doesn't go with the weight in your settings.");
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
        const usual = options.usualLook();
        if (usual) repaint(usual);
      }),
    ),
  );
  root.append(
    facts,
    colours,
    make("h3", { textContent: "What drives it" }),
    note,
    list,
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
  );

  function say(text: string) {
    note.textContent = text;
    note.hidden = text === "";
  }

  /** Brings the page in line with the car as it is now. */
  function refresh() {
    const car = current();
    showChoices(car);
    colours.hidden = !options.usualLook();
    const drive = motorIn(car) ?? engineIn(car);
    for (const [id, radio] of radios) radio.checked = id === drive?.id;
    const what = car.powertrain.type === "ev" ? "motor" : "engine";
    say(drive ? "" : `You have altered this ${what} in the settings.`);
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
