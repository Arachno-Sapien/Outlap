// Builds the game's own car and writes it to assets/cars/outlap-one.glb.
// Run it with `npm run car`.
//
// The car is an original design, with 0, 0, 0 on the ground halfway between the
// axles.
import {
  CylinderGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Vector2,
  Vector3,
} from "three";
import reference from "../../cars/reference-ev.json" with { type: "json" };
import {
  addDriver,
  addHelmet,
  arc,
  ball,
  box,
  dot,
  Hull,
  logo,
  mix,
  Part,
  type Placing,
  type Point2,
  type Point3,
  panel,
  place,
  plate,
  rod,
  type Section,
  sheet,
  stroke,
  TO_GLTF,
  tube,
  v,
  wing,
  writeCar,
} from "./build.ts";
import { suitOver } from "./glove.ts";
import { makeSteeringWheel } from "./steering-wheel.ts";

const { wheelbase, track_front, track_rear } = reference.chassis;
const TYRE = reference.tyres;
const FRONT = wheelbase / 2;
const REAR = -wheelbase / 2;

// ----------------------------------------------------------------- the body

const body = new Part();

/** Creases of the tub: keel, floor edge, waist, shoulder, top edge and spine. */
const tubSection = (
  x: number,
  floor: Point2,
  waist: Point2,
  shoulder: Point2,
  top: Point2,
  spine: number,
): Section => ({
  x,
  points: [[0, floor[1]], floor, waist, shoulder, top, [0, spine]],
});

/** How far painted panels bulge, as a share of their width. */
const CROWN = 0.075;

const nose = new Hull(
  [
    tubSection(
      1.49,
      [0.03, 0.185],
      [0.05, 0.2],
      [0.05, 0.215],
      [0.034, 0.228],
      0.232,
    ),
    tubSection(
      1.46,
      [0.052, 0.165],
      [0.082, 0.195],
      [0.08, 0.228],
      [0.055, 0.25],
      0.256,
    ),
    tubSection(
      1.3,
      [0.085, 0.125],
      [0.128, 0.19],
      [0.122, 0.27],
      [0.082, 0.315],
      0.325,
    ),
    tubSection(
      1.05,
      [0.12, 0.095],
      [0.168, 0.2],
      [0.158, 0.335],
      [0.108, 0.395],
      0.41,
    ),
    tubSection(
      0.775,
      [0.15, 0.08],
      [0.2, 0.215],
      [0.188, 0.395],
      [0.132, 0.465],
      0.482,
    ),
    tubSection(
      0.5,
      [0.17, 0.07],
      [0.24, 0.225],
      [0.226, 0.45],
      [0.16, 0.54],
      0.56,
    ),
    tubSection(
      0.3,
      [0.18, 0.065],
      [0.275, 0.235],
      [0.262, 0.485],
      [0.195, 0.595],
      0.622,
    ),
  ],
  CROWN,
  [1.49],
);
const cockpit = new Hull(
  [
    tubSection(
      0.3,
      [0.18, 0.065],
      [0.275, 0.235],
      [0.262, 0.485],
      [0.195, 0.595],
      0.622,
    ),
    tubSection(
      0.05,
      [0.19, 0.06],
      [0.3, 0.245],
      [0.292, 0.47],
      [0.232, 0.55],
      0.55,
    ),
    tubSection(
      -0.2,
      [0.19, 0.06],
      [0.305, 0.25],
      [0.3, 0.46],
      [0.248, 0.525],
      0.525,
    ),
    tubSection(
      -0.38,
      [0.185, 0.06],
      [0.285, 0.25],
      [0.275, 0.46],
      [0.225, 0.53],
      0.53,
    ),
  ],
  CROWN,
);
const tail = new Hull(
  [
    tubSection(
      -0.38,
      [0.185, 0.06],
      [0.285, 0.25],
      [0.275, 0.46],
      [0.165, 0.6],
      0.64,
    ),
    tubSection(
      -0.55,
      [0.17, 0.075],
      [0.235, 0.24],
      [0.222, 0.42],
      [0.13, 0.545],
      0.585,
    ),
    tubSection(
      -0.775,
      [0.145, 0.11],
      [0.18, 0.23],
      [0.165, 0.365],
      [0.095, 0.46],
      0.49,
    ),
    tubSection(
      -0.98,
      [0.1, 0.17],
      [0.12, 0.235],
      [0.108, 0.31],
      [0.062, 0.365],
      0.38,
    ),
  ],
  CROWN,
  [-0.98],
);

