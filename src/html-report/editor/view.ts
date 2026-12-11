// Drawing the page again after a change, with the templates the export wrote it with. A step is drawn again only
// when what it shows changed, and keeps its screenshot's node, whose image is not decoded again; its number is set in
// place. The rest, the parts' titles, the bands, the index and the head of the page, is small and drawn whole.
import { heading, overview, titleOf } from "../cover.ts";
import { htmlText } from "../html.ts";
import type { Html } from "../html.ts";
import { indexNav } from "../index-nav.ts";
import { EDIT, WORDS } from "../labels.ts";
import { pieces, setAsideView } from "../pieces.ts";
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

/** What a field or a button is, in its step, its part or the heading: the same after its node is drawn again. */
function fieldKey(field: Element | null): string | null {
  if (!(field instanceof HTMLElement) || field === document.body) {
    return null;
  }
  const owner = field.closest<HTMLElement>("[data-ref], [data-section], .heading");
  if (owner === null) {
    return null;
  }
  const what = [field.dataset["field"], field.dataset["action"], field.dataset["phase"]].join(":");
  return `${owner.dataset["ref"] ?? owner.dataset["section"] ?? "heading"}|${what}`;
}

const isField = (node: Element): node is HTMLInputElement | HTMLTextAreaElement =>
  node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement;

/**
 * Draws `within` again with `draw`, keeping each text field the person may be in: a field is put back in place of
 * its new copy, with the text the story gives it unless the focus is in it. A field left for another fires its
 * change, which draws the page again, before the focus reaches the other: the other must still be in the page then.
 * The focus, lost when its node leaves the page, goes back to the same field or button.
 */
function keepingFields(within: HTMLElement, draw: () => void): void {
  const focused = fieldKey(document.activeElement);
  const fields = new Map<string, HTMLInputElement | HTMLTextAreaElement>();
  for (const field of within.querySelectorAll("[data-field]")) {
    const key = fieldKey(field);
    if (key !== null && isField(field)) {
      fields.set(key, field);
    }
  }
  draw();
  for (const fresh of within.querySelectorAll("[data-field]")) {
    const kept = fields.get(fieldKey(fresh) ?? "");
    if (kept !== undefined && kept !== fresh && isField(fresh)) {
      if (kept !== document.activeElement && kept.value !== fresh.value) {
        kept.value = fresh.value;
      }
      fresh.replaceWith(kept);
    }
  }
  if (focused === null || within.contains(document.activeElement)) {
    return;
  }
  for (const control of within.querySelectorAll<HTMLElement>("[data-field], [data-action]")) {
    if (fieldKey(control) === focused) {
      control.focus();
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

/** What a step's node shows, but its number, which is set in place. */
const shows = (step: StepView): string => JSON.stringify({ ...step, number: 0 });

/**
 * Draws the list of steps for a story. Each step's node is kept, by its index in `steps.json`, with what it shows:
 * drawn again only when that changes, its screenshot's node kept, whose image is not decoded again.
 */
function stepsDrawer(
  { session, shots, story: opened }: PageData,
  parts: PageParts,
): (story: Story) => void {
  const drawn = new Map<number, { node: Element; shows: string }>();
  const views = new Map<number, StepView>(
    opened.removed.map((ref) => [ref, setAsideView(ref)] as const),
  );
  for (const piece of pieces(session, opened, shots)) {
    if (piece.kind === "step") {
      views.set(piece.view.ref, piece.view);
    }
  }
  for (const node of document.querySelectorAll<HTMLElement>("article.step[data-ref]")) {
    const step = views.get(Number(node.dataset["ref"]));
    if (step !== undefined) {
      drawn.set(step.ref, { node, shows: shows(step) });
    }
  }
  const stepNode = (step: StepView, make: () => Html): Element => {
    const known = drawn.get(step.ref);
    if (known?.shows === shows(step)) {
      return known.node;
    }
    const node = element(make());
    const figure = known?.node.querySelector("figure.shot");
    if (figure !== undefined && figure !== null) {
      node.querySelector("figure.shot")?.replaceWith(figure);
    }
    drawn.set(step.ref, { node, shows: shows(step) });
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
    // Every step is in the page from the start, shown or set aside: a step set aside keeps its node, hidden.
    parts.setAside.replaceChildren(...story.removed.flatMap((ref) => drawn.get(ref)?.node ?? []));
  };
}

/** Returns what draws the page again for a story. */
export function view(data: PageData, parts: PageParts): (story: Story) => void {
  const { session } = data;
  const drawSteps = stepsDrawer(data, parts);
  return (story) => {
    keepingFields(parts.steps, () => {
      drawSteps(story);
    });
    keepingFields(parts.heading, () => {
      parts.heading.replaceChildren(nodes(heading(session, story)));
    });
    const shown = shownSteps(story).length;
    parts.counted.textContent = `${WORDS.steps(shown)}.${EDIT.stepsKept(shown, story.removed.length)}`;
    parts.overview.replaceChildren(nodes(overview(session, story)));
    parts.index.replaceChildren(nodes(indexNav(session, story)));
    document.title = `${titleOf(session, story)} — ${WORDS.title}`;
  };
}
