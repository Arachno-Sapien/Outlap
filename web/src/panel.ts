// What the car is doing: the dash for driving, and telemetry for the details.
import type { CarState, WheelState } from "./car-state.ts";
import type { Controls } from "./controls.ts";
import { make } from "./make.ts";

const G = 9.81;
const DEGREES = 180 / Math.PI;
/** Quick enough to follow, slow enough to read. */
const UPDATES_PER_SECOND = 10;

/** Speed, gear and pedals, big enough to read while driving. */
export class Dash {
  readonly #speed = make("strong");
  readonly #gear = make("strong");
  readonly #bars = {
    throttle: make("span", { className: "throttle" }),
    brake: make("span", { className: "brake" }),
    steer: make("span", { className: "steer" }),
  };

  constructor(root: HTMLElement) {
    root.append(
      make(
        "div",
        { className: "dash" },
        make("p", {}, this.#gear, make("span", { textContent: "gear" })),
        make("p", {}, this.#speed, make("span", { textContent: "km/h" })),
        // The same as the pedals underfoot, so there is nothing to read out.
        make(
          "div",
          { className: "pedals", ariaHidden: "true" },
          this.#bars.brake,
          this.#bars.throttle,
          this.#bars.steer,
        ),
      ),
    );
  }

  /** Call every frame. */
  show(car: CarState, { throttle, brake, steer }: Controls) {
    const speed = (car.speed * 3.6).toFixed(0);
    if (this.#speed.textContent !== speed) this.#speed.textContent = speed;
    const gear = String(car.gear);
    if (this.#gear.textContent !== gear) this.#gear.textContent = gear;
    for (const [name, value] of Object.entries({ throttle, brake, steer })) {
      this.#bars[name as "throttle"].style.setProperty(
        "--at",
        value.toFixed(2),
      );
    }
  }
}

export class Panel {
  readonly #peakSlip: number;
  readonly #values = {
    Cornering: make("dd"),
    Acceleration: make("dd"),
    "Frame rate": make("dd"),
  };
  readonly #wheels: ReturnType<typeof makeWheel>[];
  #waited = 0;
  #frames = 0;

  constructor(root: HTMLElement, peakSlip: number) {
    this.#peakSlip = peakSlip;
    this.#wheels = ["Front left", "Front right", "Rear left", "Rear right"].map(
      makeWheel,
    );
    root.append(
      make(
        "dl",
        {},
        ...Object.entries(this.#values).flatMap(([name, value]) => [
          make("dt", { textContent: name }),
          value,
        ]),
      ),
      make(
        "div",
        { className: "wheels" },
        ...this.#wheels.map((wheel) => wheel.element),
      ),
    );
  }

  /** Call every frame. Most calls only count. */
  show(car: CarState, seconds: number) {
    this.#waited += seconds;
    this.#frames += 1;
    if (this.#waited < 1 / UPDATES_PER_SECOND) return;

    this.#values.Cornering.textContent = inG(
      car.acceleration.left,
      "left",
      "right",
    );
    this.#values.Acceleration.textContent = inG(
      car.acceleration.forward,
      "forward",
      "back",
    );
    this.#values["Frame rate"].textContent =
      `${(this.#frames / this.#waited).toFixed(0)} fps`;
    this.#wheels.forEach((wheel, index) => {
      const state = car.wheels[index];
      if (state) wheel.show(state, this.#peakSlip);
    });
    this.#waited = 0;
    this.#frames = 0;
  }
}

/** Like `toFixed`, but never "-0". */
const fixed = (value: number, digits: number) =>
  (Number(value.toFixed(digits)) + 0).toFixed(digits);

function inG(value: number, positive: string, negative: string): string {
  const size = Math.abs(value / G).toFixed(2);
  if (size === "0.00") return "0.00 g";
  return `${size} g ${value > 0 ? positive : negative}`;
}

function makeWheel(name: string) {
  const load = make("span");
  const slip = make("span");
  const angle = make("span");
  const bar = make("span", { className: "grip" });
  const element = make(
    "div",
    { className: "wheel" },
    make("h3", { textContent: name }),
    bar,
    make("p", {}, "Load ", load),
    make("p", {}, "Slip ", slip),
    make("p", {}, "Angle ", angle),
  );

  function show(wheel: WheelState, peakSlip: number) {
    load.textContent = `${wheel.load.toFixed(0)} N`;
    slip.textContent = `${fixed(wheel.slipRatio * 100, 0)}%`;
    angle.textContent = `${fixed(wheel.slipAngle * DEGREES, 1)}°`;
    // Both kinds of slip together, as a share of the slip that grips best.
    const used =
      Math.hypot(wheel.slipRatio, Math.tan(wheel.slipAngle)) / peakSlip;
    bar.style.setProperty("--used", String(Math.min(used, 1)));
    // A little past the peak is still full grip. Well past it is a slide.
    element.classList.toggle("sliding", used > 1.25);
  }
  return { element, show };
}