const [KEEL, SILL, SIDE, SHOULDER, DECK] = [0, 1, 2, 3, 4];
for (const hull of [nose, cockpit, tail]) {
  body.both("carbon", hull.panel(KEEL), hull.panel(SILL));
  body.both("crimson", hull.panel(SIDE, 22, 4), hull.panel(SHOULDER, 22, 4));
  if (hull !== cockpit) body.both("crimson", hull.panel(DECK, 22, 4));
}
body.both("crimson", nose.end(nose.to, 1, 6));
body.both("carbon", tail.end(tail.from, -1, 6));

// Inside the cockpit.
const rim = (x: number, inward: number, z?: number) => {
  const edge = cockpit.crease(4, x);
  return new Vector3(x, edge.y - inward, z ?? edge.z);
};
const cockpitRows = Array.from({ length: 19 }, (_, i) =>
  mix(0.3, -0.38, i / 18),
);
body.both(
  "suit",
  sheet(cockpitRows.map((x) => [rim(x, 0.012), rim(x, 0.03, 0.2)])),
  sheet(cockpitRows.map((x) => [rim(x, 0.03, 0.2), new Vector3(x, 0, 0.18)])),
);
body.both(
  "carbon",
  tube(
    cockpitRows.map((x) => rim(x, 0.004).toArray() as Point3),
    0.011,
  ),
);
const dash = nose.crease(4, 0.3);
body.add(
  "carbon",
  panel(
    [0.297, dash.y, 0.2],
    [0.297, -dash.y, 0.2],
    [0.297, -dash.y, dash.z],
    [0.297, 0, 0.622],
    [0.297, dash.y, dash.z],
  ),
  tube(
    [
      [0.3, -0.197, 0.592],
      [0.3, -0.1, 0.612],
      [0.3, 0, 0.624],
      [0.3, 0.1, 0.612],
      [0.3, 0.197, 0.592],
    ],
    0.013,
  ),
);

// The gaps where the nose, the tub and the engine cover come apart, and the
// quarter-turn fasteners that hold them together.
for (const [hull, x, panels] of [
  [nose, 1.02, [SIDE, SHOULDER, DECK]],
  [nose, 0.44, [SIDE, SHOULDER, DECK]],
  [cockpit, -0.31, [SIDE, SHOULDER]],
  [tail, -0.68, [SIDE, SHOULDER, DECK]],
] as [Hull, number, number[]][]) {
  for (const index of panels) {
    body.both("visor", hull.gap(index, x));
    body.both(
      "metal",
      hull.stud(index, x - 0.018, 0.28),
      hull.stud(index, x - 0.018, 0.76),
    );
  }
}

// Paint: slashes that lean back, and a spear down the middle of the nose.
for (const [from, to] of [
  [1.0, 0.86],
  [0.82, 0.76],
  [0.72, 0.69],
] as Point2[]) {
  body.both("chalk", nose.stripe(SIDE, [from, to], { lean: -0.12 }));
}
body.both(
  "chalk",
  sheet(
    Array.from({ length: 25 }, (_, i) => {
      const x = mix(1.44, 0.98, i / 24);
      const on = nose.page(DECK);
      const wide = mix(0.12, 0.62, i / 24);
      const spine = on(x, 1);
      // Both halves reach the middle, so that no gap shows between them.
      return [on(x, 1 - wide), new Vector3(spine.x, 0, spine.z)];
    }),
  ),
);

// The ring from the logo, where a race number would go. It lies across the spine.
const onDeck = (lift: number): Placing => ({
  out: new Vector3(0, 0, 1),
  at(x, y) {
    const [ahead, left] = [0.6 - y * 0.062, x * 0.062];
    const half = nose.crease(4, ahead).y;
    const place = nose.page(DECK, lift)(
      ahead,
      1 - Math.min(Math.abs(left) / half, 1),
    );
    return new Vector3(place.x, left, place.z);
  },
});
body.add(
  "chalk",
  stroke(arc(0, 0, 1, 0, 2 * Math.PI).slice(0, -1), 0.44, onDeck(0.003), true),
);
for (const start of [-0.62, Math.PI - 0.62]) {
  body.add(
    "marking",
    stroke(arc(0, 0, 1, start, start + 1.1), 0.12, onDeck(0.005)),
  );
}
body.add("marking", dot(0, 0, 0.21, onDeck(0.003)));

