// The steps for bringing a car: which way round it goes, where its wheels are,
// and the few things a model can't say about itself.
//
// Only loaded when somebody brings a car, because the code for it is large.
import {
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  Shape,
  ShapeGeometry,
} from "three";
import { detailsIn, LONGEST_NAME, type OwnCar } from "./car-store.ts";
import {
  extentOf,
  findWheels,
  type Wheels,
  wheelsAt,
  wheelsIn,
} from "./find-wheels.ts";
import { make } from "./make.ts";
import {
  BIGGEST_FILE,
  buildCar,
  CarFileError,
  checkFile,
  DRAWN_TRIANGLES,
  guessClass,
  guessWheelbase,
  isFitted,
  meshOf,
  openFile,
  placesOf,
  specFor,
  takeWheels,
  writeFile,
} from "./own-car.ts";
import type { Stage, TrackScene } from "./scene.ts";
import {
  countTriangles,
  type Dots,
  gather,
  type Patch,
  sprinkle,
  thinOut,
  turnShapes,
} from "./shapes.ts";
import type { CarSpec, SpecError } from "./spec.ts";

/** Points to look for wheels with. More find no more, and take longer. */
const DOTS = 30_000;
/** How long a car is drawn while its real size isn't known, m. */
const SHOWN_LENGTH = 2.9;
const MARKING = 0xffc21a;

/** A finished car, and the file with it in. */
export interface Brought {
  car: Omit<OwnCar, "id">;
  file: ArrayBuffer;
}

interface Options {
  /** Where the steps go. */
  root: HTMLElement;
  /** The canvas, to click wheels on. */
  view: HTMLElement;
  scene: TrackScene;
  /** The car to take everything from that isn't asked, for each class. */
  usualFor(kind: CarSpec["class"]): CarSpec;
  check(spec: unknown): SpecError | undefined;
  /** Called once there is something for the player to do. */
  onReady(): void;
}

/** Lets the page show what it is doing before it gets busy. */
const breathe = () => new Promise((resolve) => setTimeout(resolve, 30));

/**
 * Turns a file into a car. Undefined if the player cancels. Throws a
 * CarFileError if the file can't be used.
 */
export async function bringCar(
  chosen: File,
  options: Options,
): Promise<Brought | undefined> {
  if (chosen.size > BIGGEST_FILE) {
    throw new CarFileError(
      `This file is ${(chosen.size / 1e6).toFixed(0)} MB, and the most that can be loaded is ${BIGGEST_FILE / 1e6} MB. Leave out the parts inside the car, or export with less detail.`,
    );
  }
  const file = await chosen.arrayBuffer();
  checkFile(chosen.name, file);
  await breathe();
  const model = await openFile(file);
  // A file saved from here is ready to drive.
  const car = detailsIn(model, (spec) => options.check(spec) === undefined);
  if (car && isFitted(model, car.spec)) return { car, file };

  await breathe();
  const shapes = gather(model);
  if (countTriangles(shapes) === 0) {
    throw new CarFileError("There are no shapes in this file.");
  }
  await breathe();
  const patches = await thinOut(shapes, DRAWN_TRIANGLES);
  await breathe();
  const name = chosen.name
    .replace(/\.glb$/i, "")
    .replaceAll("_", " ")
    .slice(0, LONGEST_NAME);
  return fit(patches, name, options);
}

