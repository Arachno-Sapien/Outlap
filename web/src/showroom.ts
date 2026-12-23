// Turns the car round next to the pages before the race.
import type { TrackScene } from "./scene.ts";

/** Radians a second. Slow enough to look at one side while it goes by. */
const TURN_SPEED = 0.18;
/** The car waits this long after being turned by hand, s. */
const REST = 4;

export function mountShowroom(scene: TrackScene, view: HTMLElement) {
  /** From the front and a little to the left, which is its best side. */
  const FRONT = 0.62;
  let turn = FRONT;
  let rest = 0;
  let isHeld = false;
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  view.addEventListener("pointerdown", (event) => {
    if (document.body.dataset.page === "race") return;
    view.setPointerCapture(event.pointerId);
    let last = event.clientX;
    const follow = (moved: PointerEvent) => {
      turn -= (moved.clientX - last) * 0.008;
      last = moved.clientX;
      rest = REST;
    };
    const stop = () => {
      view.removeEventListener("pointermove", follow);
      view.removeEventListener("pointerup", stop);
      view.removeEventListener("pointercancel", stop);
    };
    view.addEventListener("pointermove", follow);
    view.addEventListener("pointerup", stop);
    view.addEventListener("pointercancel", stop);
  });

  return {
    /** Shows the front and stays still, or goes back to turning. */
    hold(shouldHold: boolean) {
      isHeld = shouldHold;
      if (isHeld) turn = FRONT;
    },
    /** Call every frame while a page is open. */
    draw(seconds: number) {
      rest = Math.max(rest - seconds, 0);
      if (rest === 0 && !isHeld && !still.matches) turn += TURN_SPEED * seconds;
      // The middle of what the page leaves free, as a share of the screen.
      const page = document.querySelector<HTMLElement>(".page:not([hidden])");
      const { width = 0, top = 0 } = page?.getBoundingClientRect() ?? {};
      const isBelow = top > 0;
      scene.drawShowroom(turn, seconds, {
        x: isBelow ? 0 : Math.min(width / innerWidth, 0.8) / 2,
        y: isBelow ? top / innerHeight / 2 - 0.5 : 0,
      });
    },
  };
}