// ------------------------------------------------------------------ sidepods

const podSection = (x: number, inner: number, points: Point2[]): Section => ({
  x,
  points: [
    [inner, points[0]?.[1] ?? 0],
    ...points,
    [inner, (points.at(-1)?.[1] ?? 0) + 0.02],
  ],
});
const pod = new Hull(
  [
    podSection(0.24, 0.24, [
      [0.43, 0.13],
      [0.545, 0.215],
      [0.535, 0.345],
      [0.44, 0.415],
    ]),
    podSection(0.05, 0.24, [
      [0.42, 0.115],
      [0.565, 0.205],
      [0.55, 0.335],
      [0.45, 0.405],
    ]),
    podSection(-0.2, 0.2, [
      [0.38, 0.105],
      [0.525, 0.19],
      [0.505, 0.3],
      [0.41, 0.37],
    ]),
    podSection(-0.48, 0.14, [
      [0.27, 0.1],
      [0.36, 0.17],
      [0.345, 0.25],
      [0.28, 0.305],
    ]),
    podSection(-0.62, 0.12, [
      [0.2, 0.11],
      [0.25, 0.165],
      [0.24, 0.22],
      [0.2, 0.26],
    ]),
  ],
  CROWN * 0.7,
  [0.24, -0.62],
);
body.both("carbon", pod.panel(0), pod.panel(1));
body.both("crimson", ...[2, 3, 4].map((index) => pod.panel(index, 22, 4)));
for (const index of [2, 3, 4]) {
  body.both("visor", pod.gap(index, -0.3));
  body.both(
    "metal",
    pod.stud(index, -0.318, 0.3),
    pod.stud(index, -0.318, 0.75),
  );
}
body.both("carbon", pod.end(pod.from, -1, 6));
// The inlet: a dark mouth with a lip round it and three blades across.
const mouth = Array.from({ length: 6 }, (_, i) => pod.crease(i, 0.24));
body.both(
  "suit",
  panel(...mouth.map(({ y, z }) => [0.2, y, z] as Point3)),
  sheet([mouth, mouth.map(({ y, z }) => new Vector3(0.18, y, z))], true),
);
body.both(
  "carbon",
  tube(
    mouth.slice(1).map(({ x, y, z }) => [x, y, z] as Point3),
    0.009,
    48,
  ),
);
for (const z of [0.2, 0.265, 0.33]) {
  body.both(
    "marking",
    rod([0.228, 0.25, z + 0.012], [0.228, 0.535, z], 0.0045, 6),
  );
}
// The logo along the side.
for (const side of [1, -1]) {
  const on = pod.page(2, 0.003);
  const scale = 0.43 / 679;
  logo(body, {
    out: new Vector3(0, side, 0),
    at(x, y) {
      // It reads from left to right on both sides of the car.
      const ahead = side > 0 ? 0.185 - x * scale : -0.245 + x * scale;
      const place = on(ahead, 0.36 - (y + 30) / 330);
      return new Vector3(place.x, place.y * side, place.z);
    },
  });
}

// ----------------------------------------------------- floor, diffuser, wings

