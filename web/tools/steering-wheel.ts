// A steering wheel like those in single-seaters: a flat plate full of switches
// between two grips.
//
// Unlike the rest of a car it is made as the driver sees it, with x to the
// right, y up and z towards the driver, so it needs no turning for glTF.
import {
  BufferAttribute,
  type BufferGeometry,
  Color,
  ExtrudeGeometry,
  RingGeometry,
  Shape,
  Vector2,
} from "three";
import { BUTTONS, DIALS, FACE, SCREEN } from "../src/steering-wheel.ts";
import {
  ball,
  box,
  Part,
  type Point2,
  type Point3,
  rod,
  tube,
} from "./build.ts";

/** Half of the plate, clockwise from the middle of its top. */
const HALF: Point2[] = [
  [0, 0.0705],
  [0.056, 0.069],
  [0.072, 0.0615],
  [0.094, 0.0585],
  [0.118, 0.0555],
  [0.134, 0.047],
  [0.1385, 0.033],
  [0.134, 0.021],
  [0.112, 0.021],
  [0.097, 0.029],
  [0.083, 0.0265],
  [0.0745, 0.014],
  [0.072, -0.006],
  [0.0735, -0.03],
  [0.072, -0.058],
  [0.064, -0.0735],
  [0.046, -0.079],
  [0.02, -0.0755],
  [0, -0.0755],
];

/** The same shape in a colour of its own, which only "switches" have. */
export function tinted(colour: string, shape: BufferGeometry): BufferGeometry {
  const plain = shape.index ? shape.toNonIndexed() : shape;
  const { r, g, b } = new Color(colour);
  const count = plain.getAttribute("position").count;
  const colours = Array.from({ length: count }, () => [r, g, b]).flat();
  plain.setAttribute(
    "color",
    new BufferAttribute(new Float32Array(colours), 3),
  );
  return plain;
}

/** A flat piece with this outline, its middle at z = 0. */
const slab = (outline: Point2[], thick: number, bevel: number) =>
  new ExtrudeGeometry(new Shape(outline.map(([x, y]) => new Vector2(x, y))), {
    depth: thick - 2 * bevel,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: 2,
  }).translate(0, 0, bevel - thick / 2);

const disc = (x: number, y: number, radius: number, from: number, to: number) =>
  rod([x, y, from], [x, y, to], radius, 22);

export function makeSteeringWheel(): Part {
  const wheel = new Part();
  const switches = (colour: string, shape: BufferGeometry) =>
    wheel.add("switches", tinted(colour, shape));

  const other = HALF.slice(1, -1).toReversed();
  const outline = [...HALF, ...other.map(([x, y]): Point2 => [-x, y])];
  wheel.add("carbon", slab(outline, 2 * FACE, 0.0016));

  for (const side of [1, -1]) {
    // The grips, joined to the plate halfway up.
    const grip: Point3[] = [
      [side * 0.1265, 0.036, -0.003],
      [side * 0.1315, 0.012, -0.004],
      [side * 0.1315, -0.016, -0.004],
      [side * 0.1255, -0.046, -0.003],
      [side * 0.1145, -0.074, -0.001],
    ];
    const bridge: Point3[] = [
      [side * 0.068, -0.02, -0.002],
      [side * 0.09, -0.02, -0.003],
      [side * 0.122, -0.012, -0.004],
    ];
    const round: Point3 = [0.0152, 0.0152, 0.0152];
    wheel.add(
      "suit",
      tube(grip, 0.0152, 18, 12),
      ball(grip[0] as Point3, round, 14),
      ball(grip.at(-1) as Point3, round, 14),
      tube(bridge, 0.0105, 8, 10),
    );
    // A paddle for the fingers, behind the plate.
    const paddle: Point2[] = [
      [side * 0.06, 0.024],
      [side * 0.098, 0.03],
      [side * 0.106, 0.022],
      [side * 0.104, -0.008],
      [side * 0.06, -0.012],
    ];
    wheel.add("carbon", slab(paddle, 0.003, 0.0006).translate(0, 0, -0.024));
    // Thumbwheels, half sunk into the edge of the plate.
    for (const y of [0.002, -0.036]) {
      const x = side * 0.0665;
      switches("#6d5210", box([0.0052, 0.0195, 0.0028], [x, y, FACE]));
      for (const turn of [-0.76, -0.38, 0, 0.38, 0.76]) {
        const [up, out] = [0.0092 * Math.sin(turn), 0.0034 * Math.cos(turn)];
        switches(
          "#d9a520",
          box([0.0058, 0.0026, 0.0022], [x, y + up, FACE + out - 0.0008]),
        );
      }
    }
  }

  // The hub, where the wheel comes off for getting in and out.
  wheel.add(
    "gunmetal",
    rod([0, -0.004, -FACE], [0, -0.004, -0.045], 0.021, 24),
    rod([0, -0.004, -0.016], [0, -0.004, -0.024], 0.029, 24),
  );

  // A frame round the screen.
  switches(
    "#0c0e10",
    box(
      [SCREEN.width + 0.006, SCREEN.height + 0.006, 0.0022],
      [SCREEN.x, SCREEN.y, FACE],
    ),
  );
  for (const { x, y, radius, colour } of BUTTONS) {
    switches(
      "#1b1e21",
      disc(x, y, radius + 0.0018, FACE - 0.001, FACE + 0.003),
    );
    switches(colour, disc(x, y, radius, FACE, FACE + 0.0055));
  }
  for (const { x, y, radius, colours } of DIALS) {
    const step = (2 * Math.PI) / colours.length;
    colours.forEach((colour, i) => {
      const from = Math.PI / 2 - (i + 0.5) * step;
      const mark = new RingGeometry(0.55 * radius, radius, 5, 1, from, step);
      switches(colour, mark.translate(x, y, FACE + 0.0008));
    });
    switches("#17191c", disc(x, y, 0.6 * radius, FACE, FACE + 0.009));
    switches(
      "#f3f1ea",
      box([0.0016, 0.5 * radius, 0.001], [x, y + 0.3 * radius, FACE + 0.0092]),
    );
  }
  return wheel;
}
