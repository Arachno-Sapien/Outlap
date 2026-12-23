// Garages, sheds, the footbridge, floodlights and signs. x runs along a building,
// y across it and z up.
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  type Material,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Circuit } from "./circuit.ts";
import { canvas, GRIME, inMetres, made, seeded, weather } from "./surfaces.ts";

/** From one garage door to the next, and how wide the door is, m. */
const BAY = 6;
const DOOR = 4.4;

type Size = [length: number, width: number, height: number];
type Place = [x: number, y: number, z: number];

/** A box by the middle of its underside. */
const block = (size: Size, [x, y, z]: Place) =>
  new BoxGeometry(...size).translate(x, y, z + size[2] / 2);

const post = (radius: number, height: number, [x, y, z]: Place, sides = 10) =>
  new CylinderGeometry(radius, radius, height, sides)
    .rotateX(Math.PI / 2)
    .translate(x, y, z + height / 2);

/** One mesh out of many shapes, so that it is one draw call. */
function built(shapes: BufferGeometry[], material: Material): Mesh {
  const mesh = new Mesh(mergeGeometries(shapes.map(inMetres)), material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** The same, for shapes that each have a colour of their own. */
function painted(shapes: [BufferGeometry, string][], roughness = 0.5): Mesh {
  const parts = shapes.map(([shape, name]) => {
    const plain = inMetres(shape);
    const { r, g, b } = new Color(name);
    const count = plain.getAttribute("position").count;
    const colours = Array.from({ length: count }, () => [r, g, b]).flat();
    plain.setAttribute("color", new Float32BufferAttribute(colours, 3));
    return plain;
  });
  return built(
    parts,
    new MeshStandardMaterial({ vertexColors: true, roughness }),
  );
}

let logos: Record<"dark" | "light", Promise<HTMLImageElement>> | undefined;
function logoFor(side: "dark" | "light") {
  const load = async (name: string) => {
    const text = await (await fetch(`/brand/outlap-road-${name}.svg`)).text();
    const image = new Image();
    // Not every browser draws a picture that doesn't say how big it is.
    const sized = text.replace("<svg ", '<svg width="679" height="213" ');
    image.src = `data:image/svg+xml,${encodeURIComponent(sized)}`;
    await image.decode();
    return image;
  };
  logos ??= { dark: load("dark"), light: load("light") };
  return logos[side];
}

/** Boards with the game's own name on. */
const BOARDS = [
  ["#a01224", "dark"],
  ["#f1efe8", "light"],
  ["#15171a", "dark"],
] as const;

/** What to put on a board that is `wide` times as long as it is high. */
export function boardPaint(index: number, wide: number): MeshStandardMaterial {
  const [colour, side] = BOARDS[index % BOARDS.length] ?? BOARDS[0];
  const high = 128;
  const { element, context } = canvas(Math.round(high * wide), high);
  context.fillStyle = colour;
  context.fillRect(0, 0, element.width, high);
  const texture = new CanvasTexture(element);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  logoFor(side).then(
    (logo) => {
      const width = high * 0.62 * (679 / 213);
      const left = (element.width - width) / 2;
      context.drawImage(logo, left, high * 0.19, width, high * 0.62);
      texture.needsUpdate = true;
    },
    // A plain board is good enough.
    () => {},
  );
  return new MeshStandardMaterial({ map: texture, roughness: 0.55 });
}

/** A flat picture that stands up and is seen from -y. */
const upright = (width: number, height: number, [x, y, z]: Place) =>
  new PlaneGeometry(width, height).rotateX(Math.PI / 2).translate(x, y, z);
const turnedRound = (shape: BufferGeometry) => shape.rotateZ(Math.PI);

/** The numbers over the doors, all on one picture. */
function numbers(count: number, y: number, z: number): Mesh {
  const { element, context } = canvas(64 * count, 64);
  context.fillStyle = "#f1efe8";
  context.fillRect(0, 0, element.width, 64);
  context.fillStyle = "#17191c";
  context.font = "700 46px system-ui, sans-serif";
  context.textAlign = "center";
  const plates = Array.from({ length: count }, (_, i) => {
    context.fillText(String(i + 1), 64 * i + 32, 49);
    return [false, true].map((isBack) => {
      const x = (i - (count - 1) / 2) * BAY;
      const plate = upright(0.62, 0.62, [isBack ? -x : x, -y, z]);
      const places = plate.getAttribute("uv");
      for (let k = 0; k < places.count; k++) {
        places.setX(k, (i + places.getX(k)) / count);
      }
      return isBack ? turnedRound(plate) : plate;
    });
  });
  const map = new CanvasTexture(element);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return new Mesh(
    mergeGeometries(plates.flat()),
    new MeshStandardMaterial({ map, roughness: 0.6 }),
  );
}

/** What stands about in a garage, against its back wall. */
function clutter(
  x: number,
  side: number,
  back: number,
  random: () => number,
): [BufferGeometry, string][] {
  const things: [BufferGeometry, string][] = [];
  const at = (along: number, out: number, z = 0): Place => [
    x + along,
    side * (back + out),
    z,
  ];
  const cabinet = ["#a01224", "#23496f", "#1c1e21"][Math.floor(random() * 3)];
  if (random() < 0.75) {
    things.push([block([1.5, 0.6, 0.95], at(-1.2, 0.5, 0.1)), cabinet ?? ""]);
    things.push([block([1.52, 0.62, 0.05], at(-1.2, 0.5, 1.05)), "#8f959a"]);
    for (let i = 0; i < 4; i++) {
      const z = 0.22 + i * 0.2;
      things.push([block([1.36, 0.02, 0.03], at(-1.2, 0.81, z)), "#b9bec2"]);
    }
  }
  if (random() < 0.7) {
    for (let i = 0; i < 4; i++) {
      const tyre = post(0.3, 0.24, at(0.7, 0.6, 0.02 + i * 0.25), 20);
      things.push([tyre, "#1a1b1d"]);
      things.push([
        post(0.16, 0.245, at(0.7, 0.6, 0.02 + i * 0.25)),
        "#777d82",
      ]);
    }
  }
  if (random() < 0.5) {
    things.push([block([0.7, 0.5, 1.8], at(1.7, 0.4)), "#c9ccce"]);
  }
  if (random() < 0.35) {
    things.push([block([1.8, 0.7, 0.06], at(0, 2.2, 0.85)), "#6b5138"]);
    for (const [a, b] of [
      [-0.8, 1.95],
      [0.8, 1.95],
      [-0.8, 2.45],
      [0.8, 2.45],
    ] as [number, number][]) {
      things.push([block([0.06, 0.06, 0.85], at(a, b)), "#3a3e44"]);
    }
  }
  return things;
}

/** A row of garages, open or shut on both sides, with a wall down the middle. */
function garages(
  { size, wall }: Circuit["buildings"][number],
  random: () => number,
): Mesh[] {
  const [length, width, height] = size;
  const top = height * 0.8;
  const opening = Math.min(top - 0.7, 3.5);
  const count = Math.floor(length / BAY);
  const middle = (i: number) => (i - (count - 1) / 2) * BAY;
  const front = width / 2 - 0.15;
  const end = (length - count * BAY + BAY - DOOR) / 2;

  const walls = [
    ...[-1, 1].flatMap((side) => [
      block([length, 0.3, top - opening], [0, side * front, opening]),
      ...Array.from({ length: count - 1 }, (_, i) =>
        block(
          [BAY - DOOR, 0.3, opening],
          [middle(i) + BAY / 2, side * front, 0],
        ),
      ),
      ...[-1, 1].map((way) =>
        block(
          [end, 0.3, opening],
          [way * (length / 2 - end / 2), side * front, 0],
        ),
      ),
    ]),
    ...[-1, 1].map((way) =>
      block([0.3, width, top], [way * (length / 2 - 0.15), 0, 0]),
    ),
  ];
  const inside = [
    block([length - 0.6, 0.2, top], [0, 0, 0]),
    block([length - 0.6, width - 0.4, 0.08], [0, 0, 0]),
    block([length - 0.6, width - 0.6, 0.1], [0, 0, top - 0.1]),
    ...Array.from({ length: count - 1 }, (_, i) =>
      block([0.15, width - 0.6, top], [middle(i) + BAY / 2, 0, 0]),
    ),
  ];
  const shutters: BufferGeometry[] = [];
  const trim: [BufferGeometry, string][] = [];
  const lamps: BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    for (const side of [-1, 1]) {
      const [x, y] = [middle(i), side * (front - 0.1)];
      const luck = random();
      const shut = luck < 0.3 ? 1 : luck < 0.5 ? 0.35 + random() * 0.3 : 0.06;
      const low = opening * (1 - shut);
      shutters.push(block([DOOR, 0.05, opening - low], [x, y, low]));
      trim.push([block([DOOR, 0.09, 0.08], [x, y, low]), "#3a3e44"]);
      // The frame round the door, and the box that the shutter rolls into.
      for (const way of [-1, 1]) {
        const edge = x + (way * DOOR) / 2;
        trim.push([
          block([0.1, 0.4, opening], [edge, side * front, 0]),
          "#4a4f55",
        ]);
      }
      trim.push([
        block([DOOR + 0.2, 0.34, 0.36], [x, side * (front - 0.3), opening]),
        "#6d7378",
      ]);
      if (shut === 1) continue;
      trim.push(...clutter(x, side, 0.1, random));
      lamps.push(
        block([1.6, 0.16, 0.06], [x, side * width * 0.25, top - 0.17]),
      );
    }
    if (i % 3 === 1) {
      for (const side of [-1, 1]) {
        const at: Place = [middle(i) + BAY / 2, side * (width / 2 + 0.06), 0];
        trim.push([post(0.055, top, at, 8), "#b9bdbf"]);
      }
    }
  }
  const lit = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff3da,
    emissiveIntensity: 3,
  });
  // The ribs of a shutter lie across it, not up and down.
  const rolled = made("sheet", 0xb4babd, 1.2);
  const door = shutters.map((shape) => {
    const flat = inMetres(shape);
    const places = flat.getAttribute("uv");
    for (let i = 0; i < places.count; i++) {
      places.setXY(i, places.getY(i) * 2.4, places.getX(i) * 0.2);
    }
    return flat;
  });
  const doors = new Mesh(mergeGeometries(door), rolled);
  doors.castShadow = doors.receiveShadow = true;
  return [
    built(walls, weather(made("concrete", wall, 0.7), GRIME)),
    built(inside, made("concrete", 0xb4b3ab, 0.5, { roughness: 0.7 })),
    doors,
    painted(trim),
    ...(lamps.length > 0 ? [built(lamps, lit)] : []),
    numbers(count, width / 2 + 0.012, opening + (top - opening) / 2),
  ];
}

