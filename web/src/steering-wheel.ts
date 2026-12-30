// What is on the steering wheel, and what its screen shows.
//
// The wheel itself is built by tools/build.ts from the same measurements, so the
// labels printed here land on its buttons. All of it is as the driver sees it:
// metres to the right and up from the middle, with z towards the driver.
import {
  CanvasTexture,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { gearName } from "./gearbox.ts";

/** The screen, with the shift lights along its top. */
export const SCREEN = { x: 0, y: 0.03, width: 0.1, height: 0.0625 };
/** How far the front of the plate is from the middle of the wheel. */
export const FACE = 0.007;

export interface WheelButton {
  x: number;
  y: number;
  radius: number;
  colour: string;
  /** Printed on it. */
  text: string;
  /** Printed below it. */
  label?: string;
}

const button = (
  x: number,
  y: number,
  radius: number,
  colour: string,
  text: string,
  label?: string,
): WheelButton => ({ x, y, radius, colour, text, ...(label && { label }) });

export const BUTTONS: WheelButton[] = [
  button(-0.0665, 0.0475, 0.0076, "#1d9a4b", "N"),
  button(-0.0865, 0.0455, 0.0062, "#f0eee7", "LC"),
  button(-0.1045, 0.0435, 0.0062, "#f2c21c", "−"),
  button(0.0665, 0.0475, 0.0076, "#d93526", "PIT"),
  button(0.0865, 0.0455, 0.0062, "#f0eee7", "RD"),
  button(0.1045, 0.0435, 0.0062, "#f2c21c", "+"),
  button(-0.0615, 0.0195, 0.0056, "#6a4bd0", "OK"),
  button(0.0615, 0.0195, 0.0056, "#2f7fd6", "MSG"),
  button(-0.0275, -0.0135, 0.0045, "#2f7fd6", "", "DASH"),
  button(0, -0.0135, 0.0045, "#1d9a4b", "", "LAP"),
  button(0.0275, -0.0135, 0.0045, "#e8762c", "", "FAN"),
];

export interface WheelDial {
  x: number;
  y: number;
  radius: number;
  /** One colour for each position, clockwise from the top. */
  colours: string[];
  label: string;
}

const repeat = (count: number, ...colours: string[]) =>
  Array.from({ length: count }, (_, i) => colours[i % colours.length] ?? "");

export const DIALS: WheelDial[] = [
  {
    x: -0.045,
    y: -0.0475,
    radius: 0.0165,
    colours: ["#d93526", ...repeat(11, "#f0eee7", "#d9d6cc")],
    label: "BRAKE",
  },
  {
    x: 0,
    y: -0.0495,
    radius: 0.0205,
    colours: [
      ...["#f0eee7", "#f2c21c", "#7fc4e8", "#d93526", "#e8762c", "#6a4bd0"],
      ...["#a3489c", "#1d9a4b", "#0f7a63", "#2f7fd6", "#8f9aa5", "#c9d32e"],
    ],
    label: "MODE",
  },
  {
    x: 0.045,
    y: -0.0475,
    radius: 0.0165,
    colours: ["#d93526", ...repeat(11, "#b9d331", "#a5bf27")],
    label: "POWER",
  },
];

/** What the screen shows. */
export interface Readout {
  /** Reverse is -1. */
  gear: number;
  /** m/s. */
  speed: number;
  /** Turns a minute. */
  rpm: number;
  /** Share of the most the motor or engine can turn. */
  revs: number;
  /** Of this lap, s. */
  clock: number;
  /** The last lap, s. */
  last: number | undefined;
  throttle: number;
  brake: number;
  /** What is left in the bottle, 0 to 1, in a car that has one. */
  nitro: number | undefined;
  /** Slip of each tyre as a share of what grips best. */
  tyres: number[];
}

/** Shift lights that are on: none well below the limit, and all of them at it. */
export const LIGHTS = 15;
export const lightsFor = (revs: number) =>
  Math.min(Math.max(Math.round(((revs - 0.55) / 0.42) * LIGHTS), 0), LIGHTS);

/** Grey while a tyre rests, green as it works, and red once it slides. */
export function tyreColour(used: number): string {
  if (used > 1.25) return "#ff4b33";
  if (used > 0.9) return "#ffd02b";
  return used > 0.3 ? "#2fbf6b" : "#4a525b";
}

const minutes = (seconds: number, digits: number) => {
  const whole = Math.floor(seconds / 60);
  const rest = (seconds - 60 * whole).toFixed(digits);
  return `${whole}:${rest.padStart(digits + 3, "0")}`;
};

const FONT = '"Bahnschrift", "DIN Alternate", "Roboto", system-ui, sans-serif';
/** Times a second. Any faster can't be read, and costs a phone more. */
const REDRAWS = 15;

function plane(width: number, height: number, pixels: number) {
  const canvas = document.createElement("canvas");
  canvas.width = pixels;
  canvas.height = Math.round((pixels * height) / width);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2D canvas");
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new Mesh(
    new PlaneGeometry(width, height),
    // Not lit by the sun, and not dimmed like the rest of the picture either.
    new MeshBasicMaterial({ map: texture, toneMapped: false, fog: false }),
  );
  return { mesh, texture, context, canvas };
}

/** The labels and the screen. One set goes from car to car. */
export class WheelFace {
  readonly #group = new Group();
  readonly #screen = plane(SCREEN.width, SCREEN.height, 512);
  #waited = Number.POSITIVE_INFINITY;

  constructor() {
    const { mesh, texture } = this.#screen;
    mesh.position.set(SCREEN.x, SCREEN.y, FACE + 0.0014);
    // It changes too often to make smaller copies of it every time.
    texture.generateMipmaps = false;
    texture.minFilter = LinearFilter;
    this.#group.add(mesh, printed());
  }

  /** Puts it on another steering wheel. */
  attachTo(steeringWheel: Object3D) {
    steeringWheel.add(this.#group);
    this.#waited = Number.POSITIVE_INFINITY;
  }

  /** Takes it off, so that it isn't thrown away with the car. */
  takeOff() {
    this.#group.removeFromParent();
  }

  /** Call every frame. Most calls only count. */
  show(readout: Readout, seconds: number) {
    this.#waited += seconds;
    if (this.#waited < 1 / REDRAWS) return;
    this.#waited = 0;
    drawScreen(this.#screen.context, readout);
    this.#screen.texture.needsUpdate = true;
  }
}

/** Everything is placed on a screen of 512 by 320. */
function drawScreen(context: CanvasRenderingContext2D, now: Readout) {
  const write = (
    text: string,
    x: number,
    y: number,
    size: number,
    colour = "#f3f1ea",
    align: CanvasTextAlign = "center",
  ) => {
    context.font = `600 ${size}px ${FONT}`;
    context.textAlign = align;
    context.fillStyle = colour;
    context.fillText(text, x, y);
  };
  const box = (
    x: number,
    y: number,
    width: number,
    height: number,
    colour: string,
  ) => {
    context.fillStyle = colour;
    context.fillRect(x, y, width, height);
  };
  context.textBaseline = "alphabetic";
  box(0, 0, 512, 320, "#05070a");

  const lit = lightsFor(now.revs);
  for (let i = 0; i < LIGHTS; i++) {
    const colour = i < 5 ? "#25e06c" : i < 10 ? "#ff3b2e" : "#4f8dff";
    context.beginPath();
    context.arc(32 + i * 32, 20, 11, 0, 2 * Math.PI);
    context.fillStyle = i < lit ? colour : "#20262c";
    context.fill();
  }

  box(0, 42, 512, 2, "#2b3238");
  write(minutes(now.clock, 1), 14, 82, 38, "#f3f1ea", "left");
  const last = now.last === undefined ? "-:--.---" : minutes(now.last, 3);
  write(last, 498, 82, 38, "#a9adb1", "right");
  box(0, 96, 512, 2, "#2b3238");

  // Speed, gear and tyres.
  write((now.speed * 3.6).toFixed(0), 92, 182, 78);
  write("km/h", 92, 214, 26, "#a9adb1");
  write(`${Math.round(now.rpm / 100) * 100} rpm`, 92, 254, 27, "#ffd02b");
  box(182, 106, 148, 156, "#11161b");
  write(
    gearName(now.gear),
    256,
    238,
    156,
    lit === LIGHTS ? "#4f8dff" : "#f3f1ea",
  );
  now.tyres.forEach((used, i) => {
    const [x, y] = [i % 2 ? 432 : 364, i < 2 ? 110 : 190];
    box(x, y, 46, 68, tyreColour(used));
  });

  // The pedals grow outwards from the middle: brake left, throttle right. They
  // make room for the nitro in a car that has it.
  const [top, height] = now.nitro === undefined ? [278, 28] : [270, 16];
  box(14, top, 238, height, "#20262c");
  box(260, top, 238, height, "#20262c");
  box(252 - 238 * now.brake, top, 238 * now.brake, height, "#ff4b33");
  box(260, top, 238 * now.throttle, height, "#25e06c");
  if (now.nitro !== undefined) {
    write("NITRO", 14, 312, 24, "#8fbcff", "left");
    box(100, 294, 398, 18, "#20262c");
    box(100, 294, 398 * now.nitro, 18, "#8fbcff");
  }
}

/** Letters on the buttons and names beside them, drawn once. */
function printed(): Mesh {
  const [width, height] = [0.28, 0.17];
  const { mesh, texture, context, canvas } = plane(width, height, 1400);
  const scale = canvas.width / width;
  const write = (
    text: string,
    x: number,
    y: number,
    size: number,
    colour: string,
  ) => {
    context.font = `700 ${size * scale}px ${FONT}`;
    context.fillStyle = colour;
    context.fillText(text, (x + width / 2) * scale, (height / 2 - y) * scale);
  };
  context.textAlign = "center";
  context.textBaseline = "middle";
  const pale = new Set(["#f0eee7", "#f2c21c"]);
  for (const { x, y, radius, colour, text, label } of BUTTONS) {
    const size = (text.length > 1 ? 0.8 : 1.35) * radius;
    write(text, x, y, size, pale.has(colour) ? "#15181b" : "#ffffff");
    if (label) write(label, x, y - radius - 0.0038, 0.0036, "#d6d3ca");
  }
  for (const { x, y, radius, label } of DIALS) {
    write(label, x, y - radius - 0.0042, 0.0042, "#d6d3ca");
  }
  write("OUTLAP", 0, SCREEN.y + SCREEN.height / 2 + 0.0036, 0.0046, "#d6d3ca");
  texture.needsUpdate = true;
  mesh.material.transparent = true;
  mesh.material.depthWrite = false;
  // In front of the buttons, and behind the knobs of the dials.
  mesh.position.z = FACE + 0.0062;
  return mesh;
}
