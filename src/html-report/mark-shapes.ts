// How a mark is drawn over a screenshot, in the image's own pixels so that it follows the image at any size: an
// arrow, a frame or a text in the theme's red pen, apart from the yellow frame that says where the step acted, and an
// area hidden as a graphite bar. While the page is edited, each mark of a step carries its number, the one its line
// under the screenshot shows.
import { html } from "./html.ts";
import type { Html } from "./html.ts";
import type { Drawn, Mark } from "./marks.ts";

/** The size of the image a mark is on, in its pixels. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

type Arrow = Extract<Mark, { kind: "arrow" }>;
type Label = Extract<Mark, { kind: "label" }>;

/** The width of a mark's line, in the pixels of the image. */
const lineWidth = (size: Size): number =>
  Math.max(2, Math.round(Math.max(size.width, size.height) / 320));

/** The size of a mark's text, in the image's pixels. */
const textSize = (size: Size): number => Math.max(14, Math.round(size.width / 60));

/** How wide a letter is, as a share of the text's size: a guess, the font being the reader's. */
const LETTER = 0.58;

const clamp = (value: number, least: number, most: number): number =>
  Math.round(Math.max(least, Math.min(most, value)));

/** A line drawn twice: a white line under, the red over, so that it shows on any page. */
function edged(shape: (width: number) => Html, width: number): Html {
  return html`${shape(width + 2)}${shape(width)}`;
}

/** The arrowhead's three points at the end of an arrow, as a polygon's `points`. */
function head(mark: Arrow, width: number): string {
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

function arrowShape(mark: Arrow, width: number): Html {
  return html`${edged(
      (stroke) =>
        html`<line
          x1="${mark.x1}"
          y1="${mark.y1}"
          x2="${mark.x2}"
          y2="${mark.y2}"
          stroke-width="${stroke}"
        />`,
      width,
    )} <polygon points="${head(mark, width)}" stroke-width="${width / 2}" />`;
}

function boxShape(mark: Extract<Mark, { kind: "box" }>, width: number): Html {
  return edged(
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
  );
}

/** `text` in lines of at most `most` letters, cut between words, and inside a word longer than a line. */
export function wrapped(text: string, most: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/u).filter((one) => one !== "")) {
    for (let piece = word; piece !== ""; piece = piece.slice(most)) {
      const part = piece.slice(0, most);
      if (line !== "" && line.length + 1 + part.length <= most) {
        line = `${line} ${part}`;
        continue;
      }
      if (line !== "") {
        lines.push(line);
      }
      line = part;
    }
  }
  return line === "" ? lines : [...lines, line];
}

/** Where a text's tag stands: its lines, at most half the image wide, the tag kept inside the image. */
function labelBox(mark: Label, size: Size) {
  const letters = textSize(size);
  const lines = wrapped(mark.text, Math.max(8, Math.floor(size.width / 2 / (letters * LETTER))));
  const w = Math.round(
    Math.max(...lines.map((line) => line.length)) * letters * LETTER + letters * 0.8,
  );
  const h = Math.round(lines.length * letters * 1.25 + letters * 0.4);
  return {
    letters,
    lines,
    w,
    h,
    x: clamp(mark.x, 0, size.width - w),
    y: clamp(mark.y - letters * 1.2, 0, size.height - h),
  };
}

function labelShape(mark: Label, size: Size, width: number): Html {
  const box = labelBox(mark, size);
  const left = box.x + box.letters * 0.4;
  return html`<rect
      x="${box.x}"
      y="${box.y}"
      width="${box.w}"
      height="${box.h}"
      rx="${Math.round(box.letters * 0.3)}"
      stroke-width="${width / 2}"
    />
    <text x="${left}" y="${box.y + box.letters * 1.1}" font-size="${box.letters}">
      ${box.lines.map(
        (line, at) =>
          html`<tspan x="${left}" dy="${at === 0 ? 0 : Math.round(box.letters * 1.25)}"
            >${line}</tspan
          >`,
      )}
    </text>`;
}

/** Where a mark's number stands: the start of an arrow, a frame's corner, a text tag's corner. */
function anchorOf(mark: Mark, size: Size): { readonly x: number; readonly y: number } {
  switch (mark.kind) {
    case "arrow":
      return { x: mark.x1, y: mark.y1 };
    case "box":
      return { x: mark.x, y: mark.y };
    default:
      return labelBox(mark, size);
  }
}

/** A mark's number on the image, shown while the page is edited, the same as its line's under the screenshot. */
function numberOf(mark: Mark, size: Size, index: number): Html {
  const letters = textSize(size);
  const at = anchorOf(mark, size);
  return html`<g class="mark-number edit-only">
    <circle cx="${at.x}" cy="${at.y}" r="${Math.round(letters * 0.75)}" />
    <text x="${at.x}" y="${Math.round(at.y + letters * 0.35)}" font-size="${letters}">
      ${index + 1}
    </text>
  </g>`;
}

/** One mark, or an area hidden, drawn on an image of `size`; `index` is a step's mark's place, which it carries. */
export function markShape(mark: Drawn, size: Size, index?: number): Html {
  if (mark.kind === "hide") {
    return html`<rect
      class="mark-area"
      x="${mark.x}"
      y="${mark.y}"
      width="${mark.w}"
      height="${mark.h}"
    />`;
  }
  const width = lineWidth(size);
  const shape =
    mark.kind === "arrow"
      ? arrowShape(mark, width)
      : mark.kind === "box"
        ? boxShape(mark, width)
        : labelShape(mark, size, width);
  return html`<g class="mark-shape mark-${mark.kind}" data-mark="${index ?? ""}">
    ${shape} ${index === undefined ? null : numberOf(mark, size, index)}
  </g>`;
}