const FLOOR = 0.045;
const floorEdge: Point2[] = [
  [0.42, 0],
  [0.42, 0.3],
  [0.24, 0.6],
  [-0.42, 0.6],
  [-0.52, 0.47],
  [-0.52, 0],
];
body.both(
  "carbon",
  // The floor, cut away round the front tyres.
  panel(...floorEdge.map(([x, y]) => [x, y, FLOOR] as Point3)),
  panel(
    ...floorEdge.toReversed().map(([x, y]) => [x, y, FLOOR - 0.012] as Point3),
  ),
  plate(
    [
      [0.24, 0.035],
      [0.2, 0.11],
      [-0.36, 0.09],
      [-0.42, 0.035],
    ],
    0.6,
    0.006,
  ),
);
const ramp = Array.from({ length: 13 }, (_, i) => {
  const share = i / 12;
  return [mix(-0.52, -1.08, share), FLOOR + 0.17 * share ** 1.6] as Point2;
});
body.both(
  "carbon",
  sheet(
    ramp.map(([x, z]) => [new Vector3(x, 0, z), new Vector3(x, 0.47, z)]),
    true,
  ),
  sheet(
    ramp.map(([x, z]) => [
      new Vector3(x, 0, z - 0.004),
      new Vector3(x, 0.47, z - 0.004),
    ]),
  ),
);
for (const y of [0.07, 0.17, 0.27, 0.37, 0.47]) {
  body.both(
    "carbon",
    plate([...ramp, [-1.08, 0.115], [-0.95, 0.075], [-0.6, 0.032]], y, 0.004),
  );
}
body.both("marking", rod([-1.08, 0, 0.215], [-1.08, 0.47, 0.215], 0.004, 6));

// Front wing: one main plane and two flaps that leave the nose clear.
const FRONT_SPAN = 0.665;
for (const side of [1, -1]) {
  body.add(
    "carbon",
    ...wing(
      { x: 1.49, z: 0.075, chord: 0.27, angle: 0.06 },
      0,
      side * FRONT_SPAN,
    ),
  );
  body.add(
    "crimson",
    ...wing(
      { x: 1.265, z: 0.105, chord: 0.15, angle: 0.42 },
      side * 0.17,
      side * FRONT_SPAN,
    ),
  );
  body.add(
    "chalk",
    ...wing(
      { x: 1.14, z: 0.175, chord: 0.11, angle: 0.72 },
      side * 0.2,
      side * FRONT_SPAN,
    ),
  );
}
body.both(
  "crimson",
  plate(
    [
      [1.5, 0.045],
      [1.5, 0.11],
      [1.42, 0.2],
      [1.1, 0.285],
      [1.04, 0.285],
      [1.04, 0.045],
    ],
    FRONT_SPAN,
    0.006,
  ),
);
body.both(
  "marking",
  rod([1.42, FRONT_SPAN, 0.2], [1.1, FRONT_SPAN, 0.285], 0.0045, 6),
  rod([1.1, FRONT_SPAN, 0.285], [1.04, FRONT_SPAN, 0.285], 0.0045, 6),
);
body.both(
  "carbon",
  plate(
    [
      [1.44, 0.075],
      [1.28, 0.075],
      [1.24, 0.15],
      [1.4, 0.18],
    ],
    0.055,
    0.007,
  ),
  box([0.46, 0.05, 0.005], [1.27, FRONT_SPAN - 0.025, 0.045]),
);

// Rear wing: three elements between tall, slotted end plates.
const REAR_SPAN = 0.475;
body.add(
  "carbon",
  ...wing(
    { x: -0.7, z: 0.83, chord: 0.35, angle: 0.12 },
    -REAR_SPAN,
    REAR_SPAN,
  ),
  ...wing(
    { x: -1.01, z: 0.895, chord: 0.17, angle: 0.62 },
    -REAR_SPAN,
    REAR_SPAN,
  ),
);
const FLAP = { x: -1.125, z: 1.005, chord: 0.19, angle: 1.0 };
body.add("crimson", ...wing(FLAP, -REAR_SPAN, REAR_SPAN));
const slots = Array.from({ length: 5 }, (_, i) => {
  const x = -0.76 - i * 0.05;
  return [
    [x, 0.99],
    [x - 0.018, 0.99],
    [x - 0.058, 1.13],
    [x - 0.04, 1.13],
  ] as Point2[];
});
const END_PLATE: Point2[] = [
  [-0.64, 0.68],
  [-0.64, 1.04],
  [-0.76, 1.18],
  [-1.25, 1.18],
  [-1.25, 1.02],
  [-1.14, 0.62],
  [-0.92, 0.55],
];
body.both("crimson", plate(END_PLATE, REAR_SPAN, 0.008, slots));
body.both(
  "marking",
  rod([-0.76, REAR_SPAN, 1.18], [-1.25, REAR_SPAN, 1.18], 0.006, 6),
  rod([-1.25, REAR_SPAN, 1.18], [-1.25, REAR_SPAN, 1.02], 0.006, 6),
);
// A slash across the end plates that picks up the ones on the nose.
for (const [from, to] of [
  [-0.66, -0.74],
  [-0.77, -0.805],
  [-0.835, -0.855],
] as Point2[]) {
  for (const y of [REAR_SPAN + 0.0055, REAR_SPAN - 0.0055]) {
    body.both(
      "chalk",
      plate(
        [
          [from, 0.7],
          [to, 0.68],
          [to - 0.12, 0.93],
          [from - 0.12, 0.93],
        ],
        y,
        0.001,
      ),
    );
  }
}
// The struts that hold it, which reach over from the tail.
body.both(
  "carbon",
  plate(
    [
      [-0.58, 0.54],
      [-0.74, 0.46],
      [-0.86, 0.6],
      [-0.93, 0.76],
      [-0.93, 0.81],
      [-0.8, 0.83],
      [-0.75, 0.72],
      [-0.68, 0.62],
    ],
    0.1,
    0.008,
  ),
);

