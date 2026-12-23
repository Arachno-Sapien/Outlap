// Everything round a track that stands still.
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  type Texture,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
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
import { isInside, type Point, type Track } from "./track.ts";

const WALL_HEIGHT = 0.9;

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

/** Random numbers that are the same every time, so the trees stay put. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  [element.width, element.height] = [width, height];
  const context = element.getContext("2d");
  if (!context) throw new Error("no 2D canvas");
  return { element, context };
}

/** Flat triangles between two lines with as many points as each other. */
function ribbon(
  a: Point[],
  b: Point[],
  height: number,
  colourOf?: (index: number) => Color,
): BufferGeometry {
  const corners: number[] = [];
  const colours: number[] = [];
  const places: number[] = [];
  for (let i = 1; i < a.length; i++) {
    const [p, q, r, s] = [a[i - 1], b[i - 1], a[i], b[i]] as [
      Point,
      Point,
      Point,
      Point,
    ];
    // Anticlockwise from above, or the light would come from underneath.
    const turn = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    for (const { x, y } of turn > 0 ? [p, q, r, r, q, s] : [p, r, q, r, s, q]) {
      corners.push(x, y, height);
      places.push(x / 6, y / 6);
      const colour = colourOf?.(i);
      if (colour) colours.push(colour.r, colour.g, colour.b);
    }
  }
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(corners, 3));
  shape.setAttribute("uv", new Float32BufferAttribute(places, 2));
  if (colours.length > 0) {
    shape.setAttribute("color", new Float32BufferAttribute(colours, 3));
  }
  const up = corners.map((_, i) => (i % 3 === 2 ? 1 : 0));
  shape.setAttribute("normal", new Float32BufferAttribute(up, 3));
  return shape;
}

/** Seen from above, whichever way round its corners go. */
const flat = (
  shape: BufferGeometry,
  material: MeshLambertMaterial | MeshStandardMaterial,
) => {
  material.side = DoubleSide;
  const mesh = new Mesh(shape, material);
  mesh.receiveShadow = true;
  return mesh;
};