function fit(
  first: Patch[],
  firstName: string,
  { root, view, scene, usualFor, check, onReady }: Options,
): Promise<Brought | undefined> {
  let patches = first;
  let dots = sprinkle(patches, DOTS);
  let axles: Partial<Wheels> = {};
  const found = findWheels(dots);
  if (found) {
    patches = turnShapes(patches, found.turn);
    dots = sprinkle(patches, DOTS);
    axles = found.wheels;
  }

  const status = make("p", { className: "found", role: "status" });
  const problem = make("p", { className: "wrong", role: "alert" });
  const number = (id: string, value: number, step: string) =>
    make("input", {
      id,
      type: "number",
      inputMode: "decimal",
      step,
      value: String(value),
    });
  const name = make("input", {
    id: "car-name",
    maxLength: LONGEST_NAME,
    value: firstName,
  });
  const kind = make(
    "select",
    { id: "car-kind" },
    make("option", { value: "formula", textContent: "Formula car" }),
    make("option", { value: "kart", textContent: "Go-kart" }),
    make("option", { value: "road", textContent: "Road car" }),
  );
  const usual = () => usualFor(kind.value as CarSpec["class"]);
  const { chassis } = usual();
  const wheelbase = number("car-wheelbase", chassis.wheelbase, "0.001");
  const mass = number("car-mass", chassis.mass, "1");
  // What the player has answered is left alone from then on.
  const typed = new Set<HTMLElement>();
  for (const input of [wheelbase, mass, kind]) {
    input.addEventListener("input", () => {
      typed.add(input);
      if (input === kind) suggestMass();
    });
  }
  const suggestMass = () => {
    if (!typed.has(mass)) mass.value = String(usual().chassis.mass);
  };
  const button = (textContent: string, onClick: () => void) => {
    const element = make("button", { type: "button", textContent });
    element.addEventListener("click", onClick);
    return element;
  };
  const row = (
    label: string,
    input: HTMLInputElement | HTMLSelectElement,
    hint: string,
  ) =>
    make(
      "div",
      { className: "ask" },
      make("label", { htmlFor: input.id, textContent: label }),
      input,
      make("p", { className: "hint", textContent: hint }),
    );
  const turns = (x: number, y: number, z: number) => () => {
    const quarter = Math.PI / 2;
    turn(
      new Matrix4()
        .makeRotationX(x * quarter)
        .multiply(new Matrix4().makeRotationY(y * quarter))
        .multiply(new Matrix4().makeRotationZ(z * quarter)),
    );
  };
  const use = make("button", {
    type: "submit",
    className: "main",
    textContent: "Use this car",
  });
  const cancel = button("Cancel", () => {});
  const form = make(
    "form",
    { noValidate: true },
    make("h2", { textContent: "Fit your car" }),
    status,
    make("h3", { textContent: "Which way round" }),
    make("p", {
      className: "hint",
      textContent: "The arrow on the ground should point out of the nose.",
    }),
    make(
      "div",
      { className: "choices" },
      button("Swap front and back", turns(0, 0, 2)),
    ),
    make(
      "div",
      { className: "choices" },
      button("Turn", turns(0, 0, 1)),
      button("Roll", turns(1, 0, 0)),
      button("Tip", turns(0, 1, 0)),
    ),
    make("h3", { textContent: "Wheels" }),
    make("p", {
      className: "hint",
      textContent:
        "Yellow parts will turn with the wheels. If one is wrong, click on that wheel.",
    }),
    make("h3", { textContent: "About the car" }),
    row("Name", name, ""),
    row(
      "Kind",
      kind,
      "A kart has a solid rear axle and no springs. A road car is softer, and comes with reverse and nitro.",
    ),
    row(
      "Wheelbase in metres",
      wheelbase,
      "From the middle of a front wheel to the middle of a rear one. It sets the size of the whole car.",
    ),
    row(
      "Weight in kilograms",
      mass,
      "With the driver. You can change this and much more later.",
    ),
    problem,
    make("footer", {}, cancel, use),
  );
  root.replaceChildren(form);
  onReady();

  const isWhole = (some: Partial<Wheels>): some is Wheels =>
    some.front !== undefined && some.rear !== undefined;

  function turn(matrix: Matrix4) {
    patches = turnShapes(patches, matrix);
    dots = sprinkle(patches, DOTS);
    axles = wheelsIn(dots) ?? {};
    show();
  }

  function show(said?: string) {
    const isReady = isWhole(axles);
    status.textContent =
      said ??
      (isReady
        ? "The wheels have been found. Check that all four are yellow."
        : axles.front || axles.rear
          ? `Now click on a ${axles.front ? "rear" : "front"} wheel.`
          : "The wheels weren't found. Turn the car until it stands on them and faces the arrow, then click on a front wheel.");
    status.classList.toggle("ready", isReady && !said);
    use.disabled = !isReady;
    problem.textContent = "";
    if (isWhole(axles)) {
      const guess = guessWheelbase(axles, usual().chassis.wheelbase);
      if (!typed.has(wheelbase)) wheelbase.value = String(guess);
      if (!typed.has(kind)) kind.value = guessClass(axles, guess);
      suggestMass();
    }
    scene.showStage(stageFor(patches, dots, axles));
  }

  function mark(x: number, y: number) {
    const at = scene.pickOnStage(x, y);
    if (!at) return;
    const axle = wheelsAt(dots, at);
    if (!axle) {
      show("There is no wheel there. Click on a tyre.");
      return;
    }
    const { low, high } = extentOf(dots);
    const isFront = axle.x > (low[0] + high[0]) / 2;
    axles = { ...axles, [isFront ? "front" : "rear"]: axle };
    show();
  }

  return new Promise((resolve, reject) => {
    let pressed = { x: 0, y: 0 };
    const press = ({ clientX, clientY }: PointerEvent) => {
      pressed = { x: clientX, y: clientY };
    };
    const release = ({ clientX, clientY }: PointerEvent) => {
      // Dragging turns the car round instead.
      const moved = Math.hypot(clientX - pressed.x, clientY - pressed.y);
      if (moved < 5) mark(clientX, clientY);
    };
    view.addEventListener("pointerdown", press);
    view.addEventListener("pointerup", release);
    const leave = () => {
      view.removeEventListener("pointerdown", press);
      view.removeEventListener("pointerup", release);
      scene.showStage(undefined);
      root.replaceChildren();
    };
    cancel.addEventListener("click", () => {
      leave();
      resolve(undefined);
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!isWhole(axles)) return;
      const answers = {
        name: name.value.trim(),
        wheelbase: wheelbase.valueAsNumber,
        mass: mass.valueAsNumber,
      };
      const [said, input] = wrongIn(answers, axles, usual(), check) ?? [];
      problem.textContent = said ?? "";
      if (said) {
        const box = { name, wheelbase, mass }[input ?? "wheelbase"];
        box.focus();
        return;
      }
      use.disabled = cancel.disabled = true;
      use.textContent = "Saving";
      await breathe();
      try {
        const made = specFor(axles, answers, usual());
        const car = { name: answers.name, made, spec: made };
        const model = buildCar(patches, axles, answers.wheelbase);
        resolve({ car, file: await writeFile(model, car) });
      } catch (error) {
        reject(error);
      } finally {
        leave();
      }
    });
    show();
    name.focus({ preventScroll: true });
  });
}