// The logo on the back of the top flap, which is what a driver behind sees.
{
  const { x, z, chord, angle } = FLAP;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const height = 0.13;
  const scale = height / 220;
  const at = (lx: number, ly: number) => {
    const y = (340 - lx) * scale * 1.35;
    const up = chord * 0.2 + (50 - ly) * scale;
    const s = up / chord;
    const thickness =
      0.6 *
      (0.2969 * Math.sqrt(s) -
        0.126 * s -
        0.3516 * s ** 2 +
        0.2843 * s ** 3 -
        0.1036 * s ** 4);
    const out = (-0.09 * 4 * s * (1 - s) - thickness) * chord - 0.003;
    return new Vector3(x - up * cos + out * sin, y, z + up * sin + out * cos);
  };
  logo(body, { at, out: new Vector3(-1, 0, 0) });
}

// ------------------------------------------------------ hoop, driver, details

body.add(
  "gunmetal",
  tube(
    [
      [-0.38, -0.235, 0.46],
      [-0.385, -0.215, 0.72],
      [-0.39, -0.165, 0.98],
      [-0.39, -0.09, 1.09],
      [-0.39, 0, 1.115],
      [-0.39, 0.09, 1.09],
      [-0.39, 0.165, 0.98],
      [-0.385, 0.215, 0.72],
      [-0.38, 0.235, 0.46],
    ],
    0.0145,
    64,
    10,
  ),
);
body.both("gunmetal", rod([-0.39, 0.15, 1.01], [-0.68, 0.115, 0.5], 0.0125));
// The panel inside the hoop, with the pad for the driver's head.
body.add(
  "carbon",
  sheet([
    [new Vector3(-0.385, 0.2, 0.5), new Vector3(-0.385, -0.2, 0.5)],
    [new Vector3(-0.392, 0.14, 0.93), new Vector3(-0.392, -0.14, 0.93)],
  ]),
  sheet(
    [
      [new Vector3(-0.396, 0.2, 0.5), new Vector3(-0.396, -0.2, 0.5)],
      [new Vector3(-0.403, 0.14, 0.93), new Vector3(-0.403, -0.14, 0.93)],
    ],
    true,
  ),
);
body.add("suit", box([0.045, 0.2, 0.16], [-0.362, 0, 0.83], -0.08));

// The driver leans back, arms out to the wheel.
const HEAD: Point3 = [-0.205, 0, 0.815];
addHelmet(body, HEAD);
body.add(
  "suit",
  await suitOver(
    [
      [
        [-0.16, 0.075, 0.42, 0.11],
        [-0.17, 0.08, 0.55, 0.115],
        [-0.185, 0.085, 0.62, 0.085],
      ],
      [
        [-0.19, 0, 0.63, 0.075],
        [-0.2, 0, 0.72, 0.06],
      ],
      [
        [-0.185, 0.155, 0.615, 0.062],
        [-0.1, 0.195, 0.56, 0.051],
        [0, 0.205, 0.5, 0.044],
      ],
    ],
    0.18,
  ),
);

// ---------------------------------------------------------------- suspension

