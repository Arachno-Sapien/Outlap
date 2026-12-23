// The timer over the view.
import type { Best, BestTimes } from "./best-times.ts";
import { make } from "./make.ts";
import type { Run } from "./run.ts";

/** Leaves the page alone if nothing changed, so it isn't read out again. */
function write(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}

const seconds = (time: number) => `${time.toFixed(3)} s`;

export class RunPanel {
  readonly #best: BestTimes;
  readonly #time = make("strong");
  readonly #message = make("p", { role: "status" });
  readonly #values = {
    "Last lap": make("dd"),
    Cones: make("dd"),
    "Off course": make("dd"),
    Best: make("dd"),
  };
  readonly #rows = Object.fromEntries(
    Object.entries(this.#values).map(([name, value]) => [
      name,
      [make("dt", { textContent: name }), value],
    ]),
  ) as Record<"Last lap" | "Cones" | "Off course" | "Best", HTMLElement[]>;
  #run: Run | undefined;
  /** The lap before this one. */
  #last: Run | undefined;
  #car = "";
  /** The time to beat, from before this run. */
  #toBeat: Best | undefined;
  #result: number | undefined;

  /** Who is driving, for the best times. */
  readonly #driver: () => string;

  constructor(root: HTMLElement, best: BestTimes, driver: () => string) {
    this.#driver = driver;
    this.#best = best;
    root.append(
      make("p", { className: "time" }, this.#time, " s"),
      this.#message,
      make("dl", {}, ...Object.values(this.#rows).flat()),
    );
  }

  /** Follows a new run in the car with this name, after `last` on a circuit. */
  start(run: Run, car: string, last?: Run) {
    this.#last = last;
    this.#run = run;
    this.#car = `${this.#driver()}, ${car}`;
    this.#toBeat = this.#best.get(run.track.id);
    this.#result = undefined;
  }

  /** Call every frame. */
  show() {
    const run = this.#run;
    if (!run) return;
    // Cones hit while slowing down still count, so this can change afterwards.
    if (run.result !== this.#result) this.#keepBest(run);

    const time = run.result ?? run.driven ?? run.clock;
    write(this.#time, time.toFixed(run.hasFinished ? 3 : 2));
    write(this.#message, this.#say(run));
    const { conePenalty, offCoursePenalty } = run.track;
    const count = (times: number, penalty: number | null) =>
      times && penalty
        ? `${times} (+${Number((times * penalty).toFixed(1))} s)`
        : String(times);
    const { circuit } = run.track;
    for (const [name, isShown] of [
      ["Last lap", Boolean(circuit)],
      ["Cones", !circuit],
      ["Off course", !circuit],
    ] as const) {
      this.#rows[name].forEach((part) => {
        part.hidden = !isShown;
      });
    }
    write(this.#values.Cones, count(run.hit.size, conePenalty));
    write(this.#values["Off course"], count(run.offCourse, offCoursePenalty));
    write(this.#values["Last lap"], this.#sayLast());
    const best = this.#best.get(run.track.id);
    write(
      this.#values.Best,
      best ? `${seconds(best.seconds)}, ${best.car}` : "None yet",
    );
  }

  #keepBest(run: Run) {
    this.#result = run.result;
    if (run.result === undefined) return;
    const best = this.#stands(run.result);
    this.#best.set(
      run.track.id,
      best ?? { seconds: run.result, car: this.#car },
    );
  }

  /** The time to beat, if this result hasn't beaten it. */
  #stands(result: number): Best | undefined {
    const best = this.#toBeat;
    return best && best.seconds <= result ? best : undefined;
  }

  #sayLast(): string {
    const last = this.#last;
    if (!last) return "None yet";
    return last.result === undefined ? "Didn't count" : seconds(last.result);
  }

  #say(run: Run): string {
    if (!run.counts && run.track.circuit) {
      return "All four wheels left the track, so this lap doesn't count.";
    }
    if (!run.counts) {
      return "Off course, so this run doesn't count. Reset the car to go again.";
    }
    if (run.driven !== undefined && run.result !== undefined) {
      const drive =
        run.penalty > 0
          ? `You drove ${seconds(run.driven)}, before penalties.`
          : "A clean run.";
      return `${drive} ${this.#stands(run.result) ? "" : "Your best yet. "}Reset the car to go again.`;
    }
    if (run.isLost && run.track.circuit) {
      return "You missed part of the lap. The next one starts at the line.";
    }
    if (run.isLost) {
      return "You missed part of the track. Go back to it, or reset the car.";
    }
    return run.hint;
  }
}