type Answer = "name" | "wheelbase" | "mass";

/** What is wrong with the answers, and where to put it right. */
function wrongIn(
  answers: { name: string; wheelbase: number; mass: number },
  wheels: Wheels,
  usual: CarSpec,
  check: Options["check"],
): [message: string, input: Answer] | undefined {
  if (answers.name === "") return ["The car needs a name.", "name"];
  if (Number.isNaN(answers.wheelbase)) {
    return ["Put in the wheelbase, such as 1.55.", "wheelbase"];
  }
  if (Number.isNaN(answers.mass)) return ["Put in the weight.", "mass"];
  const error = check(specFor(wheels, answers, usual));
  if (!error) return undefined;
  if (error.field === "chassis.mass") {
    return [`The weight ${error.message} kg.`, "mass"];
  }
  if (error.field === "chassis.wheelbase") {
    return [`The wheelbase ${error.message} m.`, "wheelbase"];
  }
  // The rest is measured from the model, so its size must be wrong.
  return [
    "With this wheelbase, the wheels come out far too big or too small. Is it in metres?",
    "wheelbase",
  ];
}

/** The unfinished car, with its wheels in yellow and an arrow for the front. */
function stageFor(patches: Patch[], dots: Dots, axles: Partial<Wheels>): Stage {
  const { low, high } = extentOf(dots);
  const longest = Math.max(high[0] - low[0], high[1] - low[1]);
  const scale = SHOWN_LENGTH / longest;
  const model = new Group();
  model.scale.setScalar(scale);
  model.position.set(
    (-(low[0] + high[0]) / 2) * scale,
    (-(low[1] + high[1]) / 2) * scale,
    -low[2] * scale,
  );
  const sides = placesOf(axles);
  const { body, wheels } = takeWheels(patches, sides);
  model.add(...body.map((patch) => meshOf(patch, new Matrix4())));
  const pivots = sides.map(({ axle, middle }, i) => {
    const pivot = new Group();
    pivot.position.set(axle.x, middle, axle.z);
    const back = new Matrix4().makeTranslation(-axle.x, -middle, -axle.z);
    for (const patch of wheels[i] ?? []) {
      const mesh = meshOf(patch, back);
      const paint = mesh.material as MeshStandardMaterial;
      paint.color = paint.color.clone().lerp(new Color(MARKING), 0.75);
      pivot.add(mesh);
    }
    model.add(pivot);
    return pivot;
  });

  const arrow = new Mesh(
    new ShapeGeometry(
      new Shape()
        .moveTo(0, 0.09)
        .lineTo(0.55, 0.09)
        .lineTo(0.55, 0.24)
        .lineTo(0.95, 0)
        .lineTo(0.55, -0.24)
        .lineTo(0.55, -0.09)
        .lineTo(0, -0.09)
        .closePath(),
    ),
    new MeshBasicMaterial({ color: MARKING }),
  );
  arrow.position.set(((high[0] - low[0]) / 2) * scale + 0.2, 0, 0.06);
  return {
    object: new Group().add(model, arrow),
    model,
    move: (seconds) => {
      for (const pivot of pivots) pivot.rotation.y += 1.5 * seconds;
    },
  };
}