/** Four walls with a door and windows. Wide ones are clad in metal. */
function house(
  { size, wall }: Circuit["buildings"][number],
  random: () => number,
): Mesh[] {
  const [length, width, height] = size;
  const top = height * 0.8;
  const isShed = Math.min(length, width) >= 14;
  const trim: [BufferGeometry, string][] = [];
  const glass: BufferGeometry[] = [];
  for (const [along, out, turn] of [
    [length, width, 0],
    [length, width, 2],
    [width, length, 1],
    [width, length, 3],
  ] as [number, number, number][]) {
    const put = (shape: BufferGeometry) => shape.rotateZ((turn * Math.PI) / 2);
    const count = Math.floor((along - 1) / 3.2);
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * 3.2;
      const y = -out / 2;
      if (i === Math.floor(count / 2) && turn % 2 === 0) {
        const [wide, high] = isShed ? [3, top * 0.62] : [1, 2.1];
        trim.push([put(block([wide, 0.12, high], [x, y, 0])), "#4a5560"]);
        continue;
      }
      if (random() < 0.25) continue;
      const [wide, low, high] = isShed
        ? [2.2, top * 0.72, 0.7]
        : [1.3, 1, 1.15];
      if (low + high > top - 0.1) continue;
      trim.push([
        put(block([wide + 0.16, 0.1, high + 0.16], [x, y, low - 0.08])),
        "#dfe0dc",
      ]);
      glass.push(put(block([wide, 0.14, high], [x, y, low])));
      if (!isShed) {
        const ledge = block(
          [wide + 0.5, 0.5, 0.07],
          [x, y - 0.2, low + high + 0.2],
        );
        trim.push([put(ledge), "#b9b5a8"]);
      }
    }
  }
  const clad = isShed
    ? made("sheet", wall, 1, { roughness: 0.6 })
    : made("concrete", wall, 0.7);
  return [
    built([block([length, width, top], [0, 0, 0])], weather(clad, GRIME)),
    ...(trim.length > 0 ? [painted(trim)] : []),
    ...(glass.length > 0
      ? [
          built(
            glass,
            new MeshStandardMaterial({ color: 0x10161b, roughness: 0.06 }),
          ),
        ]
      : []),
  ];
}

