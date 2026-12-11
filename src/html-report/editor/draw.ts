// Drawing on a step's screenshot with the mouse, while the page is edited: the person picks a tool under the
// screenshot, then drags on it (an arrow, a frame, an area to hide) or clicks it (a text). What is drawn shows as it
// is dragged, and becomes a mark of the step on release: one change, which "Annuler" takes back. Échap puts the
// tool down.
import { htmlText } from "../html.ts";
import { CHANGES, EDIT } from "../labels.ts";
import { markShape } from "../mark-view.ts";
import { MARK_KINDS, withMark } from "../marks.ts";
import type { Mark, MarkKind } from "../marks.ts";
import { editStep, marksOf } from "../story.ts";
import type { Editor } from "./actions.ts";

/** The shortest arrow and the smallest frame drawn, in the image's pixels: less is a slip of the mouse. */
const SMALLEST = 6;

interface Size {
  readonly width: number;
  readonly height: number;
}
interface Point {
  readonly x: number;
  readonly y: number;
}

/** The tool picked, and the step whose screenshot it draws on. */
interface Tool {
  readonly ref: number;
  readonly kind: MarkKind;
}

export interface Drawing {
  /** Picks the tool `kind` for the step `ref`, or puts it down when it was the one picked. */
  pick: (ref: number, kind: string) => void;
  /** Says on the page which tool is picked, after the page is drawn again. */
  show: () => void;
}

const clamp = (value: number, most: number): number =>
  Math.round(Math.min(most, Math.max(0, value)));

/** Where `event` is on `image`, in the image's own pixels, inside it. */
function pointOn(event: PointerEvent, image: HTMLImageElement): Point {
  const box = image.getBoundingClientRect();
  return {
    x: clamp(((event.clientX - box.left) / box.width) * image.naturalWidth, image.naturalWidth),
    y: clamp(((event.clientY - box.top) / box.height) * image.naturalHeight, image.naturalHeight),
  };
}

/** The mark `kind` from `from` to `to`; `null` when it is too small to be meant. */
function markOf(kind: MarkKind, from: Point, to: Point): Mark | null {
  switch (kind) {
    case "arrow":
      return Math.hypot(to.x - from.x, to.y - from.y) < SMALLEST
        ? null
        : { kind, x1: from.x, y1: from.y, x2: to.x, y2: to.y };
    case "label":
      return { kind, x: to.x, y: to.y, text: EDIT.newLabel };
    default: {
      const box = {
        x: Math.min(from.x, to.x),
        y: Math.min(from.y, to.y),
        w: Math.abs(to.x - from.x),
        h: Math.abs(to.y - from.y),
      };
      return box.w < SMALLEST || box.h < SMALLEST ? null : { kind, ...box };
    }
  }
}

const refOf = (node: Element): number =>
  Number(node.closest<HTMLElement>("article.step[data-ref]")?.dataset["ref"]);

/** The layer the mark being drawn shows in, over the image, until it is released. */
function sketchLayer(picture: Element, size: Size): SVGSVGElement {
  const layer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  layer.setAttribute("class", "marks sketch");
  layer.setAttribute("viewBox", `0 0 ${String(size.width)} ${String(size.height)}`);
  layer.setAttribute("preserveAspectRatio", "none");
  picture.append(layer);
  return layer;
}

/** What is being drawn: where the drag started, on which image, and the layer it shows in. */
interface Stroke {
  readonly from: Point;
  readonly image: HTMLImageElement;
  readonly layer: SVGSVGElement;
}

/** The tool picked and the stroke under way, which the listeners share. */
interface State {
  tool: Tool | null;
  stroke: Stroke | null;
}

const sizeOf = (image: HTMLImageElement): Size => ({
  width: image.naturalWidth,
  height: image.naturalHeight,
});

