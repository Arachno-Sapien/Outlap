import { FIELDS, type Field, readPath, withPath, withUnit } from "./fields.ts";
import type { CarSpec, SpecError } from "./spec.ts";

export type Defaults = Record<CarSpec["powertrain"]["type"], CarSpec>;

/**
 * A car being edited. `spec` is a valid car at all times: text that would break
 * it is kept to one side in `problems` until it makes sense, so one bad value
 * never holds up the others.
 */
export class Draft {
  spec: CarSpec;
  /** Fields whose text isn't in effect, with the reason why. */
  readonly problems = new Map<string, string>();
  /** What was typed into those fields. */
  readonly #held = new Map<string, string>();
  readonly #defaults: Defaults;
  readonly #check: (spec: CarSpec) => SpecError | undefined;
  /** The settings of each kind of powertrain, so that switching loses nothing. */
  #powertrains: Record<string, CarSpec["powertrain"]>;

  constructor(
    spec: CarSpec,
    defaults: Defaults,
    check: (spec: CarSpec) => SpecError | undefined,
  ) {
    this.spec = spec;
    this.#defaults = defaults;
    this.#check = check;
    this.#powertrains = {
      ev: defaults.ev.powertrain,
      cv: defaults.cv.powertrain,
      [spec.powertrain.type]: spec.powertrain,
    };
  }

  /** The recommended car with this kind of powertrain. */
  get recommended(): CarSpec {
    return this.#defaults[this.spec.powertrain.type];
  }

  /** What a field should show. */
  text(path: string): string {
    return this.#held.get(path) ?? shown(this.spec, path);
  }

  /** Whether a field differs from the recommended car. */
  isChanged(path: string): boolean {
    // A choice has only changed if it now says something else. Having another
    // amount of nitro is still having it.
    const isChoice = typeof fieldAt(path).control === "object";
    const [value, usual] = [this.spec, this.recommended].map((spec) =>
      isChoice ? shown(spec, path) : JSON.stringify(readPath(spec, path)),
    );
    return this.#held.has(path) || value !== usual;
  }

  /**
   * Whether a field means anything for this car. What only road cars come with
   * is also shown for any other car that has it, so that it can be taken out.
   */
  isUsed(path: string): boolean {
    const { class: kind, powertrain } = this.spec;
    const has = readPath(this.spec, path) !== undefined;
    switch (path) {
      case "powertrain.type":
        return kind !== "road";
      case "differential.lock":
        // A kart has a solid axle in its place.
        return kind !== "kart";
      case "powertrain.reverse_ratio":
        return has || (kind === "road" && powertrain.type === "cv");
      case "nitro":
        return has || kind === "road";
      case "nitro.boost":
      case "nitro.duration":
        return has;
      default:
        // A motor has no gearbox and an engine has no battery limit.
        return (
          !path.startsWith("powertrain.") ||
          readPath(this.recommended, path) !== undefined
        );
    }
  }

  /** Takes in new text for one field. */
  edit(path: string, text: string) {
    if (path === "powertrain.type") {
      this.#switchPowertrain(text);
    } else {
      this.#held.set(path, text);
      // Road cars have no electric version to switch to.
      const { type } = this.spec.powertrain;
      if (path === "class" && text === "road" && type !== "cv") {
        this.#switchPowertrain("cv");
      }
    }
    // One good value can make sense of another, such as the mass and the yaw
    // inertia, so try everything that is still waiting, together and in turn.
    if (this.#apply([...this.#held.keys()]) === undefined) return;
    for (const waiting of [...this.#held.keys()]) {
      const problem = this.#apply([waiting]);
      if (problem) this.problems.set(waiting, problem);
    }
    // What is wrong with a part that has just been taken out no longer matters.
    for (const waiting of this.#held.keys()) {
      if (!this.isUsed(waiting)) this.#release(waiting);
    }
  }

  #switchPowertrain(type: string) {
    this.#powertrains[this.spec.powertrain.type] = this.spec.powertrain;
    this.spec = withPath(this.spec, "powertrain", this.#powertrains[type]);
    for (const path of this.#held.keys()) {
      if (path.startsWith("powertrain.")) this.#release(path);
    }
  }

  #release(path: string) {
    this.#held.delete(path);
    this.problems.delete(path);
  }

  /** Puts held text into the car if the result is valid, or says why not. */
  #apply(paths: string[]): string | undefined {
    let candidate = this.spec;
    try {
      for (const path of paths) {
        candidate = withPath(candidate, path, this.#read(path));
      }
    } catch (error) {
      return (error as Error).message;
    }
    const error = this.#check(candidate);
    if (error) return explain(error, paths);
    this.spec = candidate;
    paths.forEach((path) => {
      this.#release(path);
    });
    return undefined;
  }

  #read(path: string): unknown {
    const field = fieldAt(path);
    const text = this.#held.get(path) ?? "";
    // The text shown is rounded, so typing a default back in means exactly it.
    const usual = readPath(this.recommended, path);
    return usual !== undefined && text === field.format(usual)
      ? usual
      : field.parse(text);
  }
}

/** What a field shows for a car. Blank for what the car doesn't have. */
function shown(spec: CarSpec, path: string): string {
  const value = readPath(spec, path);
  return value === undefined ? "" : fieldAt(path).format(value);
}

function fieldAt(path: string): Field {
  const field = FIELDS.find((field) => field.path === path);
  if (!field) throw new Error(`no field for ${path}`);
  return field;
}

/** The physics' objection to a car, in the units on the page. */
function explain(error: SpecError, edited: string[]): string {
  const field = FIELDS.find(({ path }) => path === error.field);
  let reason = error.message;
  if (field && error.range) {
    const [min, max] = error.range.map((limit) => field.formatLimit(limit));
    reason = `must be from ${min} to ${withUnit(max ?? "", field)}`;
  }
  // Changing one value can rule out another, like the mass and the yaw inertia.
  const subject =
    field && !edited.includes(field.path)
      ? `Then ${field.label.toLowerCase()} ${reason}`
      : reason;
  return `${subject.charAt(0).toUpperCase()}${subject.slice(1)}.`;
}
