// Builds the game's own karts and writes them to assets/cars.
// Run it with `npm run karts`.
//
// Both are original designs. The electric one is an angular road-kart with
// cooling fans at the back. The superkart has the full bodywork that karts wear
// on long circuits, and the two fat pipes that give a two-stroke its voice.
// 0, 0, 0 is on the ground halfway between the axles.
import {
  type BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Quaternion,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import cv from "../../cars/kart-cv.json" with { type: "json" };
import ev from "../../cars/kart-ev.json" with { type: "json" };
import {
  addDriver,
  addHelmet,
  arc,
  ball,
  box,
  type Colour,
  facing,
  Hull,
  logo,
  mirrored,
  mix,
  Part,
  type Placing,
  type Point2,
  type Point3,
  panel,
  place,
  plate,
  rod,
  sheet,
  stroke,
  TO_GLTF,
  tube,
  v,
  wing,
  writeCar,
} from "./build.ts";
import { suitOver } from "./glove.ts";
import { makeSteeringWheel, tinted } from "./steering-wheel.ts";

// ------------------------------------------------------------- flat bodywork

type Quad = [Point3, Point3, Point3, Point3];

/** A flat face that looks this way, whichever way round its corners go. */
const facet = (out: Point3, ...points: Point3[]) =>
  outwards(panel(...points), v(out));

/** Turned to face this way, and lit from there too. */
function outwards(shape: BufferGeometry, out: Vector3): BufferGeometry {
  const turned = facing(shape, out);
  turned.computeVertexNormals();
  return turned;
}

/** How far the middle of a painted face stands out, as a share of its size. */
const CROWN = 0.03;

/** A place on a face: `across` from corner 0 to 1, `up` from there to 3 and 2. */
function onFace([a, b, c, d]: Quad, across: number, up: number, lift = 0.003) {
  const low = v(a).lerp(v(b), across);
  const at = low.lerp(v(d).lerp(v(c), across), up);
  const size = v(a).distanceTo(v(c));
  // Its edges stay where they are, so that the faces still meet.
  const crown = CROWN * size * 16 * across * (1 - across) * up * (1 - up);
  const out = v(b)
    .sub(v(a))
    .cross(v(d).sub(v(a)))
    .normalize();
  // Outwards is away from the middle of the kart.
  if (out.dot(new Vector3(0, at.y, 0.4)) < 0) out.negate();
  return at.addScaledVector(out, lift + crown);
}

const FINE = [0, 0.17, 0.33, 0.5, 0.67, 0.83, 1];

/** A painted face. It bulges a little, which is what makes the sky slide over it. */
function pillow(face: Quad): BufferGeometry {
  const rows = FINE.map((up) =>
    FINE.map((across) => onFace(face, across, up, 0)),
  );
  const shape = sheet(rows);
  // `facing` gives the same shape back if it already looks the right way.
  return facing(shape, outOf(face)) === shape ? shape : sheet(rows, true);
}

/** The gap between two parts of the bodywork, along a line up a face. */
const gap = (face: Quad, across: number) =>
  decal(
    face,
    [across, across + 0.0035 / v(face[0]).distanceTo(v(face[1]))],
    [0.02, 0.98],
  );

/** The flat head of a fastener on a face. */
function stud(face: Quad, across: number, up: number): BufferGeometry {
  const at = onFace(face, across, up, 0.0025);
  const turn = new Quaternion().setFromUnitVectors(
    new Vector3(0, 0, 1),
    outOf(face).normalize(),
  );
  return new CircleGeometry(0.0055, 9)
    .applyQuaternion(turn)
    .translate(at.x, at.y, at.z);
}

const outOf = (face: Quad) =>
  onFace(face, 0.5, 0.5, 1).sub(onFace(face, 0.5, 0.5, 0));

/** Paint on a face, between these shares of the way across and up it. */
function decal(face: Quad, across: Point2, up: Point2, lean = 0) {
  const rows = [0, 1].map((i) =>
    FINE.map((share) => {
      const height = mix(...up, share);
      return onFace(face, (across[i] as number) + lean * height, height);
    }),
  );
  return outwards(sheet(rows), outOf(face));
}

/** The face as a page to draw on, 1 wide and 1 high. */
const page = (face: Quad): Placing => ({
  at: (x, y) => onFace(face, x, y, 0.004),
  out: outOf(face),
});

/** Turned inside out as well, for something thin that is seen from both sides. */
const twoSided = (rows: Vector3[][]): BufferGeometry[] => [
  sheet(rows),
  sheet(rows, true),
];

// ------------------------------------------------------------- shared parts

/** Something round, from its outline as distances from an axle along y. */
const turned = (profile: Point2[], segments = 40) =>
  new LatheGeometry(
    profile.map(([r, y]) => new Vector2(r, y)),
    segments,
  );

/** A fat little tyre on a five or six inch rim, for the left of the kart. */
function makeWheel(radius: number, width: number, spokes: number): Part {
  const wheel = new Part();
  const half = width / 2;
  const rim = radius * 0.5;
  const side: Point2[] = [
    [rim, half - 0.014],
    [rim + 0.008, half - 0.004],
    [rim + 0.024, half],
    [radius - 0.022, half - 0.003],
    [radius - 0.007, half - 0.014],
    [radius, half - 0.032],
  ];
  wheel.add(
    "rubber",
    turned([...side.map(([r, y]) => [r, -y] as Point2), ...side.toReversed()]),
  );
  // Broken rings on the tyre, which show how fast it is turning.
  for (const y of [half + 0.0008, -half - 0.0008]) {
    for (let i = 0; i < 3; i++) {
      const start = (i * 2 * Math.PI) / 3;
      const ring = arc(0, 0, rim + 0.032, start, start + 1.4);
      wheel.add(
        "marking",
        stroke(ring, 0.006, {
          at: (a, b) => new Vector3(a, y, b),
          out: new Vector3(0, y, 0),
        }),
      );
    }
  }
  wheel.add(
    "gunmetal",
    turned([
      [rim + 0.002, half - 0.012],
      [rim - 0.004, half - 0.008],
      [rim - 0.012, half - 0.024],
      [rim - 0.014, -half + 0.024],
      [rim + 0.002, -half + 0.012],
    ]),
    new CylinderGeometry(rim - 0.013, rim - 0.013, 0.004, 28).translate(
      0,
      half * 0.1,
      0,
    ),
  );
  for (let i = 0; i < spokes; i++) {
    const angle = (i / spokes) * 2 * Math.PI;
    const at = (r: number, y: number): Point3 => [
      r * Math.cos(angle),
      y,
      r * Math.sin(angle),
    ];
    wheel.add(
      "metal",
      rod(at(0.01, half - 0.03), at(rim - 0.01, half - 0.022), 0.007, 6),
    );
  }
  wheel.add(
    "metal",
    new CylinderGeometry(0.02, 0.024, 0.03, 16).translate(0, half - 0.03, 0),
  );
  wheel.add(
    "marking",
    new CylinderGeometry(0.009, 0.011, 0.016, 6).translate(0, half - 0.01, 0),
  );
  return wheel;
}

/** A bucket seat, leaning back by its last row. */
function addSeat(part: Part, rows: [x: number, z: number, half: number][]) {
  const across = 11;
  const points = rows.map(([x, z, half], i) => {
    const [px, pz] = rows[Math.max(i - 1, 0)] as [number, number, number];
    const [nx, nz] = rows[Math.min(i + 1, rows.length - 1)] as [
      number,
      number,
      number,
    ];
    // The sides curl round towards the driver.
    const size = Math.hypot(nx - px, nz - pz);
    const [inX, inZ] = [(nz - pz) / size, -(nx - px) / size];
    return Array.from({ length: across }, (_, j) => {
      const share = (2 * j) / (across - 1) - 1;
      const curl = 0.11 * share ** 4;
      return new Vector3(x + inX * curl, -share * half, z + inZ * curl);
    });
  });
  part.add("carbon", ...twoSided(points));
}

/** Puts the parts together under the names that the game looks for. */
async function assemble(
  name: string,
  body: Part,
  spec: typeof ev | typeof cv,
  wheels: { front: Part; rear: Part; radii: [front: number, rear: number] },
  column: Point3,
  driver: Pick<Parameters<typeof addDriver>[2], "eyes" | "elbow">,
): Promise<Group> {
  const { wheelbase, track_front, track_rear } = spec.chassis;
  const kart = new Group();
  kart.name = name;
  kart.add(body.build("Body", TO_GLTF));
  for (const [wheel, corner, x, y, radius] of [
    [wheels.front, "FL", wheelbase / 2, track_front / 2, wheels.radii[0]],
    [wheels.front, "FR", wheelbase / 2, -track_front / 2, wheels.radii[0]],
    [wheels.rear, "RL", -wheelbase / 2, track_rear / 2, wheels.radii[1]],
    [wheels.rear, "RR", -wheelbase / 2, -track_rear / 2, wheels.radii[1]],
  ] as [Part, string, number, number, number][]) {
    // A right wheel is a left one turned round, so its rim faces outwards too.
    const turn = new Matrix4().makeRotationZ(y > 0 ? 0 : Math.PI);
    const matrix = TO_GLTF.clone().multiply(turn);
    kart.add(place(wheel.build(`Wheel_${corner}`, matrix), [x, y, radius]));
  }
  // The column leans back towards the driver, who turns the wheel round its z.
  const holder = place(new Group(), column);
  holder.name = "Steering_Column";
  holder.rotation.set(0.62, Math.PI, 0);
  const steeringWheel = makeSteeringWheel().build(
    "Steering_Wheel",
    new Matrix4(),
  );
  holder.add(steeringWheel);
  kart.add(holder);
  await addDriver(kart, steeringWheel, {
    ...driver,
    radius: 0.034,
  });
  return kart;
}

// ------------------------------------------------------------ electric kart

async function makeElectric(): Promise<Part> {
  const body = new Part();
  const front = ev.chassis.wheelbase / 2;
  const rear = -front;

  // Frame, floor and axles.
  body.both(
    "gunmetal",
    tube(
      [
        [0.86, 0.12, 0.075],
        [0.55, 0.17, 0.07],
        [0.1, 0.2, 0.065],
        [-0.4, 0.23, 0.07],
        [-0.82, 0.2, 0.12],
      ],
      0.015,
    ),
    // Along the outside, to keep other karts off the wheels.
    tube(
      [
        [0.34, 0.26, 0.09],
        [0.3, 0.56, 0.1],
        [-0.3, 0.58, 0.1],
        [-0.35, 0.28, 0.09],
      ],
      0.013,
    ),
  );
  body.add(
    "gunmetal",
    rod([front, -0.47, 0.13], [front, 0.47, 0.13], 0.014),
    rod([0.1, -0.2, 0.065], [0.1, 0.2, 0.065], 0.013),
    tube(
      [
        [-0.72, 0.42, 0.14],
        [-0.9, 0.4, 0.15],
        [-0.93, 0.2, 0.155],
        [-0.93, -0.2, 0.155],
        [-0.9, -0.4, 0.15],
        [-0.72, -0.42, 0.14],
      ],
      0.016,
    ),
  );
  body.add("metal", rod([rear, -0.5, 0.14], [rear, 0.5, 0.14], 0.02, 14));
  body.add(
    "metal",
    new CylinderGeometry(0.085, 0.085, 0.006, 32).translate(rear, 0.34, 0.14),
  );
  body.add("carbon", box([0.98, 0.4, 0.008], [0.12, 0, 0.052]));

  // Nose: a wedge of flat faces, folded back in front of the wheels.
  const [a, b]: [Point3, Point3] = [
    [1.0, 0, 0.07],
    [0.985, 0, 0.15],
  ];
  const [c, d]: [Point3, Point3] = [
    [0.905, 0.3, 0.06],
    [0.885, 0.3, 0.175],
  ];
  const [e, f]: [Point3, Point3] = [
    [0.765, 0.51, 0.075],
    [0.74, 0.51, 0.215],
  ];
  const [g, h]: [Point3, Point3] = [
    [0.735, 0, 0.27],
    [0.715, 0.24, 0.238],
  ];
  const [i, j]: [Point3, Point3] = [
    [0.42, 0, 0.4],
    [0.42, 0.17, 0.352],
  ];
  const k: Point3 = [0.6, 0.385, 0.19];
  const low: Point3 = [0.5, 0.3, 0.065];
  const intake: Quad = [a, c, d, b];
  const cheek: Quad = [c, e, f, d];
  const hood: Quad = [g, h, j, i];
  const top: Quad = [b, d, h, g];
  body.both("carbon", facet([1, 0.2, 0], ...intake));
  const brow: Quad = [d, f, k, h];
  body.both("crimson", ...[cheek, top, brow, hood].map(pillow));
  body.both("visor", gap(hood, 0.62), gap(brow, 0.5));
  body.both(
    "metal",
    stud(hood, 0.72, 0.16),
    stud(hood, 0.72, 0.84),
    stud(top, 0.86, 0.2),
    stud(top, 0.86, 0.8),
    stud(brow, 0.62, 0.3),
    stud(brow, 0.62, 0.75),
  );
  body.both(
    "carbon",
    facet([0, 1, 0.6], h, k, j),
    facet([-0.2, 1, 0], k, low, j),
    facet([-1, 0.4, 0], e, f, k),
    facet([-1, 0.4, 0], e, k, low),
  );
  // Slats across the intake, and a long six-sided lamp on each cheek.
  for (const height of [0.25, 0.5, 0.75]) {
    body.both(
      "gunmetal",
      decal(intake, [0.06, 0.8], [height - 0.05, height + 0.05]),
    );
  }
  const lamp: Point2[] = [
    [0.1, 0.5],
    [0.24, 0.8],
    [0.72, 0.84],
    [0.9, 0.56],
    [0.74, 0.3],
    [0.24, 0.24],
  ];
  const onCheek = page(cheek);
  // The face is wider than it is high, so the lines need its real size.
  const lampShape = stroke(lamp, 0.12, onCheek, true);
  body.both("light", lampShape);
  body.both("carbon", decal(cheek, [0.28, 0.7], [0.4, 0.68]));
  body.both("light", decal(cheek, [0.36, 0.62], [0.5, 0.58]));
  // Two stripes from the tip of the nose to the dash.
  body.both(
    "chalk",
    decal(hood, [0.12, 0.34], [0, 1]),
    decal(top, [0.09, 0.27], [0, 1]),
  );
  body.both(
    "marking",
    decal(hood, [0.42, 0.48], [0, 1]),
    decal(top, [0.33, 0.38], [0, 1]),
  );

  // Side boxes with the batteries in.
  const ahead: Point3[] = [
    [0.33, 0.24, 0.065],
    [0.31, 0.49, 0.065],
    [0.345, 0.53, 0.15],
    [0.25, 0.47, 0.275],
    [0.25, 0.26, 0.275],
  ];
  const behind: Point3[] = [
    [-0.31, 0.24, 0.065],
    [-0.31, 0.5, 0.065],
    [-0.36, 0.545, 0.17],
    [-0.33, 0.48, 0.325],
    [-0.33, 0.27, 0.325],
  ];
  const sideFace = (n: number): Quad => [
    behind[n] as Point3,
    ahead[n] as Point3,
    ahead[n + 1] as Point3,
    behind[n + 1] as Point3,
  ];
  body.both("carbon", facet([0, 1, -0.4], ...sideFace(1)));
  body.both("crimson", pillow(sideFace(2)), pillow(sideFace(3)));
  // The lid over the batteries comes off, and orange cables run to the motor.
  body.both("visor", gap(sideFace(3), 0.5));
  for (const across of [0.06, 0.44, 0.56, 0.94]) {
    body.both(
      "metal",
      stud(sideFace(3), across, 0.2),
      stud(sideFace(3), across, 0.8),
    );
  }
  // Orange is the colour of high voltage, whatever the kart is painted.
  const cable = tube(
    [
      [-0.32, 0.36, 0.22],
      [-0.38, 0.36, 0.22],
      [-0.43, 0.31, 0.2],
      [-0.46, 0.24, 0.19],
    ],
    0.009,
    14,
  );
  body.add(
    "switches",
    tinted("#f0640a", cable),
    tinted("#f0640a", mirrored(cable)),
  );
  body.both(
    "carbon",
    facet(
      [0, -1, 0],
      behind[4] as Point3,
      ahead[4] as Point3,
      ahead[0] as Point3,
      behind[0] as Point3,
    ),
  );
  body.both("carbon", facet([1, 0, 0], ...ahead), facet([-1, 0, 0], ...behind));
  const flank = sideFace(2);
  for (const from of [0.72, 0.8, 0.88]) {
    body.both("chalk", decal(flank, [from, from + 0.045], [0.08, 0.92], -0.16));
  }
  for (const side of [1, -1]) {
    // Read from outside, so it runs backwards along the kart on the left.
    const face = flank.map(([x, y, z]) => [x, side * y, z]) as Quad;
    const size = 0.27 / 679;
    logo(body, {
      at: (x, y) => {
        const along = 0.12 + (x * size) / 0.68;
        const across = side > 0 ? 0.7 - along : along;
        return onFace(face, across, 0.86 - (y * size) / 0.16, 0.004);
      },
      out: outOf(face),
    });
  }

  // Motor cover, between the rear wheels.
  const cover: Point3[] = [
    [-0.42, 0.23, 0.1],
    [-0.42, 0.29, 0.3],
    [-0.44, 0.2, 0.47],
    [-0.44, 0, 0.51],
  ];
  const tail: Point3[] = [
    [-0.83, 0.25, 0.13],
    [-0.855, 0.31, 0.26],
    [-0.8, 0.23, 0.4],
    [-0.8, 0, 0.43],
  ];
  const coverFace = (n: number): Quad => [
    tail[n] as Point3,
    cover[n] as Point3,
    cover[n + 1] as Point3,
    tail[n + 1] as Point3,
  ];
  body.both("carbon", facet([0, 1, -0.2], ...coverFace(0)));
  body.both("crimson", pillow(coverFace(1)), pillow(coverFace(2)));
  for (const across of [0.07, 0.93]) {
    body.both(
      "metal",
      stud(coverFace(1), across, 0.18),
      stud(coverFace(1), across, 0.82),
    );
  }
  body.both("carbon", facet([1, 0, 0.1], ...cover, [-0.42, 0, 0.1]));
  body.both("carbon", facet([-1, 0, 0], ...tail, [-0.83, 0, 0.13]));
  for (const at of [0.2, 0.38, 0.56, 0.74]) {
    body.both(
      "carbon",
      decal(coverFace(2), [at, at + 0.09], [0.2, 0.85], 0.06),
    );
  }
  body.both("chalk", decal(coverFace(1), [0.1, 0.9], [0.4, 0.5]));

  // Two fans pull air over the motor. They are what whirs behind the driver.
  for (const y of [0.14, -0.14]) {
    const at: Point3 = [-0.862, y, 0.275];
    const round = new Matrix4().makeRotationY(Math.PI / 2);
    body.add(
      "metal",
      new TorusGeometry(0.088, 0.011, 10, 40)
        .applyMatrix4(round)
        .translate(...at),
    );
    body.add(
      "suit",
      new CylinderGeometry(0.084, 0.084, 0.004, 32)
        .rotateZ(Math.PI / 2)
        .translate(at[0] + 0.012, y, at[2]),
    );
    for (let blade = 0; blade < 9; blade++) {
      body.add(
        "gunmetal",
        box([0.004, 0.026, 0.062], [0, 0, 0.05])
          .rotateZ(0.6)
          .rotateX((blade / 9) * 2 * Math.PI)
          .translate(at[0] - 0.002, y, at[2]),
      );
    }
    body.add(
      "marking",
      ball([at[0] - 0.004, y, at[2]], [0.014, 0.022, 0.022], 16),
    );
  }
  body.add("tail", box([0.006, 0.46, 0.012], [-0.822, 0, 0.385]));

  // Spoiler, and fins under the tail.
  body.add(
    "carbon",
    ...wing({ x: -0.66, z: 0.6, chord: 0.21, angle: 0.13 }, -0.42, 0.42),
  );
  body.both(
    "crimson",
    plate(
      [
        [-0.64, 0.54],
        [-0.9, 0.53],
        [-0.93, 0.68],
        [-0.72, 0.665],
      ],
      0.425,
      0.008,
    ),
  );
  body.both("gunmetal", rod([-0.72, 0.16, 0.4], [-0.77, 0.18, 0.615], 0.009));
  body.both(
    "carbon",
    ...[0.08, 0.2].map((y) =>
      plate(
        [
          [-0.6, 0.06],
          [-0.92, 0.075],
          [-0.9, 0.14],
          [-0.62, 0.12],
        ],
        y,
        0.005,
      ),
    ),
  );

  // Seat and driver, sitting up.
  addSeat(body, [
    [0.02, 0.13, 0.15],
    [-0.12, 0.09, 0.17],
    [-0.27, 0.1, 0.18],
    [-0.36, 0.19, 0.185],
    [-0.4, 0.36, 0.185],
    [-0.43, 0.54, 0.17],
    [-0.45, 0.64, 0.13],
  ]);
  const head: Point3 = [-0.29, 0, 0.8];
  addHelmet(body, head);
  body.add(
    "suit",
    await suitOver([
      [
        [-0.25, 0.07, 0.23, 0.115],
        [-0.26, 0.07, 0.42, 0.115],
        [-0.275, 0.085, 0.555, 0.09],
      ],
      [
        [-0.28, 0, 0.59, 0.075],
        [-0.29, 0, 0.7, 0.058],
      ],
      [
        [-0.28, 0.155, 0.565, 0.062],
        [-0.19, 0.2, 0.505, 0.051],
        [-0.08, 0.215, 0.43, 0.043],
      ],
      [
        [-0.2, 0.085, 0.2, 0.078],
        [0, 0.125, 0.268, 0.068],
        [0.17, 0.15, 0.32, 0.057],
        [0.36, 0.125, 0.245, 0.052],
        [0.55, 0.1, 0.17, 0.039],
      ],
    ]),
  );
  body.both("crimson", ball([0.6, 0.1, 0.17], [0.07, 0.036, 0.045], 12));
  body.add("gunmetal", rod([0.13, 0, 0.47], [0.5, 0, 0.16], 0.011));
  return body;
}

// ---------------------------------------------------------------- superkart

async function makeSuperkart(): Promise<Part> {
  const body = new Part();
  /** How far painted panels bulge, as a share of their width. */
  const ROUND = 0.07;
  const rear = -cv.chassis.wheelbase / 2;
  const front = -rear;
  /** From the middle underneath, round the outside, to the middle on top. */
  const section = (x: number, ...points: Point2[]) => ({ x, points });
  const layer = (hull: Hull, colours: (Colour | undefined)[]) => {
    colours.forEach((colour, n) => {
      if (!colour) return;
      const isPainted = colour === "crimson";
      body.both(colour, isPainted ? hull.panel(n, 24, 4) : hull.panel(n));
    });
  };
  /** Where the bodywork comes apart, with the fasteners that hold it. */
  const joint = (hull: Hull, x: number, panels: number[]) => {
    for (const n of panels) {
      body.both("visor", hull.gap(n, x));
      body.both(
        "metal",
        hull.stud(n, x - 0.016, 0.25, 0.005),
        hull.stud(n, x - 0.016, 0.78, 0.005),
      );
    }
  };

  const nose = new Hull(
    [
      section(
        1.05,
        [0, 0.055],
        [0.17, 0.055],
        [0.21, 0.085],
        [0.15, 0.115],
        [0, 0.125],
      ),
      section(
        0.9,
        [0, 0.045],
        [0.3, 0.045],
        [0.35, 0.095],
        [0.25, 0.165],
        [0, 0.19],
      ),
      section(
        0.7,
        [0, 0.045],
        [0.33, 0.045],
        [0.38, 0.115],
        [0.26, 0.22],
        [0, 0.255],
      ),
      section(
        0.5,
        [0, 0.045],
        [0.33, 0.045],
        [0.38, 0.135],
        [0.27, 0.29],
        [0, 0.34],
      ),
      section(
        0.3,
        [0, 0.045],
        [0.37, 0.045],
        [0.43, 0.15],
        [0.3, 0.355],
        [0, 0.42],
      ),
    ],
    ROUND,
    [1.05],
  );
  layer(nose, ["carbon", "carbon", "crimson", "crimson"]);
  joint(nose, 0.66, [2, 3]);
  body.both("carbon", nose.end(1.05, 1, 5));
  body.both(
    "chalk",
    nose.stripe(3, [1.04, 0.31], { low: 0.62, high: 0.86 }),
    nose.stripe(2, [0.86, 0.44], { low: 0.3, high: 0.42, lean: -0.06 }),
  );
  body.both("marking", nose.stripe(3, [1.04, 0.31], { low: 0.5, high: 0.56 }));

  // A wide splitter that carries the nose out in front of the wheels.
  body.both(
    "carbon",
    plate(
      [
        [0, 0],
        [0.3, 0],
        [0.3, 0.012],
        [0, 0.012],
      ],
      0,
      0.62,
    ).translate(0.753, 0.31, 0.04),
  );
  const guard = new Hull(
    [
      section(
        1.03,
        [0.2, 0.052],
        [0.52, 0.052],
        [0.58, 0.075],
        [0.5, 0.1],
        [0.2, 0.112],
      ),
      section(
        0.92,
        [0.25, 0.052],
        [0.62, 0.052],
        [0.665, 0.1],
        [0.56, 0.165],
        [0.26, 0.17],
      ),
      section(
        0.78,
        [0.28, 0.052],
        [0.63, 0.052],
        [0.665, 0.13],
        [0.6, 0.235],
        [0.28, 0.21],
      ),
    ],
    ROUND,
    [1.03, 0.78],
  );
  layer(guard, [undefined, "carbon", "crimson", "crimson"]);
  const guardEnd = (x: number): Point3[] =>
    Array.from({ length: 5 }, (_, n) => guard.crease(n, x).toArray() as Point3);
  body.both(
    "carbon",
    facet([1, 0, 0], ...guardEnd(1.03)),
    facet([-1, 0, 0], ...guardEnd(0.78)),
  );
  body.both("light", guard.stripe(2, [1.0, 0.9], { low: 0.35, high: 0.62 }));
  body.both("chalk", guard.stripe(3, [0.9, 0.79], { low: 0.15, high: 0.32 }));

  // The middle is open above the driver.
  const middle = new Hull(
    [
      section(
        0.3,
        [0, 0.045],
        [0.37, 0.045],
        [0.43, 0.15],
        [0.3, 0.355],
        [0, 0.42],
      ),
      section(
        0,
        [0, 0.045],
        [0.38, 0.045],
        [0.44, 0.16],
        [0.325, 0.375],
        [0, 0.42],
      ),
      section(
        -0.42,
        [0, 0.045],
        [0.33, 0.045],
        [0.39, 0.17],
        [0.28, 0.42],
        [0, 0.5],
      ),
    ],
    ROUND,
    [-0.42],
  );
  layer(middle, ["carbon", "carbon", "crimson"]);
  joint(middle, 0.24, [2]);
  const inside = Array.from({ length: 13 }, (_, n) => {
    const x = mix(0.3, -0.42, n / 12);
    const edge = middle.crease(3, x);
    return [
      new Vector3(x, edge.y - 0.004, edge.z - 0.002),
      new Vector3(x, edge.y - 0.02, 0.2),
      new Vector3(x, 0.24, 0.07),
      new Vector3(x, 0, 0.06),
    ];
  });
  body.both("carbon", outwards(sheet(inside), new Vector3(0, -1, 1)));
  body.both(
    "suit",
    tube(
      [0.29, 0.1, -0.1, -0.41].map(
        (x) => middle.crease(3, x).toArray() as Point3,
      ),
      0.011,
    ),
  );

  // Side pods, as wide as the wheels they sit between.
  const pod = new Hull(
    [
      section(
        0.38,
        [0.38, 0.06],
        [0.5, 0.06],
        [0.54, 0.105],
        [0.5, 0.175],
        [0.36, 0.2],
      ),
      section(
        0.15,
        [0.38, 0.05],
        [0.6, 0.05],
        [0.655, 0.125],
        [0.6, 0.255],
        [0.33, 0.3],
      ),
      section(
        -0.15,
        [0.38, 0.05],
        [0.62, 0.05],
        [0.66, 0.135],
        [0.62, 0.285],
        [0.33, 0.335],
      ),
      section(
        -0.4,
        [0.34, 0.06],
        [0.58, 0.06],
        [0.63, 0.145],
        [0.56, 0.275],
        [0.3, 0.35],
      ),
    ],
    ROUND,
    [0.38, -0.4],
  );
  layer(pod, ["carbon", "carbon", "crimson", "crimson"]);
  joint(pod, 0.29, [2, 3]);
  joint(pod, -0.16, [3]);
  const podEnd = (x: number): Point3[] =>
    Array.from({ length: 5 }, (_, n) => pod.crease(n, x).toArray() as Point3);
  body.both(
    "carbon",
    facet([1, 0, 0], ...podEnd(0.38)),
    facet([-1, 0, 0], ...podEnd(-0.4)),
  );
  for (const from of [-0.2, -0.26, -0.32]) {
    body.both("chalk", pod.stripe(2, [from, from - 0.032], { lean: -0.05 }));
  }
  body.both("marking", pod.stripe(1, [0.34, -0.38], { low: 0.75, high: 0.92 }));
  const letters = 0.34 / 679;
  const podPage = pod.page(2, 0.004);
  for (const side of [1, -1]) {
    logo(body, {
      at: (x, y) => {
        // Read from outside, so it runs backwards along the kart on the left.
        const along = side > 0 ? 0.24 - x * letters : -0.1 + x * letters;
        const at = podPage(along, 0.9 - (y * letters) / 0.15);
        return new Vector3(at.x, side * at.y, at.z);
      },
      out: new Vector3(0, side, 0.4),
    });
  }

  // Tail, with a hump behind the driver's head.
  const tail = new Hull(
    [
      section(
        -0.42,
        [0, 0.05],
        [0.29, 0.05],
        [0.34, 0.17],
        [0.26, 0.42],
        [0, 0.5],
      ),
      section(
        -0.68,
        [0, 0.07],
        [0.26, 0.07],
        [0.31, 0.18],
        [0.22, 0.35],
        [0, 0.42],
      ),
      section(
        -0.95,
        [0, 0.11],
        [0.17, 0.11],
        [0.2, 0.17],
        [0.14, 0.25],
        [0, 0.28],
      ),
    ],
    ROUND,
    [-0.42, -0.95],
  );
  layer(tail, ["carbon", "carbon", "crimson", "crimson"]);
  joint(tail, -0.62, [2, 3]);
  body.both("carbon", tail.end(-0.95, -1, 5));
  body.both(
    "carbon",
    facet(
      [1, 0, 0],
      ...(Array.from({ length: 5 }, (_, n) =>
        tail.crease(n, -0.42).toArray(),
      ) as Point3[]),
    ),
  );
  const hump = new Hull(
    [
      section(
        -0.4,
        [0, 0.36],
        [0.13, 0.36],
        [0.135, 0.5],
        [0.07, 0.63],
        [0, 0.65],
      ),
      section(
        -0.6,
        [0, 0.33],
        [0.1, 0.33],
        [0.1, 0.44],
        [0.05, 0.53],
        [0, 0.545],
      ),
      section(
        -0.88,
        [0, 0.26],
        [0.03, 0.26],
        [0.035, 0.29],
        [0.02, 0.315],
        [0, 0.32],
      ),
    ],
    ROUND,
    [-0.4],
  );
  layer(hump, [undefined, "crimson", "crimson", "crimson"]);
  body.both("carbon", hump.end(-0.4, 1, 5));
  body.add("suit", box([0.03, 0.16, 0.14], [-0.385, 0, 0.55], 0.1));
  body.both("chalk", tail.stripe(3, [-0.44, -0.93], { low: 0.05, high: 0.25 }));
  body.add("tail", box([0.006, 0.1, 0.024], [-0.955, 0, 0.21]));

  // The screen that the driver looks over.
  const screen = Array.from({ length: 9 }, (_, n) => {
    const up = n / 8;
    return Array.from({ length: 25 }, (_, m) => {
      const round = mix(-1, 1, m / 24) * 1.45;
      const reach = mix(0.38, 0.2, up ** 1.2);
      const wide = mix(0.3, 0.19, up ** 1.4);
      return new Vector3(
        0.02 + reach * Math.cos(round) - 0.02 * up,
        -wide * Math.sin(round),
        mix(
          0.362 + 0.035 * Math.cos(round),
          0.56 + 0.035 * Math.cos(round),
          up,
        ),
      );
    });
  });
  body.add("visor", ...twoSided(screen));
  body.add(
    "suit",
    tube(
      (screen.at(-1) as Vector3[]).map((point) => point.toArray() as Point3),
      0.005,
      48,
      6,
    ),
  );

  // Two fat pipes, one for each cylinder.
  const pipe: Point2[] = [
    [0.017, 0],
    [0.019, 0.08],
    [0.034, 0.2],
    [0.05, 0.29],
    [0.052, 0.36],
    [0.03, 0.45],
    [0.012, 0.5],
    [0.012, 0.53],
  ];
  body.both(
    "metal",
    turned(pipe, 24)
      .rotateZ(Math.PI / 2)
      .translate(-0.44, 0.385, 0.3),
    tube(
      [
        [-0.44, 0.385, 0.3],
        [-0.38, 0.37, 0.29],
        [-0.34, 0.3, 0.25],
      ],
      0.017,
      16,
    ),
  );
  body.both(
    "gunmetal",
    new CylinderGeometry(0.027, 0.027, 0.13, 18)
      .rotateZ(Math.PI / 2)
      .translate(-1.01, 0.385, 0.3),
    rod([-0.72, 0.3, 0.25], [-0.76, 0.385, 0.3], 0.007),
  );
  body.both(
    "suit",
    new CylinderGeometry(0.016, 0.016, 0.004, 14)
      .rotateZ(Math.PI / 2)
      .translate(-1.076, 0.385, 0.3),
  );

  // Rear wing and axles.
  body.add(
    "crimson",
    ...wing({ x: -0.74, z: 0.66, chord: 0.24, angle: 0.16 }, -0.54, 0.54),
  );
  body.add(
    "carbon",
    ...wing({ x: -0.955, z: 0.72, chord: 0.12, angle: 0.5 }, -0.54, 0.54),
  );
  const side: Point2[] = [
    [-0.7, 0.58],
    [-1.05, 0.56],
    [-1.08, 0.8],
    [-0.9, 0.8],
    [-0.72, 0.72],
  ];
  body.both("crimson", plate(side, 0.545, 0.008));
  body.both(
    "chalk",
    plate(
      [
        [-0.98, 0.575],
        [-1.03, 0.572],
        [-1.05, 0.785],
        [-1.0, 0.785],
      ],
      0.5505,
      0.002,
    ),
  );
  body.both("gunmetal", rod([-0.8, 0.1, 0.33], [-0.84, 0.12, 0.655], 0.01));
  body.add("metal", rod([rear, -0.49, 0.145], [rear, 0.49, 0.145], 0.02, 14));
  body.add("gunmetal", rod([front, -0.5, 0.135], [front, 0.5, 0.135], 0.014));

  // The driver lies back, with little more than a helmet in the wind.
  addHelmet(body, [-0.2, 0, 0.665]);
  body.add(
    "suit",
    await suitOver([
      [
        [0.02, 0.07, 0.24, 0.1],
        [-0.12, 0.07, 0.33, 0.105],
        [-0.22, 0.08, 0.43, 0.085],
      ],
      [
        [-0.23, 0, 0.45, 0.075],
        [-0.21, 0, 0.57, 0.058],
      ],
      [
        [-0.21, 0.15, 0.45, 0.06],
        [-0.12, 0.2, 0.425, 0.05],
        [-0.02, 0.23, 0.39, 0.043],
      ],
      [
        [0, 0.09, 0.2, 0.07],
        [0.16, 0.12, 0.25, 0.062],
        [0.32, 0.13, 0.27, 0.054],
      ],
    ]),
  );
  body.add("gunmetal", rod([0.17, 0, 0.435], [0.45, 0, 0.2], 0.011));
  return body;
}

// ------------------------------------------------------------------ writing

// The rear tyres are bigger. The physics works with the size in between.
const electric = await assemble(
  "Electric_Kart",
  await makeElectric(),
  ev,
  {
    front: makeWheel(0.13, 0.13, 5),
    rear: makeWheel(0.14, 0.17, 5),
    radii: [0.13, 0.14],
  },
  [0.12, 0, 0.51],
  { eyes: [-0.23, 0, 0.82], elbow: [-0.08, 0.215, 0.43] },
);
await writeCar(electric, "kart-electric.glb");

const superkart = await assemble(
  "Superkart",
  await makeSuperkart(),
  cv,
  {
    front: makeWheel(0.135, 0.145, 6),
    rear: makeWheel(0.145, 0.215, 6),
    radii: [0.135, 0.145],
  },
  [0.16, 0, 0.47],
  { eyes: [-0.15, 0, 0.745], elbow: [-0.02, 0.23, 0.39] },
);
await writeCar(superkart, "kart-super.glb");