/** Two arms that meet at the wheel. */
const wishbone = (a: Point3, b: Point3, wheel: Point3) => [
  rod(a, wheel, 0.0085),
  rod(b, wheel, 0.0085),
];
/** A spring round a damper. */
function damper(from: Point3, to: Point3): void {
  const [a, b] = [v(from), v(to)];
  const at = (share: number) => a.clone().lerp(b, share).toArray() as Point3;
  body.add(
    "gunmetal",
    rod(from, to, 0.008),
    rod(at(0.05), at(0.45), 0.014, 12),
  );
  const along = b.clone().sub(a).normalize();
  const side = new Vector3(1, 0, 0).cross(along).normalize();
  const up = along.clone().cross(side);
  const turns = 7;
  const coil = Array.from({ length: turns * 10 + 1 }, (_, i) => {
    const angle = (i / 10) * 2 * Math.PI;
    return a
      .clone()
      .lerp(b, mix(0.18, 0.82, i / (turns * 10)))
      .add(side.clone().multiplyScalar(0.023 * Math.cos(angle)))
      .add(up.clone().multiplyScalar(0.023 * Math.sin(angle)))
      .toArray() as Point3;
  });
  body.add("marking", tube(coil, 0.0042, turns * 11, 5));
}

const UPRIGHT = track_front / 2 - 0.1;
body.both(
  "gunmetal",
  ...wishbone(
    [FRONT + 0.15, 0.16, 0.13],
    [FRONT - 0.17, 0.2, 0.13],
    [FRONT, UPRIGHT, 0.125],
  ),
  ...wishbone(
    [FRONT + 0.12, 0.175, 0.315],
    [FRONT - 0.15, 0.205, 0.33],
    [FRONT - 0.01, UPRIGHT - 0.01, 0.33],
  ),
  rod([FRONT - 0.09, 0.19, 0.22], [FRONT - 0.08, UPRIGHT, 0.215], 0.0065),
  // From the lower arm up to the rocker on top of the nose.
  rod([FRONT, UPRIGHT - 0.035, 0.145], [FRONT - 0.02, 0.185, 0.49], 0.0085),
  box([0.07, 0.022, 0.24], [FRONT, UPRIGHT + 0.004, 0.225]),
);
// The dampers lie across the nose, one ahead of the other.
for (const [side, x] of [
  [1, FRONT + 0.012],
  [-1, FRONT - 0.052],
] as Point2[]) {
  damper([x, side * 0.165, 0.525], [x, side * -0.12, 0.515]);
}
body.both(
  "gunmetal",
  plate(
    [
      [FRONT + 0.03, 0.455],
      [FRONT - 0.07, 0.455],
      [FRONT - 0.075, 0.54],
      [FRONT + 0.03, 0.545],
    ],
    0.172,
    0.01,
  ),
);

const HUB = track_rear / 2 - 0.1;
body.both(
  "gunmetal",
  ...wishbone(
    [REAR + 0.24, 0.2, 0.13],
    [REAR - 0.08, 0.14, 0.15],
    [REAR, HUB, 0.125],
  ),
  ...wishbone(
    [REAR + 0.2, 0.21, 0.31],
    [REAR - 0.08, 0.14, 0.32],
    [REAR, HUB - 0.01, 0.33],
  ),
  rod([REAR, HUB - 0.035, 0.145], [REAR + 0.1, 0.15, 0.5], 0.0085),
  box([0.07, 0.022, 0.24], [REAR, HUB + 0.004, 0.225]),
);
body.both(
  "metal",
  rod([REAR, 0.12, TYRE.radius], [REAR, HUB, TYRE.radius], 0.0125, 12),
);
body.both("suit", ball([REAR, 0.2, TYRE.radius], [0.045, 0.04, 0.045], 12));
for (const side of [1, -1]) {
  damper([REAR + 0.1, side * 0.15, 0.515], [REAR + 0.36, side * 0.105, 0.63]);
}
// Rain light.
// The rules ask for a red brake light in the middle of the back.
body.add("trim", box([0.016, 0.15, 0.056], [-0.988, 0, 0.3]));
body.add("tail", box([0.008, 0.134, 0.04], [-0.998, 0, 0.3]));

// -------------------------------------------------------------------- wheels

