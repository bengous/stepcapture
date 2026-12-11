// How the person's marks show over a screenshot, drawn in the image's pixels so that they follow it at any size, in
// the theme's highlighter yellow edged with graphite as the frame around a step's element is; and the tools that draw
// them, while the page is edited.
import { html } from "./html.ts";
import type { Html } from "./html.ts";
import { EDIT } from "./labels.ts";
import { LABEL_LIMIT } from "./marks.ts";
import type { Mark, MarkKind, Marks } from "./marks.ts";

/** The width of a mark's line, in the pixels of the image `marks` is on. */
const lineWidth = (marks: Marks): number =>
  Math.max(2, Math.round(Math.max(marks.width, marks.height) / 320));

/** The size of a mark's text, in the image's pixels. */
const textSize = (marks: Marks): number => Math.max(14, Math.round(marks.width / 60));

/** A line drawn twice: graphite under, yellow over, so that it shows on any page. */
function edged(shape: (width: number) => Html, width: number): Html {
  return html`${shape(width + 2)}${shape(width)}`;
}

/** The arrowhead's three points at the end of an arrow, as a polygon's `points`. */
function head(mark: Extract<Mark, { kind: "arrow" }>, width: number): string {
  const angle = Math.atan2(mark.y2 - mark.y1, mark.x2 - mark.x1);
  const length = width * 5;
  const spread = width * 3;
  const back = { x: mark.x2 - Math.cos(angle) * length, y: mark.y2 - Math.sin(angle) * length };
  const side = { x: -Math.sin(angle) * spread, y: Math.cos(angle) * spread };
  return [
    [mark.x2, mark.y2],
    [back.x + side.x, back.y + side.y],
    [back.x - side.x, back.y - side.y],
  ]
    .map(([x = 0, y = 0]) => `${String(Math.round(x))},${String(Math.round(y))}`)
    .join(" ");
}

function arrowShape(mark: Extract<Mark, { kind: "arrow" }>, width: number): Html {
  return html`<g class="mark-shape">
    ${edged(
      (stroke) =>
        html`<line
          x1="${mark.x1}"
          y1="${mark.y1}"
          x2="${mark.x2}"
          y2="${mark.y2}"
          stroke-width="${stroke}"
        />`,
      width,
    )}
    <polygon points="${head(mark, width)}" stroke-width="${width}" />
  </g>`;
}

function boxShape(mark: Extract<Mark, { kind: "box" }>, width: number): Html {
  return html`<g class="mark-shape">
    ${edged(
      (stroke) =>
        html`<rect
          x="${mark.x}"
          y="${mark.y}"
          width="${mark.w}"
          height="${mark.h}"
          rx="${width * 2}"
          stroke-width="${stroke}"
        />`,
      width,
    )}
  </g>`;
}

/** A text on a yellow tag; its width is guessed from its length, the font being the reader's. */
function labelShape(mark: Extract<Mark, { kind: "label" }>, size: number, width: number): Html {
  return html`<g class="mark-label">
    <rect
      x="${mark.x}"
      y="${mark.y - size * 1.2}"
      width="${Math.round(mark.text.length * size * 0.58 + size * 0.8)}"
      height="${Math.round(size * 1.6)}"
      rx="${Math.round(size * 0.3)}"
      stroke-width="${width / 2}"
    />
    <text x="${mark.x + size * 0.4}" y="${mark.y}" font-size="${size}">${mark.text}</text>
  </g>`;
}

/** One mark, drawn in the pixels of the image `marks` is on. */
export function markShape(mark: Mark, marks: Marks): Html {
  const width = lineWidth(marks);
  switch (mark.kind) {
    case "arrow":
      return arrowShape(mark, width);
    case "box":
      return boxShape(mark, width);
    case "label":
      return labelShape(mark, textSize(marks), width);
    default:
      return html`<rect
        class="mark-area"
        x="${mark.x}"
        y="${mark.y}"
        width="${mark.w}"
        height="${mark.h}"
      />`;
  }
}

/**
 * The layer over a screenshot: the step's own marks, and `areas`, the areas hidden on any step that shows the same
 * image, which the image saved holds painted over. `null` when there is nothing to draw.
 */
export function marksLayer({
  marks,
  areas,
}: {
  readonly marks: Marks | undefined;
  readonly areas: Marks | undefined;
}): Html | null {
  const size = marks ?? areas;
  if (size === undefined) {
    return null;
  }
  return html`<svg
    class="marks"
    viewBox="0 0 ${size.width} ${size.height}"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    ${(areas?.items ?? []).map((area) => markShape(area, size))}
    ${(marks?.items ?? []).filter((mark) => mark.kind !== "hide").map((mark) => markShape(mark, size))}
  </svg>`;
}

/** Each tool, its sign and its name. */
const TOOLS: Readonly<Record<MarkKind, { readonly sign: string; readonly name: string }>> = {
  arrow: { sign: "↗", name: EDIT.markArrow },
  box: { sign: "▭", name: EDIT.markBox },
  label: { sign: "T", name: EDIT.markLabel },
  hide: { sign: "▮", name: EDIT.markHide },
};

/** One mark in the list under the screenshot: what it is, a text's field, and the button that takes it away. */
function markLine(mark: Mark, index: number): Html {
  return html`<li>
    ${TOOLS[mark.kind].sign}
    ${
      mark.kind === "label"
        ? html`<input
            class="label-input"
            data-field="label"
            data-mark="${index}"
            maxlength="${LABEL_LIMIT}"
            value="${mark.text}"
            aria-label="${EDIT.markText}"
          />`
        : TOOLS[mark.kind].name
    }
    <button
      type="button"
      class="icon danger"
      data-action="unmark"
      data-mark="${index}"
      title="${EDIT.unmark}"
      aria-label="${EDIT.unmark}"
    >
      ✕
    </button>
  </li>`;
}

/**
 * The tools that draw on a screenshot, and the list of its marks, while the page is edited. `canHide` is whether the
 * image is inside the page, which can then be saved with an area painted over.
 */
export function markTools(marks: Marks | undefined, canHide: boolean): Html {
  const kinds = (Object.keys(TOOLS) as MarkKind[]).filter((kind) => canHide || kind !== "hide");
  return html`<div class="mark-tools edit-only">
    <span class="seg" role="group" aria-label="${EDIT.markTools}"
      >${kinds.map(
        (kind) =>
          html`<button
            type="button"
            data-action="tool"
            data-tool="${kind}"
            aria-pressed="false"
            title="${kind === "hide" ? EDIT.markHideHint : EDIT.markHint}"
          >
            ${TOOLS[kind].sign} ${TOOLS[kind].name}
          </button>`,
      )}</span
    >
    ${
      marks === undefined
        ? null
        : html`<ol class="mark-list">
            ${marks.items.map((mark, index) => markLine(mark, index))}
          </ol>`
    }
  </div>`;
}
