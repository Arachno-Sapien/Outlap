// The track from above, with the car on it.
import type { CarState } from "./car-state.ts";
import type { Point, Track } from "./track.ts";

const MARGIN = 12;

export class Minimap {
  readonly element = document.createElement("canvas");
  readonly #context: CanvasRenderingContext2D;
  /** The track, which only has to be drawn once. */
  readonly #drawn = document.createElement("canvas");
  /** Pixels for each pixel of the page, so that it's sharp on any screen. */
  readonly #ratio = Math.min(devicePixelRatio, 2);
  #place: (point: Point) => [number, number] = () => [0, 0];
  #turn = 0;

  readonly #size: { width: number; height: number };

  constructor(size = { width: 220, height: 150 }) {
    this.#size = size;
    const context = this.element.getContext("2d");
    if (!context) throw new Error("no 2D canvas");
    this.#context = context;
    for (const canvas of [this.element, this.#drawn]) {
      canvas.width = this.#size.width * this.#ratio;
      canvas.height = this.#size.height * this.#ratio;
    }
    this.element.className = "minimap";
    this.element.role = "img";
    this.element.ariaLabel = "Where the car is on the track";
  }

  setTrack(track: Track) {
    // A circuit is shown with north at the top, as on any other map of it.
    this.#turn = track.origin?.heading ?? 0;
    const [sin, cos] = [Math.sin(this.#turn), Math.cos(this.#turn)];
    const turned = ({ x, y }: Point) => ({
      x: x * cos - y * sin,
      y: x * sin + y * cos,
    });
    const points = track.lanes.flatMap(({ line }) => line).map(turned);
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [low, high] = [Math.min(...ys), Math.max(...ys)];
    const scale = Math.min(
      (this.#size.width - 2 * MARGIN) / Math.max(right - left, 1),
      (this.#size.height - 2 * MARGIN) / Math.max(high - low, 1),
    );
    this.#place = (point) => {
      const { x, y } = turned(point);
      return [
        (this.#size.width / 2 + (x - (left + right) / 2) * scale) * this.#ratio,
        (this.#size.height / 2 - (y - (low + high) / 2) * scale) * this.#ratio,
      ];
    };

    const context = this.#drawn.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, this.#drawn.width, this.#drawn.height);
    context.lineCap = context.lineJoin = "round";
    // A dark rim under a light line, to stand out from any background.
    for (const [extra, colour] of [
      [3, "#17191c"],
      [0, "#f3f1ea"],
    ] as const) {
      context.strokeStyle = colour;
      for (const { line, halfWidth } of track.lanes) {
        const width = Math.max(2 * halfWidth * scale, 2.5) + extra;
        context.lineWidth = width * this.#ratio;
        this.#trace(context, line);
      }
    }
    const [start] = track.gates;
    if (!start) return;
    context.strokeStyle = "#ffd02b";
    context.lineWidth = 3 * this.#ratio;
    const [a, b] = [this.#place(start.left), this.#place(start.right)];
    const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const reach = (5 * this.#ratio) / length;
    context.beginPath();
    context.moveTo(mx + (a[0] - b[0]) * reach, my + (a[1] - b[1]) * reach);
    context.lineTo(mx + (b[0] - a[0]) * reach, my + (b[1] - a[1]) * reach);
    context.stroke();
  }

  #trace(context: CanvasRenderingContext2D, line: Point[]) {
    context.beginPath();
    for (const point of line) context.lineTo(...this.#place(point));
    context.stroke();
  }

  /** Call every frame, or once without a car for just the track. */
  show(car?: CarState) {
    const context = this.#context;
    const { width, height } = this.element;
    context.clearRect(0, 0, width, height);
    context.drawImage(this.#drawn, 0, 0);
    if (!car) return;
    const [x, y] = this.#place(car);
    context.save();
    context.translate(x, y);
    context.rotate(-(car.heading + this.#turn));
    context.scale(this.#ratio, this.#ratio);
    context.beginPath();
    context.moveTo(8, 0);
    context.lineTo(-5, 5);
    context.lineTo(-2.5, 0);
    context.lineTo(-5, -5);
    context.closePath();
    context.fillStyle = "#e0142f";
    context.strokeStyle = "#17191c";
    context.lineWidth = 1.5;
    context.fill();
    context.stroke();
    context.restore();
  }
}