/** A wheel for the left of the car, with the axle at 0, 0, 0. */
function makeWheel(): Part {
  const wheel = new Part();
  const { radius } = TYRE;
  const half = TYRE.width / 2;
  const turned = (profile: Point2[], segments = 48) =>
    new LatheGeometry(
      profile.map(([r, y]) => new Vector2(r, y)),
      segments,
    );
  const side: Point2[] = [
    [0.136, half - 0.02],
    [0.145, half - 0.006],
    [0.17, half - 0.001],
    [0.195, half - 0.002],
    [radius - 0.014, half - 0.012],
    [radius - 0.004, half - 0.026],
    [radius, half - 0.045],
  ];
  wheel.add(
    "rubber",
    turned([...side.map(([r, y]) => [r, -y] as Point2), ...side.toReversed()]),
  );
  // Broken rings on the tyre, which show how fast it is turning.
  for (const y of [half + 0.0008, -half - 0.0008]) {
    for (let i = 0; i < 4; i++) {
      const start = (i * Math.PI) / 2;
      const ring = arc(0, 0, 0.182, start, start + 1.15).map(
        ([a, b]) => [a, b] as Point2,
      );
      wheel.add(
        "marking",
        stroke(ring, 0.009, {
          at: (a, b) => new Vector3(a, y, b),
          out: new Vector3(0, y, 0),
        }),
      );
    }
  }
  wheel.add(
    "gunmetal",
    // The rim, open to the inside.
    turned([
      [0.138, -half + 0.018],
      [0.126, -half + 0.03],
      [0.122, 0.02],
      [0.13, half - 0.03],
      [0.138, half - 0.018],
    ]),
    turned([
      [0.138, half - 0.018],
      [0.134, half - 0.012],
      [0.124, half - 0.03],
      [0.116, 0.02],
      [0.12, -half + 0.03],
      [0.138, -half + 0.018],
    ]),
  );
  // Five pairs of spokes that reach out from the middle.
  for (let i = 0; i < 5; i++) {
    for (const spread of [-0.13, 0.13]) {
      const angle = (i / 5) * 2 * Math.PI + spread;
      const inner = (i / 5) * 2 * Math.PI + spread * 1.9;
      const at = (r: number, a: number, y: number): Point3 => [
        r * Math.cos(a),
        y,
        r * Math.sin(a),
      ];
      wheel.add(
        "metal",
        rod(at(0.026, inner, 0.034), at(0.127, angle, half - 0.026), 0.0085, 6),
      );
    }
  }
  wheel.add(
    "metal",
    new CylinderGeometry(0.036, 0.042, 0.03, 20).translate(0, 0.034, 0),
    new CylinderGeometry(0.093, 0.093, 0.005, 36).translate(0, -0.025, 0),
  );
  wheel.add(
    "gunmetal",
    new CylinderGeometry(0.05, 0.05, 0.05, 20).translate(0, -0.02, 0),
  );
  wheel.add(
    "marking",
    new CylinderGeometry(0.017, 0.019, 0.022, 6).translate(0, 0.056, 0),
  );
  return wheel;
}

// ------------------------------------------------------------------ writing

const car = new Group();
car.name = "Outlap_One";
car.add(body.build("Body", TO_GLTF));
for (const [name, x, y] of [
  ["Wheel_FL", FRONT, track_front / 2],
  ["Wheel_FR", FRONT, -track_front / 2],
  ["Wheel_RL", REAR, track_rear / 2],
  ["Wheel_RR", REAR, -track_rear / 2],
] as [string, number, number][]) {
  const wheel = makeWheel();
  // A right wheel is a left one turned round, so its spokes face outwards too.
  const turn = new Matrix4().makeRotationZ(y > 0 ? 0 : Math.PI);
  const matrix = TO_GLTF.clone().multiply(turn);
  car.add(place(wheel.build(name, matrix), [x, y, TYRE.radius]));
}
// The column leans back towards the driver, who turns the wheel round its z.
const column = place(new Group(), [0.175, 0, 0.585]);
column.name = "Steering_Column";
column.rotation.set(0.45, Math.PI, 0);
const steeringWheel = makeSteeringWheel().build(
  "Steering_Wheel",
  new Matrix4(),
);
column.add(steeringWheel);
car.add(column);
await addDriver(car, steeringWheel, {
  eyes: [HEAD[0] + 0.06, 0, HEAD[2] + 0.02],
  elbow: [0.0, 0.205, 0.5],
  radius: 0.036,
});

await writeCar(car, "outlap-one.glb");