/** Says on the page which tool is picked: its button pressed, its screenshot drawn on. */
function showTool(steps: HTMLElement, { tool }: State): void {
  for (const button of steps.querySelectorAll<HTMLElement>("[data-action=tool]")) {
    const on = tool !== null && refOf(button) === tool.ref && button.dataset["tool"] === tool.kind;
    button.setAttribute("aria-pressed", String(on));
  }
  for (const picture of steps.querySelectorAll("figure.shot .picture")) {
    picture.classList.toggle("drawing", tool !== null && refOf(picture) === tool.ref);
  }
}

/** The screenshot under `target` that the picked tool draws on; `null` for none. */
function pictureUnder(target: EventTarget | null, state: State, editor: Editor): Element | null {
  const picture =
    target instanceof Element && editor.editing ? target.closest("figure.shot .picture") : null;
  return picture !== null && refOf(picture) === state.tool?.ref ? picture : null;
}

/** Makes what was drawn a mark of the step, and puts a text's field under the focus to write it. */
function keep(
  steps: HTMLElement,
  editor: Editor,
  ref: number,
  image: HTMLImageElement,
  mark: Mark,
): void {
  const marks = withMark(marksOf(editor.story, ref), sizeOf(image), mark);
  editor.change(CHANGES.mark, editStep(editor.story, ref, { marks }));
  if (mark.kind === "label") {
    const field = steps.querySelector<HTMLInputElement>(
      `article.step[data-ref="${String(ref)}"] [data-field=label][data-mark="${String(marks.items.length - 1)}"]`,
    );
    field?.focus();
    field?.select();
  }
}

/** Listens to the mouse on the screenshots: a drag draws, its release keeps the mark. */
function listenStrokes(steps: HTMLElement, state: State, editor: Editor): void {
  steps.addEventListener("pointerdown", (event) => {
    const picture = pictureUnder(event.target, state, editor);
    const image = picture?.querySelector("img") ?? null;
    if (picture === null || image === null) {
      return;
    }
    event.preventDefault();
    picture.setPointerCapture(event.pointerId);
    state.stroke = {
      from: pointOn(event, image),
      image,
      layer: sketchLayer(picture, sizeOf(image)),
    };
  });
  steps.addEventListener("pointermove", (event) => {
    const { stroke, tool } = state;
    if (stroke !== null && tool !== null) {
      const mark = markOf(tool.kind, stroke.from, pointOn(event, stroke.image));
      const marks = { ...sizeOf(stroke.image), items: [] };
      stroke.layer.innerHTML = mark === null ? "" : htmlText(markShape(mark, marks));
    }
  });
  steps.addEventListener("pointerup", (event) => {
    const { stroke, tool } = state;
    state.stroke = null;
    stroke?.layer.remove();
    const mark =
      stroke === null || tool === null
        ? null
        : markOf(tool.kind, stroke.from, pointOn(event, stroke.image));
    if (stroke !== null && tool !== null && mark !== null) {
      keep(steps, editor, tool.ref, stroke.image, mark);
    }
  });
  steps.addEventListener("pointercancel", () => {
    state.stroke?.layer.remove();
    state.stroke = null;
  });
}

export function listenDrawing(steps: HTMLElement, editor: Editor): Drawing {
  const state: State = { tool: null, stroke: null };
  listenStrokes(steps, state, editor);
  // A click on a screenshot shows it whole, but not while a tool draws on it.
  steps.addEventListener("click", (event) => {
    if (pictureUnder(event.target, state, editor) !== null) {
      event.preventDefault();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.tool !== null) {
      state.tool = null;
      showTool(steps, state);
    }
  });
  return {
    pick: (ref, kind) => {
      const picked = MARK_KINDS.find((one) => one === kind);
      const same = state.tool?.ref === ref && state.tool.kind === picked;
      state.tool = picked === undefined || same ? null : { ref, kind: picked };
      showTool(steps, state);
    },
    show: () => {
      showTool(steps, state);
    },
  };
}
