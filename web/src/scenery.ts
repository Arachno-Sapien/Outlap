// Everything round a track that stands still.
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  type Texture,
  Vector2,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { boardPaint, bridge, building, floodlights } from "./buildings.ts";
import {
  bulge,
  type Circuit,
  KERB,
  Lap,
  pitLane,
  standing,
  strip,
  TYRE,
  toPoint,
} from "./circuit.ts";
import { plants } from "./plants.ts";
import { HORIZON } from "./sky.ts";
import {
  canvas,
  GRIME,
  made,
  OLD_TARMAC,
  photo,
  seeded,
  weather,
  wornPaint,
} from "./surfaces.ts";
import { fenced, isInside, type Point, type Track } from "./track.ts";

const WALL = { height: 0.9, thickness: 0.18 };

const GROWS: Record<string, string> = {
  palms: "#5d6b3a",
  orchard: "#7d7a4b",
  soil: "#a8785a",
  green: "#7c8f5a",
  grass: "#84825c",
  dry: "#94896a",
  sand: "#cbb593",
  earth: "#b58d64",
  ploughed: "#98805d",
};

/** How far along the track each row of a ribbon is, and how far across, -1 to 1. */
interface Lanes {
  along: number[];
  a: number;
  b: number;
}

/** A sheet between two lines with as many points as each other. */
function ribbon(
  a: Point[],
  b: Point[],
  height: number | [a: number, b: number],
  colourOf?: (index: number) => Color,
  lanes?: Lanes,
): BufferGeometry {
  const [high, higher] = typeof height === "number" ? [height, height] : height;
  const [corners, colours, places, lane]: number[][] = [[], [], [], []];
  for (let i = 1; i < a.length; i++) {
    const row = (points: Point[], z: number, across: number, k: number) => ({
      ...(points[k] as Point),
      z,
      across,
      along: lanes?.along[k] ?? 0,
    });
    const [p, r] = [i - 1, i].map((k) => row(a, high, lanes?.a ?? 0, k));
    const [q, s] = [i - 1, i].map((k) => row(b, higher, lanes?.b ?? 0, k));
    if (!p || !q || !r || !s) continue;
    // Anticlockwise from above, or the light would come from underneath.
    const turn = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const colour = colourOf?.(i);
    for (const { x, y, z, across, along } of turn > 0
      ? [p, q, r, r, q, s]
      : [p, r, q, r, s, q]) {
      corners?.push(x, y, z);
      places?.push(x, y);
      lane?.push(across, along);
      if (colour) colours?.push(colour.r, colour.g, colour.b);
    }
  }
  const shape = new BufferGeometry();
  const set = (name: string, values: number[] = [], size = 3) =>
    shape.setAttribute(name, new Float32BufferAttribute(values, size));
  set("position", corners);
  set("uv", places, 2);
  set("lane", lane, 2);
  if (colours && colours.length > 0) set("color", colours);
  shape.computeVertexNormals();
  return shape;
}

/** Seen from above, whichever way round its corners go. */
const flat = (shape: BufferGeometry, material: MeshStandardMaterial) => {
  material.side = DoubleSide;
  const mesh = new Mesh(shape, material);
  mesh.receiveShadow = true;
  return mesh;
};