/** Two slopes of ribbed metal that reach out over the walls. */
function roofOf({ size, roof }: Circuit["buildings"][number]): Mesh[] {
  const [length, width, height] = size;
  const [x, y] = [length / 2 + 0.5, width / 2 + 0.7];
  const low = height * 0.8 - 0.05;
  const slope = Math.atan2(height - low, y);
  const long = Math.hypot(height - low, y);
  const sheets = [1, -1].map((side) =>
    inMetres(new BoxGeometry(2 * x, long, 0.05))
      .rotateX(-side * slope)
      .translate(0, (side * y) / 2, (low + height) / 2),
  );
  const cover = new Mesh(
    mergeGeometries(sheets),
    weather(
      made("sheet", roof),
      `float rust = blot(vMetres * vec2(0.11, 0.03)) * blot(vMetres * vec2(0.7, 0.09));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.11, 0.06), 0.5 * smoothstep(0.32, 0.6, rust));
      worn = 0.3 * rust;`,
    ),
  );
  cover.castShadow = cover.receiveShadow = true;
  // The wall under each end of the roof, and the gutters.
  const gables = [1, -1].map((side) => {
    const shape = new BufferGeometry();
    const at = side * (length / 2 - 0.15);
    const corners = [
      // The other way round at the other end, so that both face outwards.
      [at, (-side * width) / 2, low],
      [at, (side * width) / 2, low],
      [at, 0, height - 0.12],
    ].flat();
    shape.setAttribute("position", new Float32BufferAttribute(corners, 3));
    shape.setAttribute("uv", new Float32BufferAttribute([0, 0, 0, 0, 0, 0], 2));
    shape.computeVertexNormals();
    return [shape, "#8f8c82"] as [BufferGeometry, string];
  });
  const gutters = [1, -1].map(
    (side) =>
      [block([2 * x, 0.14, 0.14], [0, side * y, low - 0.09]), "#d5d7d6"] as [
        BufferGeometry,
        string,
      ],
  );
  return [cover, painted([...gables, ...gutters])];
}

