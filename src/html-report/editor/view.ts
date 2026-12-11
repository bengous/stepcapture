// Drawing the page again after a change, with the templates the export wrote it with. A step or a part's title is
// drawn again only when what it shows changed, a step keeping its screenshot's node, whose image is not decoded again,
// and its number set in place; the index and the head of the page, only when they changed. The field being typed in
// stays in the page throughout (`dom.ts`).
import { heading, overview, titleOf } from "../cover.ts";
import { htmlText } from "../html.ts";
import { indexNav } from "../index-nav.ts";
import { EDIT, WORDS } from "../labels.ts";
import { pieces, setAsideView } from "../pieces.ts";
import type { StepView } from "../step.ts";
import { shownSteps } from "../story.ts";
import type { Story } from "../story.ts";
import { element, graft, keepingFocus, place, redraw, takeAttributes, typingIn } from "./dom.ts";
import type { History } from "./history.ts";
import type { PageData } from "./page-data.ts";

/** The parts of the page the script draws in, found once. */
export interface PageParts {
  readonly steps: HTMLElement;
  readonly setAside: HTMLElement;
  readonly index: HTMLElement;
  readonly heading: HTMLElement;
  readonly counted: HTMLElement;
  readonly overview: HTMLElement;
  readonly toolbar: HTMLElement;
}

function find(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) {
    throw new Error(`The page has no ${selector}: it is not a Stepcapture report.`);
  }
  return found;
}

export function pageParts(): PageParts {
  return {
    steps: find("main.steps"),
    setAside: find(".set-aside-steps"),
    index: find("nav.index"),
    heading: find(".cover .heading"),
    counted: find(".cover .counted"),
    overview: find(".cover .overview"),
    toolbar: find(".toolbar"),
  };
}

/** Writes in the toolbar what can be undone and whether the page has changes to save. */
export function drawStatus(toolbar: HTMLElement, history: History, savedAt: Date | null): void {
  const button = (action: string): HTMLButtonElement | null =>
    toolbar.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
  const undo = button("undo");
  if (undo !== null) {
    undo.disabled = history.undoable === null;
    undo.title =
      history.undoable === null ? "Ctrl+Z" : `${EDIT.undo} : ${history.undoable} (Ctrl+Z)`;
  }
  const redo = button("redo");
  if (redo !== null) {
    redo.disabled = history.redoable === null;
  }
  const status = toolbar.querySelector(".status");
  if (status === null) {
    return;
  }
  status.classList.toggle("unsaved", history.dirty);
  status.textContent = history.dirty
    ? `● ${EDIT.unsaved}`
    : savedAt === null
      ? ""
      : EDIT.savedAt(savedAt.toLocaleTimeString("fr", { timeStyle: "short" }));
}

/** What a step's node shows, but its number, which is set in place. */
const shows = (step: StepView): string => JSON.stringify({ ...step, number: 0 });

/** Sets a step's number, which its node is kept without, and its screenshot's text, which names it. */
function renumber(node: Element, number: string): void {
  const mark = node.querySelector(".number");
  if (mark !== null) {
    mark.textContent = number;
  }
  node.querySelector("figure.shot img")?.setAttribute("alt", WORDS.shotOf(number));
}

/** A node drawn, and what it shows, to tell whether a new drawing changes it. */
interface Drawn {
  readonly node: Element;
  readonly shows: string;
}

/**
 * The node for what `said` says, `known` drawn before: `known` itself when it shows that already, or when the person
 * is typing in it, given the new drawing around the field; else the new drawing, which `adopt` may give parts of
 * `known`.
 */
function nodeFor(
  known: Drawn | undefined,
  said: string,
  make: () => Element,
  adopt?: (fresh: Element, old: Element) => void,
): Element {
  if (known?.shows === said) {
    return known.node;
  }
  const fresh = make();
  if (known === undefined) {
    return fresh;
  }
  adopt?.(fresh, known.node);
  const typing = typingIn(known.node);
  if (typing !== null && graft(known.node, fresh, typing)) {
    takeAttributes(known.node, fresh);
    return known.node;
  }
  return fresh;
}

/** Gives a step's new drawing the screenshot's image of the old one, which is then not decoded again. */
function keepShot(fresh: Element, old: Element): void {
  const image = old.querySelector("figure.shot img");
  if (image !== null) {
    fresh.querySelector("figure.shot img")?.replaceWith(image);
  }
}

/** The steps' views as the page was written, those set aside with them. */
function openedViews({ session, shots, story, twins }: PageData): Map<number, StepView> {
  const views = new Map<number, StepView>(
    story.removed.map((ref) => [ref, setAsideView(ref)] as const),
  );
  for (const piece of pieces(session, story, shots, twins)) {
    if (piece.kind === "step") {
      views.set(piece.view.ref, piece.view);
    }
  }
  return views;
}

/** Draws the list of steps for a story, each step kept by its index in `steps.json`, each part's title by its id. */
function stepsDrawer(data: PageData, parts: PageParts): (story: Story) => void {
  const { session, shots, twins } = data;
  const steps = new Map<number, Drawn>();
  const sections = new Map<string, Drawn>();
  const views = openedViews(data);
  for (const node of document.querySelectorAll<HTMLElement>("article.step[data-ref]")) {
    const step = views.get(Number(node.dataset["ref"]));
    if (step !== undefined) {
      steps.set(step.ref, { node, shows: shows(step) });
    }
  }
  return (story) => {
    const list = pieces(session, story, shots, twins).map((piece) => {
      switch (piece.kind) {
        case "step": {
          const said = shows(piece.view);
          const node = nodeFor(
            steps.get(piece.view.ref),
            said,
            () => element(piece.html()),
            keepShot,
          );
          steps.set(piece.view.ref, { node, shows: said });
          renumber(node, String(piece.view.number));
          return node;
        }
        case "section": {
          const said = htmlText(piece.html);
          const node = nodeFor(sections.get(piece.id), said, () => element(piece.html));
          sections.set(piece.id, { node, shows: said });
          return node;
        }
        default:
          return element(piece.html);
      }
    });
    place(parts.steps, list);
    // Every step is in the page from the start, shown or set aside: a step set aside keeps its node, hidden.
    place(
      parts.setAside,
      story.removed.flatMap((ref) => steps.get(ref)?.node ?? []),
    );
  };
}

/** Returns what draws the page again for a story. */
export function view(data: PageData, parts: PageParts): (story: Story) => void {
  const { session } = data;
  const drawSteps = stepsDrawer(data, parts);
  let headingDrawn: string | null = null;
  let indexDrawn: string | null = null;
  let overviewDrawn: string | null = null;
  return (story) => {
    keepingFocus(parts.steps, () => {
      drawSteps(story);
    });
    keepingFocus(parts.heading, () => {
      headingDrawn = redraw(parts.heading, heading(session, story), headingDrawn);
    });
    const shown = shownSteps(story).length;
    parts.counted.textContent = EDIT.counted(shown, story.removed.length);
    overviewDrawn = redraw(parts.overview, overview(session, story), overviewDrawn);
    indexDrawn = redraw(parts.index, indexNav(session, story), indexDrawn);
    document.title = `${titleOf(session, story)} — ${WORDS.title}`;
  };
}