function patch(
  outline: Point[],
  height: number,
  material: MeshStandardMaterial,
): Mesh {
  const shape = new Shape();
  outline.forEach(({ x, y }, index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  return flat(new ShapeGeometry(shape).translate(0, 0, height), material);
}

/** Fields, dirt and roads, painted on one big picture of the land. */
function land(circuit: Circuit, lap: Lap, shaded: Point[]): Mesh {
  const { x: west, y: south, width: wide, height: high } = circuit.land;
  const scale = 2048 / wide;
  const { element, context } = canvas(2048, Math.round(high * scale));
  const to = ({ x, y }: Point): [number, number] => [
    (x - west) * scale,
    (south + high - y) * scale,
  ];
  const outline = (points: Point[]) => {
    context.beginPath();
    for (const point of points) context.lineTo(...to(point));
  };
  context.fillStyle = "#8b8262";
  context.fillRect(0, 0, element.width, element.height);
  // Only the shadow of each field is drawn, because that has soft edges.
  const { width } = element;
  context.save();
  context.shadowOffsetX = width;
  context.shadowBlur = 5 * scale;
  context.translate(-width, 0);
  for (const [grows, corners] of circuit.fields) {
    context.shadowColor = GROWS[grows] ?? "#8b8262";
    outline(corners.map(toPoint));
    context.fill();
  }
  context.restore();
  const random = seeded(11);
  for (let i = 0; i < 2600; i++) {
    const [x, y] = [random() * element.width, random() * element.height];
    const radius = 4 + random() * 26;
    const blot = context.createRadialGradient(x, y, 0, x, y, radius);
    const colour =
      random() < 0.45
        ? "158 116 84"
        : random() < 0.6
          ? "88 98 48"
          : "150 138 92";
    blot.addColorStop(0, `rgb(${colour} / 0.28)`);
    blot.addColorStop(1, `rgb(${colour} / 0)`);
    context.fillStyle = blot;
    context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }
  // Bare earth beside the track, where cars run wide and grass gets worn off.
  const places = lap.steps(0, lap.length, 6);
  context.lineJoin = "round";
  for (const [width, colour] of [
    [1.26 * circuit.clear, "rgb(128 126 84 / 0.55)"],
    [0.78 * circuit.clear, "rgb(166 138 106 / 0.5)"],
  ] as [number, string][]) {
    outline(places.map((at) => lap.at(at)));
    context.lineWidth = width * scale;
    context.strokeStyle = colour;
    context.stroke();
  }
  for (const { width, line } of circuit.roads) {
    outline(line.map(toPoint));
    context.lineWidth = width * scale;
    context.strokeStyle = "#77736b";
    context.stroke();
  }
  // The sky can't get in under a tree or close to a wall.
  for (const place of shaded) {
    const [x, y] = to(place);
    const radius = 2.6 * scale;
    const shade = context.createRadialGradient(x, y, 0, x, y, radius);
    shade.addColorStop(0, "rgb(30 26 14 / 0.6)");
    shade.addColorStop(1, "rgb(30 26 14 / 0)");
    context.fillStyle = shade;
    context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }
  context.shadowColor = "rgb(26 22 14 / 0.8)";
  context.shadowBlur = 2.4 * scale;
  context.fillStyle = "rgb(60 54 42)";
  for (const { at, size, angle } of circuit.buildings) {
    context.save();
    context.translate(...to(toPoint(at)));
    context.rotate((-angle * Math.PI) / 180);
    const [length, width] = [size[0] * scale, size[1] * scale];
    context.fillRect(-length / 2, -width / 2, length, width);
    context.restore();
  }
  const texture = new CanvasTexture(element);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  // Everything on the ground is placed in metres.
  texture.repeat.set(1 / wide, 1 / high);
  texture.offset.set(-west / wide, -south / high);

  const bumps = photo("earth", "-bumps");
  const material = weather(
    new MeshStandardMaterial({
      map: texture,
      normalMap: bumps,
      normalScale: new Vector2(0.9, 0.9),
      roughness: 1,
    }),
    // The picture is 30 to 75 cm a pixel, so photographs add what is finer.
    `#ifdef PLAIN
      diffuseColor.rgb *= 0.55 + 0.75 * texture2D(earth, vMetres / 4.0).g / 0.19;
    #else
    vec3 broad = diffuseColor.rgb;
    float patchy = blot(vMetres / 23.0) * 0.6 + blot(vMetres.yx / 5.3) * 0.4;
    vec3 bare = texture2D(earth, vMetres / 4.0).rgb;
    bare = mix(bare, texture2D(earth, vMetres.yx / 13.7).rgb, 0.4) / 0.19;
    vec3 grown = mix(texture2D(grass, vMetres / 2.0).rgb, texture2D(grass, vMetres.yx / 7.3).rgb, 0.4) / 0.052;
    float green = smoothstep(-0.03, 0.035, broad.g - 0.86 * broad.r + 0.09 * (patchy - 0.45));
    float light = dot(broad, vec3(0.3, 0.6, 0.1));
    diffuseColor.rgb = mix(mix(broad * bare.g / 0.95, light * bare, 0.45), mix(broad * grown.g / 0.85, light * grown, 0.3), green);
    diffuseColor.rgb *= 0.72 + 0.56 * patchy;
    #endif`,
    { earth: photo("earth"), grass: photo("grass") },
  );
  const shape = new PlaneGeometry(wide, high).translate(
    west + wide / 2,
    south + high / 2,
    -0.03,
  );
  const places2 = shape.getAttribute("uv");
  const at = shape.getAttribute("position");
  for (let i = 0; i < at.count; i++) places2.setXY(i, at.getX(i), at.getY(i));
  const mesh = new Mesh(shape, material);
  mesh.receiveShadow = true;
  return mesh;
}

/** Metres of track that one picture of its marks covers, before it repeats. */
const MARKED = 96;

/**
 * What years of racing leave on a track, seen from above with the left edge on the
 * left: rubber in red, newer patches in green, joints and cracks in blue.
 */
function marks(): Texture {
  sharedMarks ??= makeMarks();
  return sharedMarks;
}
/** One for all tracks, so that none leaves its own behind. */
let sharedMarks: Texture | undefined;

function makeMarks(): Texture {
  const [wide, high] = [512, 2048];
  const { element, context } = canvas(wide, high);
  const random = seeded(61);
  context.fillStyle = "#000";
  context.fillRect(0, 0, wide, high);
  context.globalCompositeOperation = "lighter";
  /** Drawn again above and below, so that the picture has no ends. */
  const again = (draw: () => void) => {
    for (const shift of [-high, 0, high]) {
      context.save();
      context.translate(0, shift);
      draw();
      context.restore();
    }
  };
  // Most cars take the same line, which gets darker in two broad bands.
  for (const [middle, width, strength] of [
    [0.5, 0.36, 0.34],
    [0.42, 0.08, 0.3],
    [0.58, 0.08, 0.3],
  ] as [number, number, number][]) {
    const [left, right] = [(middle - width) * wide, (middle + width) * wide];
    const band = context.createLinearGradient(left, 0, right, 0);
    band.addColorStop(0, "rgb(255 0 0 / 0)");
    band.addColorStop(0.5, `rgb(255 0 0 / ${strength})`);
    band.addColorStop(1, "rgb(255 0 0 / 0)");
    context.fillStyle = band;
    context.fillRect(left, 0, right - left, high);
  }
  for (let i = 0; i < 90; i++) {
    // Left by one wheel or by two, a car's width apart.
    const x = (0.5 + (random() + random() + random() - 1.5) * 0.55) * wide;
    const [y, long] = [random() * high, 60 + random() * 620];
    const drift = (random() - 0.5) * 50;
    const strength = 0.1 + random() * 0.32;
    const pair = random() < 0.6 ? [0, 0.1 * wide] : [0];
    again(() => {
      for (const side of pair) {
        const fade = context.createLinearGradient(0, y, 0, y + long);
        fade.addColorStop(0, "rgb(255 0 0 / 0)");
        fade.addColorStop(0.2, `rgb(255 0 0 / ${strength})`);
        fade.addColorStop(1, "rgb(255 0 0 / 0)");
        context.strokeStyle = fade;
        context.lineWidth = 3 + (i % 5);
        context.beginPath();
        context.moveTo(x + side, y);
        context.quadraticCurveTo(
          x + side,
          y + long / 2,
          x + side + drift,
          y + long,
        );
        context.stroke();
      }
    });
  }
  for (let i = 0; i < 7; i++) {
    const [x, y] = [random() * 0.8 * wide, random() * high];
    const [across, long] = [
      (0.12 + random() * 0.2) * wide,
      60 + random() * 190,
    ];
    again(() => {
      context.fillStyle = `rgb(0 ${110 + random() * 120} 0)`;
      context.fillRect(x, y, across, long);
      context.strokeStyle = "rgb(0 0 255 / 0.8)";
      context.lineWidth = 2;
      context.strokeRect(x, y, across, long);
    });
  }
  // The joints between the strips that a paver lays.
  context.strokeStyle = "rgb(0 0 255 / 0.55)";
  context.lineWidth = 1.4;
  for (const x of [0.27, 0.51, 0.74]) {
    context.beginPath();
    for (let y = 0; y <= high; y += 16) {
      context.lineTo(x * wide + 1.6 * Math.sin((y / high) * 6.2832 * 9), y);
    }
    context.stroke();
  }
  // Cracks wander across, and have been filled with tar.
  for (let i = 0; i < 9; i++) {
    const start = { x: random() * wide, y: random() * high };
    const steps = Array.from({ length: 10 + Math.floor(random() * 16) }, () => [
      14 + random() * 10,
      (random() - 0.5) * 26,
    ]);
    again(() => {
      context.strokeStyle = "rgb(0 0 255 / 0.75)";
      context.lineWidth = 1.7;
      context.beginPath();
      let { x, y } = start;
      context.moveTo(x, y);
      for (const [dx = 0, dy = 0] of steps) {
        x += i % 2 ? dx : dy * 0.5;
        y += i % 2 ? dy : dx * 1.4;
        context.lineTo(x, y);
      }
      context.stroke();
    });
  }
  const texture = new CanvasTexture(element);
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

const RACED_ON = `${OLD_TARMAC}
  vec3 mark = texture2D(marks, vec2(0.5 - 0.5 * vLane.x, vLane.y / ${MARKED.toFixed(1)})).rgb;
  float rubber = min(mark.r * (0.55 + 0.9 * blot(vec2(vLane.y / 131.0, 0.3))), 1.0);
  diffuseColor.rgb *= 1.0 - 0.66 * rubber;
  diffuseColor.rgb *= 1.0 - 0.34 * mark.g;
  diffuseColor.rgb *= 1.0 - 0.6 * mark.b;
  worn -= 0.24 * rubber + 0.1 * mark.g + 0.25 * mark.b;
  // Dust that cars throw to the sides and nobody drives away again.
  float dusty = smoothstep(0.7, 1.08, abs(vLane.x) + 0.34 * (blot(vMetres / 6.1) - 0.45));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.215, 0.15), 0.5 * dusty);
  worn += 0.2 * dusty;`;

/** Painted and driven on, with tyre marks across it. */
const SCUFFED = `
  float scuffs = blot(vMetres / 3.7) * blot(vMetres.yx / 11.0);
  diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(0.12, 0.6, scuffs);
  diffuseColor.rgb *= 0.74 + 0.46 * blot(vMetres / 29.0);`;

/** The road, what is painted on it and what lies beside it. */
function road(circuit: Circuit, lap: Lap): Object3D[] {
  const places = lap.steps(0, lap.length, 2);
  const edge = (side: "left" | "right", out: number) =>
    places.map((at) => lap.beside(at, side, out));
  const tarmac = (color: number) => made("tarmac", color, 0.7);
  const surface = new Mesh(
    ribbon(edge("left", 0.1), edge("right", 0.1), 0.012, undefined, {
      along: places,
      a: 1,
      b: -1,
    }),
    weather(tarmac(0x6d6a63), RACED_ON, { marks: marks() }),
  );
  surface.name = "road";
  surface.receiveShadow = true;

  const concrete = circuit.runoffs.map((runoff) => {
    const { inner, outer } = strip(lap, runoff, bulge(runoff[3]));
    return ribbon(inner, outer, 0.006);
  });
  const [dark, pale] = circuit.paint.kerbs.map((name) => new Color(name)) as [
    Color,
    Color,
  ];
  const kerbs = circuit.kerbs.flatMap(([from, to, side]) => {
    const along = lap.steps(from, to, 1.2);
    const line = (out: number) => along.map((at) => lap.beside(at, side, out));
    const stripes = (index: number) => (index % 2 ? dark : pale);
    // Up a gentle ramp from the road, and down a steep one to the grass.
    const steps: Point2[] = [
      [0.02, 0.012],
      [0.3, 0.028],
      [KERB - 0.12, 0.04],
      [KERB, -0.03],
    ];
    return steps.slice(1).map(([out, high], i) => {
      const [before, low] = steps[i] as Point2;
      return ribbon(line(before), line(out), [low, high], stripes);
    });
  });

  const paint: BufferGeometry[] = [];
  const bar = (
    at: number,
    side: "left" | "right",
    from: number,
    to: number,
    length: number,
  ) => {
    const line = [at, at + length];
    paint.push(
      ribbon(
        line.map((place) => lap.beside(place, side, from)),
        line.map((place) => lap.beside(place, side, to)),
        0.022,
      ),
    );
  };
  const across = (at: number) => lap.at(at).left + lap.at(at).right;
  bar(-0.3, "left", 0, -across(0), 0.5);
  for (const at of circuit.hatches) {
    bar(at, "left", 0, -across(at), 0.25);
    bar(at + 3, "left", 0, -across(at), 0.15);
    for (let from = 0.5; from < across(at) - 0.8; from += 1) {
      bar(at + 0.6, "left", -from, -from - 0.5, 2.1);
    }
  }
  const { first, gap, slots, out, width } = circuit.grid;
  const [near, far] = [width / 2 - out, -width / 2 - out];
  for (let slot = 0; slot < slots; slot++) {
    const side = slot % 2 ? "left" : "right";
    const front = -first - (slot * gap) / 2;
    bar(front, side, near, far, 0.15);
    bar(front - 1.2, side, far + 0.1, far - 0.05, 1.2);
    bar(front - 1.2, side, near + 0.05, near - 0.1, 1.2);
  }
  const layers = [
    ...circuit.old.map((corners) =>
      patch(corners.map(toPoint), 0, weather(tarmac(0x84817b), OLD_TARMAC)),
    ),
    ...(circuit.pits
      ? [
          patch(
            pitLane(circuit, lap),
            0.003,
            weather(tarmac(0x6e6b63), OLD_TARMAC),
          ),
        ]
      : []),
    ...(concrete.length > 0
      ? [
          flat(
            mergeGeometries(concrete),
            weather(made("concrete", 0xb7b0a0, 0.8), SCUFFED),
          ),
        ]
      : []),
    surface,
    flat(
      mergeGeometries(kerbs),
      weather(
        made("concrete", 0xffffff, 0.8, { vertexColors: true, roughness: 0.7 }),
        SCUFFED,
      ),
    ),
    flat(mergeGeometries(paint), wornPaint()),
  ];
  // They lie within millimetres of each other, which is too close to tell apart
  // from far away, so each is told to win over the ones before it.
  layers.forEach((layer, index) => {
    const material = layer.material as MeshStandardMaterial;
    material.polygonOffset = true;
    material.polygonOffsetFactor = material.polygonOffsetUnits =
      -(index + 1) / 2;
  });
  return layers;
}
type Point2 = [x: number, y: number];

/** Where everything grows. */
function greenery(circuit: Circuit, lap: Lap) {
  const random = seeded(23);
  const middle = lap.steps(0, lap.length, 4).map((at) => lap.at(at));
  const blocks = circuit.buildings.map(({ at, size }) => ({
    at: toPoint(at),
    reach: size[0] / 2 + 4,
  }));
  const { clear } = circuit;
  const fence = circuit.fence?.map(toPoint);
  const isFree = (point: Point, room: number) =>
    !(fence && isInside(fence, point)) &&
    middle.every(({ x, y }) => Math.hypot(x - point.x, y - point.y) > room) &&
    blocks.every(
      ({ at, reach }) => Math.hypot(at.x - point.x, at.y - point.y) > reach,
    ) &&
    circuit.roads.every(({ line }) =>
      line.every(([x, y]) => Math.hypot(x - point.x, y - point.y) > 9),
    );
  const [palms, trees, bushes, tufts]: Point[][] = [[], [], [], []];
  for (const [grows, corners] of circuit.fields) {
    const outline = corners.map(toPoint);
    const [xs, ys] = [outline.map(({ x }) => x), outline.map(({ y }) => y)];
    const [left, low] = [Math.min(...xs), Math.min(...ys)];
    const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - low];
    // How many to try for each hectare.
    const dense = { palms: 130, orchard: 90, dry: 11, grass: 16 }[grows] ?? 5;
    const count = Math.min(420, ((width * height) / 10_000) * dense);
    for (let i = 0; i < count; i++) {
      const place = { x: left + random() * width, y: low + random() * height };
      if (!isInside(outline, place) || !isFree(place, clear)) continue;
      if (grows === "palms") palms?.push(place);
      else if (grows === "orchard" || random() < 0.45) trees?.push(place);
      else bushes?.push(place);
    }
  }
  trees?.push(...circuit.trees.map(toPoint));
  // Scrub along the outside of the barriers.
  for (const at of lap.steps(0, lap.length, 9)) {
    const place = lap.beside(
      at + random() * 6,
      "left",
      clear - 3 + random() * 20,
    );
    if (isFree(place, clear - 2))
      (random() < 0.5 ? trees : bushes)?.push(place);
  }
  const old = circuit.old.map((corners) => corners.map(toPoint));
  // Grass that nobody mows, thickest along the edge of the track.
  const isPaved = (at: number, side: "left" | "right", out: number) =>
    circuit.runoffs.some(([from, to, where, width]) => {
      const share = (at - from) / (to - from);
      if (where !== side || share < 0 || share > 1) return false;
      return out < bulge(width)(share) + 0.2;
    }) ||
    circuit.kerbs.some(
      ([from, to, where]) =>
        where === side && at > from - 1 && at < to + 1 && out < KERB + 0.4,
    ) ||
    (side === "left" &&
      circuit.pits !== undefined &&
      (at > circuit.pits[0] || at < circuit.pits[1]));
  for (const at of lap.steps(0, lap.length, 0.5)) {
    for (const side of ["left", "right"] as const) {
      for (let i = 0; i < 4; i++) {
        const out = 0.12 + 7 * random() ** 2.2;
        // It grows in clumps.
        if (random() < 0.35 + 0.35 * Math.sin(at / 5.7 + out)) continue;
        const place = lap.beside(at + random() * 0.5, side, out);
        if (isPaved(at, side, out)) continue;
        // A few weeds come up through the cracks of old tarmac.
        const isOld = old.some((outline) => isInside(outline, place));
        if (isOld && random() < 0.88) continue;
        const isOnRoad = middle.some(
          ({ x, y, left, right }) =>
            Math.hypot(x - place.x, y - place.y) < Math.min(left, right) - 0.1,
        );
        if (!isOnRoad) tufts?.push(place);
      }
    }
  }
  return {
    shaded: [...(trees ?? []), ...(palms ?? [])],
    grown: [
      ...plants("palm", palms ?? [], random),
      ...plants("tree", trees ?? [], random),
      ...plants("bush", bushes ?? [], random),
      ...plants("grass", tufts ?? [], random),
    ],
  };
}

/** A circuit's land, road and buildings, in the axes of its track. */
export function makeCircuit(track: Track): Group {
  const { circuit, origin } = track;
  const group = new Group();
  if (!circuit || !origin) return group;
  const lap = new Lap(circuit);
  const { shaded, grown } = greenery(circuit, lap);
  group.add(
    land(circuit, lap, shaded),
    ...road(circuit, lap),
    ...circuit.buildings.map(building),
    ...(circuit.bridge ? [bridge(circuit.bridge)] : []),
    ...(circuit.masts.length > 0 ? [floodlights(circuit.masts)] : []),
    ...(circuit.tyres.length > 0 ? [tyreWalls(circuit, lap)] : []),
    ...grown,
  );
  // The circuit is measured from its own origin, and the car starts at 0, 0.
  const [sin, cos] = [Math.sin(origin.heading), Math.cos(origin.heading)];
  group.rotation.z = -origin.heading;
  group.position.set(
    -(origin.x * cos + origin.y * sin),
    -(origin.y * cos - origin.x * sin),
    0,
  );
  return group;
}

/** Dry ground that nobody waters, with grass where some rain collects. */
const DRY = `
  vec3 broad = diffuseColor.rgb;
  float patchy = blot(vMetres / 47.0) * 0.6 + blot(vMetres.yx / 11.3) * 0.4;
  vec3 grown = texture2D(grass, vMetres / 2.0).rgb / 0.052 * vec3(0.27, 0.235, 0.105);
  diffuseColor.rgb = mix(broad, grown, 0.75 * smoothstep(0.36, 0.62, patchy));
  diffuseColor.rgb *= 0.72 + 0.56 * blot(vMetres / 131.0);`;

/** A yard laid in strips, with tar in the joints and oil where cars have stood. */
const YARD = `${OLD_TARMAC}
  vec2 strip = (vMetres + 0.5 * blot(vMetres / 9.0)) / vec2(17.0, 6.0);
  vec2 off = (0.5 - abs(fract(strip) - 0.5)) * vec2(17.0, 6.0);
  vec2 blur = fwidth(vMetres) + 0.012;
  vec2 joint = (1.0 - smoothstep(vec2(0.0), blur, off - 0.018)) * 0.03 / blur;
  float tar = min(max(joint.x, joint.y), 1.0);
  float oil = smoothstep(0.62, 0.8, blot(vMetres / 7.3)) * smoothstep(0.4, 0.7, blot(vMetres / 31.0));
  diffuseColor.rgb *= 1.0 - 0.55 * tar - 0.4 * oil * (1.0 - tar);
  worn -= 0.2 * tar + 0.25 * oil;`;

/** Only the rubber on a track, for laying over other tarmac. */
const RUBBERED = `
  vec3 mark = texture2D(marks, vec2(0.5 - 0.5 * vLane.x, vLane.y / ${MARKED.toFixed(1)})).rgb;
  diffuseColor.a = 0.62 * min(mark.r * (0.4 + blot(vec2(vLane.y / 131.0, 0.3))), 1.0);`;

/**
 * The test ground for a track that is laid out with cones: a fenced yard of old
 * tarmac with garages beside it, as big as the track needs.
 */
export function makeLot(track: Track): Group {
  const group = new Group();
  const corners = (fenced(track).barriers ?? []).flat();
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  /** The yard and this much round it, laid out in metres. */
  const slab = (
    room: number,
    height: number,
    material: MeshStandardMaterial,
  ) => {
    const shape = new PlaneGeometry(
      right - left + 2 * room,
      high - low + 2 * room,
    );
    shape.translate((left + right) / 2, (low + high) / 2, height);
    const [at, places] = [
      shape.getAttribute("position"),
      shape.getAttribute("uv"),
    ];
    for (let i = 0; i < at.count; i++) places.setXY(i, at.getX(i), at.getY(i));
    return flat(shape, material);
  };
  const APRON = 3;
  const land = weather(made("earth", 0x9a8154, 0.9), DRY, {
    grass: photo("grass"),
  });
  group.add(
    slab(900, -0.03, land),
    slab(APRON, 0, weather(made("tarmac", 0x6a6760, 0.7), YARD)),
  );

  // Cars have driven this course before.
  const driven = track.lanes.map(({ line, halfWidth }) => {
    const beside = (side: 1 | -1) =>
      line.map((at, i) => {
        const [from, to] = [line[i - 1] ?? at, line[i + 1] ?? at];
        const [dx, dy] = [to.x - from.x, to.y - from.y];
        const reach = (side * halfWidth) / (Math.hypot(dx, dy) || 1);
        return { x: at.x - dy * reach, y: at.y + dx * reach };
      });
    let gone = 0;
    const along = line.map((at, i) => {
      const from = line[i - 1] ?? at;
      gone += Math.hypot(at.x - from.x, at.y - from.y);
      return gone;
    });
    return ribbon(beside(1), beside(-1), 0.006, undefined, {
      along,
      a: 1,
      b: -1,
    });
  });
  const rubber = new MeshStandardMaterial({
    color: 0x0c0c0d,
    transparent: true,
    roughness: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  if (driven.length > 0) {
    const laid = weather(rubber, RUBBERED, { marks: marks() });
    group.add(flat(mergeGeometries(driven), laid));
  }

  // Garages along one side, two sheds, and lights at the corners.
  const [middle, back] = [(left + right) / 2, high + 17];
  const plots: Circuit["buildings"] = [
    {
      at: [middle, back],
      size: [49, 9, 5.5],
      angle: 0,
      roof: "#a9bfd0",
      wall: "#d9d3c4",
    },
    {
      at: [middle + 47, back + 6],
      size: [22, 15, 7.5],
      angle: 0,
      roof: "#b3b1a6",
      wall: "#8f9ca6",
    },
    {
      at: [left - 16, low + 6],
      size: [10, 6, 3.6],
      angle: 90,
      roof: "#b0664a",
      wall: "#d8cdb8",
    },
  ];
  group.add(...plots.map(building));
  const OFF = 2.2;
  group.add(
    floodlights([
      [left - OFF, low - OFF],
      [right + OFF, low - OFF],
      [right + OFF, high + OFF],
      [left - OFF, high + OFF],
    ]),
  );

  const random = seeded(29);
  /** Somewhere outside the fence, between these distances from it. */
  const outside = (near: number, far: number): Point => {
    const [wide, deep] = [right - left, high - low];
    const out = near + (far - near) * random();
    const at = random() * 2 * (wide + deep);
    if (at < wide) return { x: left + at, y: low - out };
    if (at < 2 * wide) return { x: left + at - wide, y: high + out };
    if (at < 2 * wide + deep) return { x: left - out, y: low + at - 2 * wide };
    return { x: right + out, y: low + at - 2 * wide - deep };
  };
  const isFree = ({ x, y }: Point) =>
    plots.every(({ at, size }) => {
      const reach = Math.max(size[0], size[1]) / 2 + 3;
      return (
        Math.abs(x - at[0]) > reach || Math.abs(y - at[1]) > size[1] / 2 + 6
      );
    });
  const scatter = (count: number, near: number, far: number) =>
    Array.from({ length: count }, () => outside(near, far)).filter(isFree);
  const round = 2 * (right - left + high - low);
  group.add(
    ...plants("tree", scatter(Math.min(round / 5, 260), 9, 110), random),
    ...plants("palm", scatter(Math.min(round / 14, 90), 40, 150), random),
    ...plants("bush", scatter(Math.min(round / 4, 260), 5, 80), random),
    ...plants(
      "grass",
      scatter(Math.min(round * 7, 9000), APRON + 0.2, 12),
      random,
    ),
  );
  return group;
}

/** Low walls the car can't get through, with a wire fence on the tall ones. */
export function makeBarriers(track: Track): Group {
  const group = new Group();
  const [corners, colours, places]: number[][] = [[], [], []];
  const [wire, holes]: number[][] = [[], []];
  const posts: Point[] = [];
  const boards: BufferGeometry[][] = [[], [], []];
  const [grey, white, red] = [
    new Color(0xb5b2a8),
    new Color(0xeeece4),
    new Color(0xa51d29),
  ];
  type Corner = [point: Point, z: number, along: number];
  const side = (a: Corner, b: Corner, c: Corner, d: Corner, colour: Color) => {
    for (const [{ x, y }, z, along] of [a, b, c, a, c, d]) {
      corners?.push(x, y, z);
      places?.push(along, z);
      colours?.push(colour.r, colour.g, colour.b);
    }
  };
  const { circuit, origin } = track;
  /** A garage can stand on the line, and has walls of its own. */
  const isIndoors = ({ x, y }: Point) => {
    if (!circuit || !origin) return false;
    const [sin, cos] = [Math.sin(origin.heading), Math.cos(origin.heading)];
    const [east, north] = [
      origin.x + x * cos - y * sin,
      origin.y + x * sin + y * cos,
    ];
    return circuit.buildings.some(({ at, size, angle }) => {
      const turn = (-angle * Math.PI) / 180;
      const [dx, dy] = [east - at[0], north - at[1]];
      const along = dx * Math.cos(turn) - dy * Math.sin(turn);
      const across = dx * Math.sin(turn) + dy * Math.cos(turn);
      return Math.abs(along) < size[0] / 2 && Math.abs(across) < size[1] / 2;
    });
  };
  const fences = circuit?.barriers ? 2 : 1;
  const band = WALL.height * 0.72;
  (track.barriers ?? []).forEach((line, index) => {
    let along = 0;
    line.slice(1).forEach((b, i) => {
      const a = line[i] as Point;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const pieces = Math.max(1, Math.round(length / 4));
      const [dx, dy] = [(b.x - a.x) / length, (b.y - a.y) / length];
      const off = WALL.thickness / 2;
      for (let k = 0; k < pieces; k++) {
        // The blocks don't quite touch, which leaves a dark line in between.
        const gap = 0.012 / (length / pieces);
        const at = (share: number, out: number) => ({
          x: a.x + (b.x - a.x) * share - dy * out,
          y: a.y + (b.y - a.y) * share + dx * out,
        });
        const [from, to] = [(k + gap) / pieces, (k + 1 - gap) / pieces];
        const [start, end] = [along, along + length / pieces];
        along = end;
        if (isIndoors(at((k + 0.5) / pieces, 0))) continue;
        const paint = Math.floor(start / 4) % 2 ? red : white;
        for (const out of [off, -off]) {
          const [p, q] = [at(from, out), at(to, out)];
          const [first, last, u, w] =
            out > 0 ? [q, p, end, start] : [p, q, start, end];
          side(
            [first, 0, u],
            [last, 0, w],
            [last, band, w],
            [first, band, u],
            grey,
          );
          side(
            [first, band, u],
            [last, band, w],
            [last, WALL.height, w],
            [first, WALL.height, u],
            paint,
          );
        }
        const top = (share: number, out: number, u: number): Corner => [
          at(share, out),
          WALL.height,
          u,
        ];
        side(
          top(from, -off, start),
          top(to, -off, end),
          top(to, off, end),
          top(from, off, start),
          paint,
        );
        for (const share of [from, to]) {
          const [p, q] = [at(share, -off), at(share, off)];
          side([p, 0, 0], [q, 0, 0.2], [q, band, 0.2], [p, band, 0], grey);
        }
        // The ones that go all the way round also keep people out.
        if (index < fences) {
          const [p, q] = [at(k / pieces, 0), at((k + 1) / pieces, 0)];
          for (const [point, z, u] of [
            [p, 0, start],
            [q, 0, end],
            [q, 1, end],
            [p, 0, start],
            [q, 1, end],
            [p, 1, start],
          ] as Corner[]) {
            wire?.push(point.x, point.y, z ? 2.6 : WALL.height);
            holes?.push(u / 0.9, z * 2);
          }
          posts.push(p);
          const place = Math.floor(start / 4);
          if (place % 13 === 6) {
            for (const turn of [0, Math.PI]) {
              const middle = at((k + 0.5) / pieces, 0);
              boards[Math.floor(place / 13) % 3]?.push(
                new PlaneGeometry(BOARD.width, BOARD.height)
                  .rotateX(Math.PI / 2)
                  .translate(0, -0.05, 0)
                  .rotateZ(Math.atan2(dy, dx) + turn)
                  .translate(middle.x, middle.y, WALL.height + 0.55),
              );
            }
          }
        }
      }
    });
  });
  const shape = new BufferGeometry();
  const set = (name: string, values: number[] = [], size = 3) =>
    shape.setAttribute(name, new Float32BufferAttribute(values, size));
  set("position", corners);
  set("color", colours);
  set("uv", places, 2);
  shape.computeVertexNormals();
  const wall = new Mesh(
    shape,
    weather(
      made("concrete", 0xffffff, 0.9, { vertexColors: true, side: DoubleSide }),
      GRIME,
    ),
  );
  wall.castShadow = wall.receiveShadow = true;
  group.add(wall);
  boards.forEach((signs, index) => {
    if (signs.length === 0) return;
    const paint = boardPaint(index, BOARD.width / BOARD.height);
    const sign = new Mesh(mergeGeometries(signs), paint);
    sign.castShadow = sign.receiveShadow = true;
    group.add(sign);
  });
  if (posts.length > 0) group.add(...fence(wire ?? [], holes ?? [], posts));
  return group;
}
/** The signs that hang on the fence, m. */
const BOARD = { width: 3.8, height: 0.85 };

/** Old tyres in stacks of three, painted a few stacks at a time. */
function tyreWalls({ tyres, paint }: Circuit, lap: Lap): InstancedMesh {
  const places = tyres.flatMap((wall) => {
    const line = standing(lap, wall);
    const stacks = line.slice(1).flatMap((b, i) => {
      const a = line[i] as Point;
      const count = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / (2 * TYRE));
      return Array.from({ length: count }, (_, k) => ({
        x: a.x + ((b.x - a.x) * k) / count,
        y: a.y + ((b.y - a.y) * k) / count,
      }));
    });
    return [...stacks, line.at(-1) as Point];
  });
  // Each tyre bulges out between the two flat sides it lies on.
  const outline = [0, 1, 2].flatMap((tyre) => [
    new Vector2(TYRE * 0.82, tyre * 0.24),
    new Vector2(TYRE, tyre * 0.24 + 0.06),
    new Vector2(TYRE, tyre * 0.24 + 0.18),
  ]);
  const stack = new LatheGeometry(
    [...outline, new Vector2(TYRE * 0.82, 0.72), new Vector2(0.14, 0.72)],
    14,
  ).rotateX(Math.PI / 2);
  const mesh = new InstancedMesh(
    stack,
    new MeshStandardMaterial({ side: DoubleSide, roughness: 0.75 }),
    places.length,
  );
  const colours = paint.tyres.map((name) => new Color(name));
  places.forEach(({ x, y }, index) => {
    mesh.setMatrixAt(index, new Matrix4().makeTranslation(x, y, 0));
    const colour = colours[Math.floor(index / 3) % colours.length];
    if (colour) mesh.setColorAt(index, colour);
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function fence(
  corners: number[],
  places: number[],
  posts: Point[],
): Object3D[] {
  const { element, context } = canvas(64, 64);
  context.strokeStyle = "rgb(190 196 200)";
  context.lineWidth = 2;
  for (let i = -64; i <= 64; i += 16) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i + 64, 64);
    context.moveTo(i + 64, 0);
    context.lineTo(i, 64);
    context.stroke();
  }
  const pattern = new CanvasTexture(element);
  pattern.wrapS = pattern.wrapT = RepeatWrapping;
  pattern.anisotropy = 4;
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(corners, 3));
  shape.setAttribute("uv", new Float32BufferAttribute(places, 2));
  shape.computeVertexNormals();
  const wire = new Mesh(
    shape,
    new MeshStandardMaterial({
      map: pattern,
      roughness: 0.6,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  const poles = new InstancedMesh(
    new CylinderGeometry(0.035, 0.035, 2.7, 5)
      .rotateX(Math.PI / 2)
      .translate(0, 0, 1.35),
    new MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.5 }),
    posts.length,
  );
  posts.forEach(({ x, y }, index) => {
    poles.setMatrixAt(index, new Matrix4().makeTranslation(x, y, 0));
  });
  return [wire, poles];
}

/**
 * Three rows of hills on the horizon, each paler than the one in front of it, and a
 * line of trees before them. Kari looks out at the Western Ghats.
 */
export function makeHills(): Mesh {
  const [corners, colours]: number[][] = [[], []];
  const count = 720;
  const rows: [distance: number, low: number, high: number, rough: number][] = [
    [960, 30, 66, 0.05],
    [930, 14, 40, 0.12],
    [900, 7, 19, 0.3],
    [860, 4, 9, 1],
  ];
  const shades = [0.7, 0.52, 0.34, 0.14].map((share) =>
    HORIZON.clone().lerp(new Color(0.045, 0.07, 0.05), 1 - share),
  );
  rows.forEach(([distance, low, high, rough], row) => {
    const random = seeded(17 + row * 5);
    // Waves that fit a whole number of times into the circle, finer and lower.
    const waves = Array.from({ length: 26 }, (_, i) => ({
      often: 2 + row + Math.floor(i ** 1.72),
      size: 1 / (1 + i) ** (1.55 - 0.95 * rough),
      shift: random() * 6.28,
    }));
    const total = waves.reduce((sum, { size }) => sum + size ** 2, 0) ** 0.5;
    const heightAt = (k: number) => {
      const angle = (k / count) * 2 * Math.PI;
      const wave = waves.reduce(
        (sum, { often, size, shift }) =>
          sum + size * Math.sin(angle * often + shift),
        0,
      );
      return low + (high - low) * Math.max(0, 0.42 + (0.6 * wave) / total);
    };
    const at = (k: number, z: number) => {
      const angle = (k / count) * 2 * Math.PI;
      return [distance * Math.cos(angle), distance * Math.sin(angle), z];
    };
    const top = shades[row] as Color;
    // Haze lies at the foot of the hills.
    const foot = top.clone().lerp(HORIZON, 0.45);
    for (let i = 0; i < count; i++) {
      const [a, b] = [at(i, -5), at(i + 1, -5)];
      const [c, d] = [at(i, heightAt(i)), at(i + 1, heightAt(i + 1))];
      corners?.push(...a, ...b, ...c, ...c, ...b, ...d);
      for (const { r, g, b: blue } of [foot, foot, top, top, foot, top]) {
        colours?.push(r, g, blue);
      }
    }
  });
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(corners ?? [], 3));
  shape.setAttribute("color", new Float32BufferAttribute(colours ?? [], 3));
  const mesh = new Mesh(
    shape,
    new MeshBasicMaterial({ vertexColors: true, fog: false, side: DoubleSide }),
  );
  mesh.frustumCulled = false;
  return mesh;
}
