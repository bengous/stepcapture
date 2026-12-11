// A step's marks, once drawn: dragged to move them while the page is edited and no tool draws, one change "Annuler"
// takes back; and each lit with its line under the screenshot when the pointer or the focus is on either, so that the
// person sees which line is which mark.
import { CHANGES } from "../labels.ts";
import { moveMark } from "../marks.ts";
import { editStep, marksOf } from "../story.ts";
import type { Editor } from "./actions.ts";
import { pointOn } from "./draw.ts";

/** A move under way: which mark, from where on which image, and its shape, shifted as the pointer goes. */
interface Move {
  readonly ref: number;
  readonly index: number;
  readonly image: HTMLImageElement;
  readonly from: { readonly x: number; readonly y: number };
  readonly shape: SVGGElement;
}

/** The least move kept, in the image's pixels: less is a click. */
const LEAST = 2;

/** The mark under `target` that a drag moves; `null` for none, or while a tool draws on its screenshot. */
function shapeUnder(target: EventTarget | null, editor: Editor): SVGGElement | null {
  const shape =
    target instanceof Element && editor.editing
      ? target.closest<SVGGElement>(".picture:not(.drawing) .mark-shape[data-mark]")
      : null;
  return shape?.dataset["mark"] === "" ? null : shape;
}

const refOf = (node: Element): number =>
  Number(node.closest<HTMLElement>("article.step[data-ref]")?.dataset["ref"]);

/** The shift from where the move started, in the image's pixels. */
function shiftOf(move: Move, event: PointerEvent): { readonly x: number; readonly y: number } {
  const to = pointOn(event, move.image);
  return { x: to.x - move.from.x, y: to.y - move.from.y };
}

function listenMoves(steps: HTMLElement, editor: Editor): void {
  let move: Move | null = null;
  steps.addEventListener("pointerdown", (event) => {
    const shape = shapeUnder(event.target, editor);
    const image = shape?.closest(".picture")?.querySelector("img") ?? null;
    if (shape === null || image === null) {
      return;
    }
    event.preventDefault();
    shape.setPointerCapture(event.pointerId);
    const index = Number(shape.dataset["mark"]);
    move = { ref: refOf(shape), index, image, from: pointOn(event, image), shape };
  });
  steps.addEventListener("pointermove", (event) => {
    if (move !== null) {
      const shift = shiftOf(move, event);
      move.shape.setAttribute("transform", `translate(${String(shift.x)} ${String(shift.y)})`);
    }
  });
  steps.addEventListener("pointerup", (event) => {
    const done = move;
    move = null;
    if (done === null) {
      return;
    }
    done.shape.removeAttribute("transform");
    const shift = shiftOf(done, event);
    const marks = marksOf(editor.story, done.ref);
    if (marks !== undefined && Math.hypot(shift.x, shift.y) >= LEAST) {
      const moved = moveMark(marks, done.index, shift.x, shift.y);
      editor.change(CHANGES.moveMark, editStep(editor.story, done.ref, { marks: moved }));
    }
  });
  steps.addEventListener("pointercancel", () => {
    move?.shape.removeAttribute("transform");
    move = null;
  });
  // A click on a mark moves it, and does not show the screenshot whole.
  steps.addEventListener("click", (event) => {
    if (shapeUnder(event.target, editor) !== null) {
      event.preventDefault();
    }
  });
}

/** Lights the mark and its line under the screenshot that `target` is on or in; none when it is on neither. */
function light(steps: HTMLElement, target: EventTarget | null): void {
  const on =
    target instanceof Element
      ? target.closest<HTMLElement | SVGElement>(".mark-list li[data-mark], .mark-shape[data-mark]")
      : null;
  const index = on?.dataset["mark"] ?? "";
  const step = on?.closest("article.step") ?? null;
  // An attribute, not a class: a node drawn again is matched by its class (`graft` in `dom.ts`).
  for (const lit of steps.querySelectorAll("[data-lit]")) {
    lit.removeAttribute("data-lit");
  }
  if (step !== null && index !== "") {
    for (const both of step.querySelectorAll(`[data-mark="${index}"]:is(li, .mark-shape)`)) {
      both.setAttribute("data-lit", "");
    }
  }
}

export function listenMarks(steps: HTMLElement, editor: Editor): void {
  listenMoves(steps, editor);
  for (const type of ["pointerover", "focusin"] as const) {
    steps.addEventListener(type, (event) => {
      light(steps, event.target);
    });
  }
}
