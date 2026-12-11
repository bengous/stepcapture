// Drawing the page again after a change, with the templates the export wrote it with. A step is drawn again only
// when what it shows changed, and keeps its screenshot's node, whose image is not decoded again; its number is set in
// place. The rest, the parts' titles, the bands, the index and the head of the page, is small and drawn whole.
import { heading, overview, titleOf } from "../cover.ts";
import { htmlText } from "../html.ts";
import type { Html } from "../html.ts";
import { indexNav } from "../index-nav.ts";
import { EDIT, WORDS } from "../labels.ts";
import { pieces } from "../pieces.ts";
import type { StepView } from "../step.ts";
import { shownSteps } from "../story.ts";
import type { Story } from "../story.ts";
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

/** The templates' markup, as nodes. */
function nodes(markup: Html): DocumentFragment {
  const template = document.createElement("template");
  template.innerHTML = htmlText(markup);
  return template.content;
}

function element(markup: Html): Element {
  const made = nodes(markup).firstElementChild;
  if (made === null) {
    throw new Error("A template made no element.");
  }
  return made;
}

/** What a field or a button is, in its step or part: the same after its node is drawn again. */
function fieldKey(field: Element | null): string | null {
  if (!(field instanceof HTMLElement) || field === document.body) {
    return null;
  }
  const owner = field.closest<HTMLElement>("[data-ref], [data-section], .heading");
  if (owner === null) {
    return null;
  }
  const { ref, section } = { ref: owner.dataset["ref"], section: owner.dataset["section"] };
  const what = [field.dataset["field"], field.dataset["action"], field.dataset["phase"]].join(":");
  return `${ref ?? section ?? "heading"}|${what}`;
}

/** Draws `within` again with `draw`, and gives the focus back to the field that had it. */
function keepingFocus(within: HTMLElement, draw: () => void): void {
  const key = fieldKey(document.activeElement);
  draw();
  if (key === null || within.contains(document.activeElement)) {
    return;
  }
  for (const field of within.querySelectorAll<HTMLElement>("[data-field], [data-action]")) {
    if (fieldKey(field) === key) {
      field.focus();
      return;
    }
  }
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

/**
 * Draws the list of steps for a story. Each step's node is kept, by its index in `steps.json`, with what it showed:
 * `null` for a step the page was opened with, which shows what the story says; a step set aside is drawn again when
 * it is put back.
 */
function stepsDrawer({ session, shots }: PageData, parts: PageParts): (story: Story) => void {
  const drawn = new Map<number, { readonly node: Element; shows: string | null }>();
  for (const node of parts.steps.querySelectorAll<HTMLElement>("article.step[data-ref]")) {
    drawn.set(Number(node.dataset["ref"]), { node, shows: null });
  }
  for (const node of parts.setAside.querySelectorAll<HTMLElement>("article.step[data-ref]")) {
    drawn.set(Number(node.dataset["ref"]), { node, shows: "set aside" });
  }
  const stepNode = (shown: StepView, make: () => Html): Element => {
    const shows = JSON.stringify({ ...shown, number: 0 });
    const known = drawn.get(shown.ref);
    if (known !== undefined && (known.shows === shows || known.shows === null)) {
      known.shows = shows;
      return known.node;
    }
    const node = element(make());
    const figure = known?.node.querySelector("figure.shot");
    if (figure !== undefined && figure !== null) {
      node.querySelector("figure.shot")?.replaceWith(figure);
    }
    drawn.set(shown.ref, { node, shows });
    return node;
  };
  return (story) => {
    const list = pieces(session, story, shots).map((piece) => {
      if (piece.kind !== "step") {
        return element(piece.html);
      }
      const node = stepNode(piece.view, piece.html);
      const number = node.querySelector(".number");
      if (number !== null) {
        number.textContent = String(piece.view.number);
      }
      return node;
    });
    parts.steps.replaceChildren(...list);
    parts.setAside.replaceChildren(
      ...story.removed.flatMap((ref) => {
        // Every step is in the page, shown or set aside, from the start.
        const known = drawn.get(ref);
        if (known === undefined) {
          return [];
        }
        known.shows = "set aside";
        return [known.node];
      }),
    );
  };
}

/** Returns what draws the page again for a story. */
export function view(data: PageData, parts: PageParts): (story: Story) => void {
  const { session } = data;
  const drawSteps = stepsDrawer(data, parts);
  return (story) => {
    keepingFocus(parts.steps, () => {
      drawSteps(story);
    });
    keepingFocus(parts.heading, () => {
      parts.heading.replaceChildren(nodes(heading(session, story)));
    });
    const shown = shownSteps(story).length;
    parts.counted.textContent = `${WORDS.steps(shown)}.${EDIT.stepsKept(shown, story.removed.length)}`;
    parts.overview.replaceChildren(nodes(overview(session, story)));
    parts.index.replaceChildren(nodes(indexNav(session, story)));
    document.title = `${titleOf(session, story)} — ${WORDS.title}`;
  };
}