function patch(
  outline: Point[],
  height: number,
  material: MeshLambertMaterial | MeshStandardMaterial,
): Mesh {
  const shape = new Shape();
  outline.forEach(({ x, y }, index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  const area = new ShapeGeometry(shape).translate(0, 0, height);
  // As fine a grain as the road has.
  const places = area.getAttribute("uv");
  for (let i = 0; i < places.count; i++) {
    places.setXY(i, places.getX(i) / 6, places.getY(i) / 6);
  }
  return flat(area, material);
}

let sharedGrain: Texture | undefined;
/** The one grain for all of the ground, so that no track leaves its own behind. */
function grain(): Texture {
  sharedGrain ??= makeGrain();
  return sharedGrain;
}

/** Fine grain for the ground, light on average. */
function makeGrain(): Texture {
  const { element, context } = canvas(256, 256);
  const image = context.createImageData(256, 256);
  const random = seeded(5);
  for (let i = 0; i < image.data.length; i += 4) {
    const shade = 150 + random() * 105;
    image.data.set([shade, shade, shade, 255], i);
  }
  context.putImageData(image, 0, 0);
  const texture = new CanvasTexture(element);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** Fields, dirt and roads, painted on one big picture of the land. */
function land(circuit: Circuit, lap: Lap): Mesh {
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
  const texture = new CanvasTexture(element);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;

  const material = new MeshLambertMaterial({ map: texture });
  const detail = grain();
  // The picture is 30 to 75 cm a pixel, so grain is added on top close up.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: detail };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform sampler2D grain;",
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec2 place = vMapUv * vec2(${wide.toFixed(1)}, ${high.toFixed(1)});
        float fine = texture2D(grain, place / 5.0).r * texture2D(grain, place / 37.0).r;
        diffuseColor.rgb *= 0.62 + 0.8 * fine;`,
      );
  };
  const shape = new PlaneGeometry(wide, high).translate(
    west + wide / 2,
    south + high / 2,
    -0.03,
  );
  const mesh = new Mesh(shape, material);
  mesh.receiveShadow = true;
  return mesh;
}

/** The road, what is painted on it and what lies beside it. */
function road(circuit: Circuit, lap: Lap): Object3D[] {
  const places = lap.steps(0, lap.length, 2);
  const edge = (side: "left" | "right", out: number) =>
    places.map((at) => lap.beside(at, side, out));
  const texture = grain();
  const tarmac = new MeshStandardMaterial({
    color: 0x8b8a88,
    map: texture,
    roughness: 0.78,
    side: DoubleSide,
  });
  const surface = new Mesh(
    ribbon(edge("left", 0.1), edge("right", 0.1), 0.012),
    tarmac,
  );
  surface.name = "road";
  surface.receiveShadow = true;

  // Rubber that cars leave behind, darkest in the middle.
  const middle = places.map((at) => lap.at(at));
  const smear = (["left", "right"] as const).map((side) => {
    const shape = ribbon(middle, edge(side, -1.6), 0.016);
    const at = shape.getAttribute("position");
    const shades = Array.from({ length: at.count }, (_, i) => {
      const place = middle[Math.floor(i / 6)];
      const next = middle[Math.floor(i / 6) + 1];
      const off = Math.min(
        ...[place, next].map((point) =>
          point ? Math.hypot(at.getX(i) - point.x, at.getY(i) - point.y) : 9,
        ),
      );
      return [0.02, 0.02, 0.02, off < 1 ? 0.3 : 0];
    });
    shape.setAttribute("color", new Float32BufferAttribute(shades.flat(), 4));
    return shape;
  });
  const rubber = flat(
    mergeGeometries(smear),
    new MeshLambertMaterial({ vertexColors: true, transparent: true }),
  );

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
    return [ribbon(line(0.05), line(KERB), 0.03, stripes)];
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
      patch(corners.map(toPoint), 0, tarmac.clone()),
    ),
    ...(circuit.pits
      ? [
          patch(
            pitLane(circuit, lap),
            0.003,
            new MeshLambertMaterial({ color: 0x67655f }),
          ),
        ]
      : []),
    ...(concrete.length > 0
      ? [
          flat(
            mergeGeometries(concrete),
            new MeshLambertMaterial({ color: 0xcfc9b8 }),
          ),
        ]
      : []),
    surface,
    rubber,
    flat(
      mergeGeometries(kerbs),
      new MeshLambertMaterial({ vertexColors: true }),
    ),
    flat(mergeGeometries(paint), new MeshLambertMaterial({ color: 0xf3f1ea })),
  ];
  // They lie within millimetres of each other, which is too close to tell apart
  // from far away, so each is told to win over the ones before it.
  layers.forEach((layer, index) => {
    const material = layer.material as MeshLambertMaterial;
    material.polygonOffset = true;
    material.polygonOffsetFactor = material.polygonOffsetUnits =
      -(index + 1) / 2;
  });
  return layers;
}

/** A block with a pitched roof, standing on the ground. */
function building({
  at,
  size,
  angle,
  roof,
  wall,
}: Circuit["buildings"][number]) {
  const [length, width, height] = size;
  const block = new Mesh(
    new BoxGeometry(length, width, height * 0.82).translate(
      0,
      0,
      height * 0.41,
    ),
    new MeshLambertMaterial({ color: wall }),
  );
  const [x, y, low] = [length / 2 + 0.5, width / 2 + 0.7, height * 0.8];
  const top = new BufferGeometry();
  const [a, b, c, d, e, f] = [
    [-x, -y, low],
    [x, -y, low],
    [x, y, low],
    [-x, y, low],
    [-x, 0, height],
    [x, 0, height],
  ] as [number[], number[], number[], number[], number[], number[]];
  const faces = [a, b, f, a, f, e, c, d, e, c, e, f, b, c, f, d, a, e];
  top.setAttribute("position", new Float32BufferAttribute(faces.flat(), 3));
  top.computeVertexNormals();
  const cover = new Mesh(
    top,
    new MeshLambertMaterial({ color: roof, side: DoubleSide }),
  );
  const group = new Group();
  group.add(block, cover);
  if (length > 30) {
    // Openings along both sides, so a long wall doesn't look like a box.
    const count = Math.floor(length / 6);
    const doors = Array.from({ length: count }, (_, i) =>
      new BoxGeometry(4.2, width + 0.1, height * 0.55).translate(
        (i - (count - 1) / 2) * 6,
        0,
        height * 0.28,
      ),
    );
    group.add(
      new Mesh(
        mergeGeometries(doors),
        new MeshLambertMaterial({ color: 0x2e3134 }),
      ),
    );
  }
  group.position.set(at[0], at[1], 0);
  group.rotation.z = (angle * Math.PI) / 180;
  for (const part of group.children)
    part.castShadow = part.receiveShadow = true;
  return group;
}

/** The footbridge over the start of the lap. */
function bridge({
  from,
  to,
  width,
  clearance,
}: NonNullable<Circuit["bridge"]>): Mesh {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) + 4;
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const parts = [
    new BoxGeometry(length, width, 0.35).translate(0, 0, clearance),
    ...[1, -1].flatMap((side) => [
      new BoxGeometry(length, 0.08, 1.1).translate(
        0,
        (side * width) / 2,
        clearance + 0.7,
      ),
      new BoxGeometry(length, 0.12, 0.9).translate(
        0,
        (side * width) / 2,
        clearance - 0.4,
      ),
      ...[1, -1].map((end) =>
        new BoxGeometry(0.4, 0.4, clearance).translate(
          end * (length / 2 - 0.6),
          (side * width) / 2.4,
          clearance / 2,
        ),
      ),
    ]),
  ];
  const mesh = new Mesh(
    mergeGeometries(parts),
    new MeshLambertMaterial({ color: 0xd4d6d8 }),
  );
  mesh.position.set((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 0);
  mesh.rotation.z = angle;
  mesh.castShadow = true;
  return mesh;
}

/** Tall poles, each with a frame of lamps at the top. */
function floodlights(places: Circuit["masts"]): Mesh {
  const mast = mergeGeometries([
    new CylinderGeometry(0.09, 0.2, 14, 6).rotateX(Math.PI / 2),
    ...[5.6, 6.3, 7].flatMap((z) => [
      new BoxGeometry(2.6, 0.08, 0.08).translate(0, 0, z),
      ...[-1.1, -0.37, 0.37, 1.1].map((x) =>
        new BoxGeometry(0.42, 0.3, 0.42).translate(x, 0, z),
      ),
    ]),
  ]).translate(0, 0, 7);
  const mesh = new Mesh(
    mergeGeometries(
      places.map(([x, y], index) =>
        mast.clone().rotateZ(index).translate(x, y, 0),
      ),
    ),
    new MeshLambertMaterial({ color: 0x8b9299 }),
  );
  mesh.castShadow = true;
  return mesh;
}

/** Many copies of one plant, each turned and sized a little differently. */
function plants(
  shape: BufferGeometry,
  places: Point[],
  random: () => number,
): InstancedMesh {
  const mesh = new InstancedMesh(
    shape,
    new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    places.length,
  );
  const up = new Vector3(0, 0, 1);
  places.forEach(({ x, y }, index) => {
    const size = 0.75 + random() * 0.55;
    const turn = new Quaternion().setFromAxisAngle(up, random() * 6.28);
    mesh.setMatrixAt(
      index,
      new Matrix4().compose(
        new Vector3(x, y, 0),
        turn,
        new Vector3(size, size, size),
      ),
    );
  });
  mesh.castShadow = true;
  return mesh;
}

function painted(shape: BufferGeometry, colour: number): BufferGeometry {
  const plain = shape.index ? shape.toNonIndexed() : shape;
  const { r, g, b } = new Color(colour);
  const count = plain.getAttribute("position").count;
  const colours = Array.from({ length: count }, (_, i) => {
    // A little darker underneath.
    const shade = 0.82 + 0.18 * ((i * 7) % 5) * 0.25;
    return [r * shade, g * shade, b * shade];
  });
  plain.setAttribute("color", new Float32BufferAttribute(colours.flat(), 3));
  plain.deleteAttribute("uv");
  return plain;
}

function palm(): BufferGeometry {
  const trunk = painted(
    new CylinderGeometry(0.13, 0.22, 7, 5)
      .rotateX(Math.PI / 2)
      .translate(0, 0, 3.5),
    0x7a6a52,
  );
  const leaves = Array.from({ length: 9 }, (_, i) => {
    // Each leaf goes out and then droops.
    const leaf = new BufferGeometry();
    const at = [0, 0, 7, 1.5, 0.45, 7.7, 1.5, -0.45, 7.7, 3.2, 0, 6.4];
    const order = [0, 1, 2, 1, 3, 2].flatMap((k) => at.slice(3 * k, 3 * k + 3));
    leaf.setAttribute("position", new Float32BufferAttribute(order, 3));
    leaf.computeVertexNormals();
    return painted(leaf.rotateZ((i / 9) * 6.28), i % 2 ? 0x55702f : 0x46602a);
  });
  return mergeGeometries([trunk, ...leaves]);
}

function tree(): BufferGeometry {
  return mergeGeometries([
    painted(
      new CylinderGeometry(0.15, 0.25, 2, 5)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 1),
      0x66543f,
    ),
    painted(
      new IcosahedronGeometry(1.9, 1).scale(1, 1, 0.8).translate(0, 0, 3.1),
      0x4a5c2c,
    ),
    painted(new IcosahedronGeometry(1.2, 1).translate(1.1, 0.4, 2.6), 0x55682f),
  ]);
}

const bush = () =>
  painted(
    new IcosahedronGeometry(0.8, 0).scale(1, 1, 0.75).translate(0, 0, 0.45),
    0x5d6a35,
  );

function greenery(circuit: Circuit, lap: Lap): Object3D[] {
  const random = seeded(23);
  const middle = lap.steps(0, lap.length, 12).map((at) => lap.at(at));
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
  const [palms, trees, bushes]: Point[][] = [[], [], []];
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
  return [
    plants(palm(), palms ?? [], random),
    plants(tree(), trees ?? [], random),
    plants(bush(), bushes ?? [], random),
  ];
}

/** A circuit's land, road and buildings, in the axes of its track. */
export function makeCircuit(track: Track): Group {
  const { circuit, origin } = track;
  const group = new Group();
  if (!circuit || !origin) return group;
  const lap = new Lap(circuit);
  group.add(
    land(circuit, lap),
    ...road(circuit, lap),
    ...circuit.buildings.map(building),
    ...(circuit.bridge ? [bridge(circuit.bridge)] : []),
    ...(circuit.masts.length > 0 ? [floodlights(circuit.masts)] : []),
    ...(circuit.tyres.length > 0 ? [tyreWalls(circuit, lap)] : []),
    ...greenery(circuit, lap),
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

/** Low walls the car can't get through, with a wire fence on the tall ones. */
export function makeBarriers(track: Track): Group {
  const group = new Group();
  const corners: number[] = [];
  const colours: number[] = [];
  const wire: number[] = [];
  const places: number[] = [];
  const posts: Point[] = [];
  const [grey, white, red] = [
    new Color(0xc9c7bf),
    new Color(0xf1efe8),
    new Color(0xb3202c),
  ];
  const upright = (
    a: Point,
    b: Point,
    low: number,
    high: number,
    into: number[],
  ) => {
    for (const [p, z] of [
      [a, low],
      [b, low],
      [b, high],
      [a, low],
      [b, high],
      [a, high],
    ] as [Point, number][]) {
      into.push(p.x, p.y, z);
    }
  };
  const { circuit } = track;
  const fences = circuit?.barriers ? 2 : circuit?.fence ? 1 : 0;
  (track.barriers ?? []).forEach((line, index) => {
    let along = 0;
    line.slice(1).forEach((b, i) => {
      const a = line[i] as Point;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const pieces = Math.max(1, Math.round(length / 4));
      for (let k = 0; k < pieces; k++) {
        const at = (share: number) => ({
          x: a.x + (b.x - a.x) * share,
          y: a.y + (b.y - a.y) * share,
        });
        const [from, to] = [at(k / pieces), at((k + 1) / pieces)];
        const band = Math.floor(along / 4) % 2 ? red : white;
        upright(from, to, 0, WALL_HEIGHT * 0.72, corners);
        upright(from, to, WALL_HEIGHT * 0.72, WALL_HEIGHT, corners);
        for (const colour of [grey, band]) {
          for (let c = 0; c < 6; c++)
            colours.push(colour.r, colour.g, colour.b);
        }
        // The ones that go all the way round also keep people out.
        if (index < fences) {
          upright(from, to, WALL_HEIGHT, 2.6, wire);
          const [u, w] = [along / 0.9, (along + length / pieces) / 0.9];
          places.push(u, 0, w, 0, w, 2, u, 0, w, 2, u, 2);
          posts.push(from);
        }
        along += length / pieces;
      }
    });
  });
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(corners, 3));
  shape.setAttribute("color", new Float32BufferAttribute(colours, 3));
  shape.computeVertexNormals();
  const wall = new Mesh(
    shape,
    new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
  );
  wall.castShadow = wall.receiveShadow = true;
  group.add(wall);
  if (posts.length > 0) group.add(...fence(wire, places, posts));
  return group;
}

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
    8,
  ).rotateX(Math.PI / 2);
  const mesh = new InstancedMesh(
    stack,
    new MeshLambertMaterial({ side: DoubleSide }),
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
    new MeshLambertMaterial({
      map: pattern,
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
    new MeshLambertMaterial({ color: 0x9aa0a4 }),
    posts.length,
  );
  posts.forEach(({ x, y }, index) => {
    poles.setMatrixAt(index, new Matrix4().makeTranslation(x, y, 0));
  });
  return [wire, poles];
}

/** Hills on the horizon. Kari looks out at the Western Ghats. */
export function makeHills(): Mesh {
  const [corners, count]: [number[], number] = [[], 160];
  const height = (i: number) => {
    const angle = (i / count) * 2 * Math.PI;
    const rough =
      Math.sin(angle * 3 + 1) +
      0.6 * Math.sin(angle * 7) +
      0.35 * Math.sin(angle * 17 + 2);
    return 22 + 16 * Math.max(0, rough);
  };
  for (let i = 0; i < count; i++) {
    const at = (k: number, z: number) => {
      const angle = (k / count) * 2 * Math.PI;
      return [900 * Math.cos(angle), 900 * Math.sin(angle), z];
    };
    const [a, b, c, d] = [
      at(i, -5),
      at(i + 1, -5),
      at(i, height(i)),
      at(i + 1, height(i + 1)),
    ];
    corners.push(...a, ...b, ...c, ...c, ...b, ...d);
  }
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(corners, 3));
  shape.computeVertexNormals();
  const material = new MeshLambertMaterial({
    color: 0x000000,
    emissive: 0x8ea6b8,
    fog: false,
    side: DoubleSide,
  });
  const mesh = new Mesh(shape, material);
  mesh.frustumCulled = false;
  return mesh;
}