export function building(data: Circuit["buildings"][number], index: number) {
  const { at, size, angle } = data;
  const random = seeded(index * 97 + 13);
  const [length, width, height] = size;
  // Short enough bays, and not so wide that it must be a hall.
  const isGarage = length > 30 && width < 14;
  const group = new Group().add(
    ...(isGarage ? garages(data, random) : house(data, random)),
    ...roofOf(data),
  );
  if (length > 60 && isGarage) {
    const [wide, high] = [11, 1.5];
    const boards = [false, true].map((isBack) => {
      const sign = upright(wide, high, [
        0,
        -width / 2 - 0.78,
        height * 0.8 + 0.7,
      ]);
      return isBack ? turnedRound(sign) : sign;
    });
    const sign = new Mesh(mergeGeometries(boards), boardPaint(0, wide / high));
    sign.castShadow = true;
    group.add(sign);
  }
  group.position.set(at[0], at[1], 0);
  group.rotation.z = (angle * Math.PI) / 180;
  return group;
}

/** The footbridge over the start of the lap. */
export function bridge({
  from,
  to,
  width,
  clearance,
}: NonNullable<Circuit["bridge"]>): Group {
  const span = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const length = span + 4;
  const steel: BufferGeometry[] = [];
  const count = Math.round(length / 1.6);
  for (const side of [1, -1]) {
    const y = (side * width) / 2;
    for (const z of [clearance - 0.75, clearance + 0.35, clearance + 1.45]) {
      steel.push(block([length, 0.1, 0.1], [0, y, z]));
    }
    // A truss under the deck, and a railing on top.
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * 1.6;
      steel.push(block([0.06, 0.06, 2.2], [x - 0.8, y, clearance - 0.75]));
      const lean = new BoxGeometry(1.9, 0.05, 0.06)
        .rotateY(i % 2 ? 0.6 : -0.6)
        .translate(x, y, clearance - 0.2);
      steel.push(lean);
    }
    for (const end of [1, -1]) {
      const at: Place = [end * (length / 2 - 0.6), (side * width) / 2.4, 0];
      steel.push(block([0.3, 0.3, clearance - 0.6], at));
    }
  }
  const frame = built(steel, made("sheet", 0xd4d6d8, 0.2, { roughness: 0.45 }));
  const deck = built(
    [block([length, width, 0.2], [0, 0, clearance + 0.15])],
    made("concrete", 0x9d9a90),
  );
  const [wide, high] = [Math.min(12, span * 0.6), 1.25];
  const banners = [false, true].map((isBack) => {
    const at: Place = [0, -width / 2 - 0.09, clearance + 0.55];
    const sign = upright(wide, high, at);
    return isBack ? turnedRound(sign) : sign;
  });
  const banner = new Mesh(mergeGeometries(banners), boardPaint(2, wide / high));
  banner.castShadow = true;
  const group = new Group().add(frame, deck, banner);
  group.position.set((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 0);
  group.rotation.z = Math.atan2(to[1] - from[1], to[0] - from[0]);
  return group;
}

/** Tall poles, each with a frame of lamps at the top. */
export function floodlights(places: Circuit["masts"]): Group {
  const mast: [BufferGeometry, string][] = [
    [
      new CylinderGeometry(0.09, 0.2, 14, 12)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 7),
      "#9aa1a6",
    ],
    [block([0.8, 0.8, 0.35], [0, 0, 0]), "#a9a69c"],
    ...[12.6, 13.3, 14].flatMap((z) => [
      [block([2.6, 0.08, 0.08], [0, 0, z]), "#7d848a"] as [
        BufferGeometry,
        string,
      ],
      ...[-1.1, -0.37, 0.37, 1.1].flatMap(
        (x) =>
          [
            [block([0.46, 0.22, 0.46], [x, 0, z - 0.2]), "#4c5258"],
            [block([0.38, 0.03, 0.38], [x, 0.12, z - 0.16]), "#e9edf0"],
          ] as [BufferGeometry, string][],
      ),
    ]),
  ];
  const model = painted(mast, 0.4);
  const group = new Group();
  places.forEach(([x, y], index) => {
    const copy = model.clone();
    copy.position.set(x, y, 0);
    copy.rotation.z = index;
    group.add(copy);
  });
  return group;
}
