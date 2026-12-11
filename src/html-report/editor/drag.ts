// Moving a step or a part by dragging, while the page is edited: a line of the index, or a step by its handle in the
// list of steps. The line or the step under the pointer shows a bar above or below it where the dragged one would
// land; the drop moves it in the story, which draws the page again.
import { CHANGES } from "../labels.ts";
import { moveItem } from "../story.ts";
import { itemAt } from "./actions.ts";
import type { Editor } from "./actions.ts";

/** Where the dragged one would land, above or below the one under the pointer. */
const DROPS = ["drop-before", "drop-after"] as const;
/** Every class a drag puts on an item. */
const DRAG_CLASSES = ["dragging", ...DROPS] as const;

/**
 * A list whose items are dragged: `item` selects them, `handle` what a drag starts from, and `at` gives an item's
 * index in the story.
 */
interface DragList {
  readonly within: HTMLElement;
  readonly item: string;
  readonly handle: string;
  readonly at: (item: HTMLElement) => number;
}

/** Takes the classes `names` off every item of `within`. */
function clear(within: HTMLElement, names: readonly string[]): void {
  for (const item of within.querySelectorAll(names.map((name) => `.${name}`).join(", "))) {
    item.classList.remove(...names);
  }
}

/** Whether the pointer is on the lower half of `item`: the dragged one lands after it. */
function below(event: DragEvent, item: HTMLElement): boolean {
  const box = item.getBoundingClientRect();
  return event.clientY > box.top + box.height / 2;
}

function listenList({ within, item, handle, at }: DragList, editor: Editor): void {
  const itemOf = (event: DragEvent): HTMLElement | null =>
    event.target instanceof Element ? event.target.closest<HTMLElement>(item) : null;
  /** The dragged item's index in the story, -1 while nothing is dragged. */
  let dragged = -1;
  within.addEventListener("dragstart", (event) => {
    const one = itemOf(event);
    const fromHandle = event.target instanceof Element && event.target.closest(handle) !== null;
    if (one === null || !fromHandle) {
      return;
    }
    if (!editor.editing) {
      event.preventDefault();
      return;
    }
    dragged = at(one);
    if (event.dataTransfer !== null) {
      event.dataTransfer.setData("text/plain", one.textContent.trim().slice(0, 200));
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setDragImage(one, 16, 16);
    }
    one.classList.add("dragging");
  });
  within.addEventListener("dragover", (event) => {
    const one = itemOf(event);
    if (dragged < 0 || one === null) {
      return;
    }
    event.preventDefault();
    clear(within, DROPS);
    one.classList.add(below(event, one) ? "drop-after" : "drop-before");
  });
  within.addEventListener("drop", (event) => {
    const one = itemOf(event);
    if (dragged < 0 || one === null) {
      return;
    }
    event.preventDefault();
    const to = at(one) + (below(event, one) ? 1 : 0);
    const from = dragged;
    dragged = -1;
    clear(within, DRAG_CLASSES);
    editor.change(CHANGES.move, moveItem(editor.story, from, to));
  });
  within.addEventListener("dragend", () => {
    dragged = -1;
    clear(within, DRAG_CLASSES);
  });
}

/** Lets the index's lines be dragged, and the steps by their handle. */
export function listenDrag(index: HTMLElement, steps: HTMLElement, editor: Editor): void {
  listenList(
    {
      within: index,
      item: "li[data-at]",
      handle: "li[data-at]",
      at: (line) => Number(line.dataset["at"]),
    },
    editor,
  );
  listenList(
    {
      within: steps,
      item: "article.step[data-ref], .section[data-section]",
      handle: ".handle",
      at: (one) => itemAt(editor.story, one),
    },
    editor,
  );
}
