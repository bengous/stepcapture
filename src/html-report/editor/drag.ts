// Moving a step or a part by dragging its line in the index, while the page is edited. A line shows a bar above or
// below it where the dragged one would land; the drop moves it in the story, which draws the page again.
import { CHANGES } from "../labels.ts";
import { moveItem } from "../story.ts";
import type { Editor } from "./actions.ts";

/** Where the dragged line would land, above or below the line under the pointer. */
const DROPS = ["drop-before", "drop-after"] as const;
const MARKS = ["dragging", ...DROPS] as const;

/** Takes `marks` off every line of `index`. */
function unmark(index: HTMLElement, marks: readonly string[]): void {
  for (const marked of index.querySelectorAll(marks.map((mark) => `.${mark}`).join(", "))) {
    marked.classList.remove(...marks);
  }
}

function lineOf(event: DragEvent): HTMLElement | null {
  return event.target instanceof Element ? event.target.closest<HTMLElement>("li[data-at]") : null;
}

/** Whether the pointer is on the lower half of `line`: the dragged one lands after it. */
function below(event: DragEvent, line: HTMLElement): boolean {
  const box = line.getBoundingClientRect();
  return event.clientY > box.top + box.height / 2;
}

export function listenDrag(index: HTMLElement, editor: Editor): void {
  /** The dragged line's item in the story, -1 while nothing is dragged. */
  let dragged = -1;
  index.addEventListener("dragstart", (event) => {
    const line = lineOf(event);
    if (line === null || !editor.editing) {
      event.preventDefault();
      return;
    }
    dragged = Number(line.dataset["at"]);
    event.dataTransfer?.setData("text/plain", line.textContent.trim());
    if (event.dataTransfer !== null) {
      event.dataTransfer.effectAllowed = "move";
    }
    line.classList.add("dragging");
  });
  index.addEventListener("dragover", (event) => {
    const line = lineOf(event);
    if (dragged < 0 || line === null) {
      return;
    }
    event.preventDefault();
    unmark(index, DROPS);
    line.classList.add(below(event, line) ? "drop-after" : "drop-before");
  });
  index.addEventListener("drop", (event) => {
    const line = lineOf(event);
    if (dragged < 0 || line === null) {
      return;
    }
    event.preventDefault();
    const to = Number(line.dataset["at"]) + (below(event, line) ? 1 : 0);
    const from = dragged;
    dragged = -1;
    editor.change(CHANGES.move, moveItem(editor.story, from, to));
  });
  index.addEventListener("dragend", () => {
    dragged = -1;
    unmark(index, MARKS);
  });
}
