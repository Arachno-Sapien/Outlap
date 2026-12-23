// The buttons that copy a link, and the question when somebody opens one.
import { fromLink, isLink, type Shared, toLink } from "./link.ts";
import { make } from "./make.ts";

/** A button that copies a link to whatever `what` gives when it is pressed. */
export function linkButton(
  label: string,
  what: () => { shared: Shared; said: string },
): HTMLElement {
  const button = make("button", { type: "button", textContent: label });
  const status = make("p", { className: "hint", role: "status" });
  const field = make("input", { readOnly: true, hidden: true });
  field.ariaLabel = "Link";
  button.addEventListener("click", async () => {
    const { shared, said } = what();
    const page = `${location.origin}${location.pathname}`;
    const link = await toLink(shared, page);
    field.hidden = true;
    if (!link) {
      status.textContent =
        "This track has too many cones for a link. Send its CSV file instead.";
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      status.textContent = `Link copied. ${said}`;
    } catch {
      // The browser won't let the page copy, so the player has to.
      status.textContent = `Copy this link. ${said}`;
      field.hidden = false;
      field.value = link;
      field.select();
    }
  });
  return make(
    "div",
    { className: "link" },
    make("div", { className: "choices" }, button),
    status,
    field,
  );
}

interface Options {
  root: HTMLElement;
  isValid(spec: unknown): boolean;
  /** What is in it, in words, line by line. */
  describe(shared: Shared): string[];
  /** Starts using it. Gives back how to undo that, or nothing if it failed. */
  onTake(shared: Shared): Promise<(() => Promise<void>) | undefined>;
}

/** Asks whether to use what is in a link, when the page is opened with one. */
export function mountReceived({ root, isValid, describe, onTake }: Options) {
  const say = (text: string, ...more: Node[]) => {
    root.hidden = false;
    root.replaceChildren(make("p", { textContent: text }), ...more);
  };
  const button = (textContent: string, onClick: () => void) => {
    const element = make("button", { type: "button", textContent });
    element.addEventListener("click", onClick);
    return element;
  };
  const close = () => {
    root.hidden = true;
    root.replaceChildren();
  };

  async function look(hash: string) {
    if (!isLink(hash)) return;
    // So that opening the page again doesn't ask again.
    history.replaceState(null, "", "#home");
    const shared = await fromLink(hash, isValid);
    if (!shared) {
      say(
        "This link doesn't work. Part of it may be missing, so ask for it again.",
        make("div", { className: "choices" }, button("Close", close)),
      );
      return;
    }
    const take = button("Use it", async () => {
      const undo = await onTake(shared);
      if (!undo) {
        say(
          "The car in this link didn't load. Check your connection and try again.",
          make(
            "div",
            { className: "choices" },
            button("No thanks", close),
            take,
          ),
        );
        return;
      }
      say(
        "It's ready. Press Play to have a look, or go straight to the race.",
        make(
          "div",
          { className: "choices" },
          button("Undo", async () => {
            await undo();
            close();
          }),
        ),
      );
    });
    take.className = "main";
    say(
      "Someone sent you this:",
      make(
        "ul",
        { className: "sent" },
        ...describe(shared).map((textContent) => make("li", { textContent })),
      ),
      make("div", { className: "choices" }, button("No thanks", close), take),
    );
  }

  root.hidden = true;
  // Before the pages see it, because they take it for a page that isn't there.
  addEventListener("hashchange", () => look(location.hash), { capture: true });
  return look(location.hash);
}
