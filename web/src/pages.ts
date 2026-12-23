// The pages of the game, from home to the race.
//
// The page is kept in the address, as in /#track, so the browser's own back and
// forward buttons work and a page can be opened again.
import { make } from "./make.ts";

export const PAGES = ["home", "car", "track", "race"] as const;
export type Page = (typeof PAGES)[number];

const TITLES: Record<Page, string> = {
  home: "Home",
  car: "Car",
  track: "Track",
  race: "Race",
};

export function pageFrom(hash: string): Page {
  const name = hash.replace(/^#/, "");
  return PAGES.find((page) => page === name) ?? "home";
}

/** The page before or after this one, if there is one. */
export const pageBeside = (page: Page, by: 1 | -1): Page | undefined =>
  PAGES[PAGES.indexOf(page) + by];

interface Options {
  /** Asked before leaving a page. Return false to stay. */
  canLeave(page: Page): boolean;
  onOpen(page: Page): void;
}

/**
 * Shows one page at a time out of the elements called `page-home` and so on, and
 * gives each its steps along the top and its buttons at the bottom.
 */
export function mountPages(
  find: (id: string) => HTMLElement,
  { canLeave, onOpen }: Options,
) {
  let open: Page | undefined;
  const go = (page: Page) => {
    location.hash = page;
  };
  const button = (textContent: string, page: Page, className = "") => {
    const element = make("button", { type: "button", textContent, className });
    element.addEventListener("click", () => go(page));
    return element;
  };

  for (const page of PAGES) {
    // The race has the whole screen, with its way back in the bar.
    if (page === "race") continue;
    const steps = PAGES.map((step) => {
      const link = make("a", { href: `#${step}`, textContent: TITLES[step] });
      if (step === page) link.setAttribute("aria-current", "step");
      return make("li", {}, link);
    });
    const [back, next] = [pageBeside(page, -1), pageBeside(page, 1)];
    const nextLabel = { home: "Play", car: "Next: track", track: "Race" }[page];
    find(`page-${page}`).append(
      make(
        "footer",
        {},
        ...(back ? [button("Back", back)] : []),
        ...(next ? [button(nextLabel, next, "main")] : []),
      ),
    );
    if (page !== "home") {
      const nav = make("nav", {}, make("ol", { className: "steps" }, ...steps));
      nav.ariaLabel = "Steps";
      find(`page-${page}`).prepend(nav);
    }
  }

  function show() {
    const page = pageFrom(location.hash);
    if (page === open) return;
    if (open && !canLeave(open)) {
      // Puts the address back without adding another step to go back through.
      history.replaceState(null, "", `#${open}`);
      return;
    }
    const isFirst = open === undefined;
    open = page;
    for (const other of PAGES) find(`page-${other}`).hidden = other !== page;
    document.body.dataset.page = page;
    document.title = page === "home" ? "Outlap" : `${TITLES[page]} | Outlap`;
    onOpen(page);
    // Screen readers start reading at the top of the new page.
    if (!isFirst) find(`page-${page}`).focus({ preventScroll: true });
  }
  addEventListener("hashchange", show);

  return {
    go,
    /** Opens the page in the address, once everything else is ready. */
    start: show,
    get open(): Page {
      return open ?? "home";
    },
  };
}
