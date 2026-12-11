// The layer of the person's marks and of the areas hidden over a screenshot (`mark-shapes.ts` draws each), and the
// tools that draw them with the list of what is drawn, while the page is edited.
import type { Areas, ShownArea } from "./hidden.ts";
import { html } from "./html.ts";
import type { Html } from "./html.ts";
import { EDIT } from "./labels.ts";
import { markShape } from "./mark-shapes.ts";
import { LABEL_LIMIT } from "./marks.ts";
import type { Mark, Marks, Tool } from "./marks.ts";

/**
 * The layer over a screenshot: the areas hidden on its image, from any step that shows it, which the image saved holds
 * painted over, under the step's own marks. `null` when there is nothing to draw.
 */
export function marksLayer({
  marks,
  areas,
}: {
  readonly marks: Marks | undefined;
  readonly areas: Areas | undefined;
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
    ${(areas?.items ?? []).map((area) => markShape(area, areas ?? size))}
    ${(marks?.items ?? []).map((mark, index) => markShape(mark, size, index))}
  </svg>`;
}

/** Each tool, its sign and its name. */
const TOOLS: Readonly<Record<Tool, { readonly sign: string; readonly name: string }>> = {
  arrow: { sign: "↗", name: EDIT.markArrow },
  box: { sign: "▭", name: EDIT.markBox },
  label: { sign: "T", name: EDIT.markLabel },
  hide: { sign: "▮", name: EDIT.markHide },
};

/** The button that takes a mark or an area away, `index` its place among the step's marks or the story's areas. */
function removeButton(action: string, index: number, words: string): Html {
  return html`<button
    type="button"
    class="icon danger"
    data-action="${action}"
    data-index="${index}"
    title="${words}"
    aria-label="${words}"
  >
    ✕
  </button>`;
}

/** One mark in the list under the screenshot: what it is, a text's field, and the button that takes it away. */
function markLine(mark: Mark, index: number): Html {
  return html`<li data-mark="${index}">
    <span class="mark-index">${index + 1}</span>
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
    ${removeButton("unmark", index, EDIT.unmark)}
  </li>`;
}

/** An area hidden on the image, listed under every step that shows it, each with the button that shows it again. */
function areaLine(area: ShownArea, on: number): Html {
  return html`<li class="area-line" title="${EDIT.hiddenEverywhere}">
    ${TOOLS.hide.sign} ${EDIT.hiddenArea(on)} ${removeButton("unhide", area.at, EDIT.unhide)}
  </li>`;
}

/**
 * The tools that draw on a screenshot, and the list of its marks and of the areas hidden on its image, while the page
 * is edited. `canHide` is whether the image is inside the page, which can then be saved with an area painted over.
 */
export function markTools(
  { marks, areas }: { readonly marks: Marks | undefined; readonly areas: Areas | undefined },
  canHide: boolean,
): Html {
  const kinds = (Object.keys(TOOLS) as Tool[]).filter((kind) => canHide || kind !== "hide");
  const lines = [
    ...(marks?.items ?? []).map((mark, index) => markLine(mark, index)),
    ...(areas?.items ?? []).map((area) => areaLine(area, areas?.on ?? 1)),
  ];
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
      lines.length === 0
        ? null
        : html`<ol class="mark-list">
            ${lines}
          </ol>`
    }
    ${
      canHide
        ? html`<p class="hide-note">${EDIT.hideNote}</p>`
        : html`<p class="field-hint">${EDIT.noHide}</p>`
    }
  </div>`;
}
