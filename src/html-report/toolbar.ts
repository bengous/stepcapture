// The toolbar at the top of the page, which only the page's script makes work: it stays hidden until the script runs.
import { EXPORTERS } from "./exports.ts";
import { html } from "./html.ts";
import type { Html } from "./html.ts";
import { EDIT } from "./labels.ts";

/** A button of the editing: its sign, and its words, which a narrow screen shortens to `short`, or leaves out. */
function editButton(action: string, sign: string, words: string, title: string, short = ""): Html {
  return html`<button
    type="button"
    class="btn ghost edit-only"
    data-action="${action}"
    title="${title}"
    aria-label="${words}"
  >
    ${sign}<span class="label"> ${words}</span>${
      short === "" ? null : html`<span class="short"> ${short}</span>`
    }
  </button>`;
}

/** The menu of the exports, one line per exporter. */
function exportMenu(): Html {
  return html`<details class="menu">
    <summary class="btn">${EDIT.export} ▾</summary>
    <div class="menu-list">
      ${Object.entries(EXPORTERS).map(
        ([kind, { label, hint }]) =>
          html`<button type="button" data-action="export" data-export="${kind}">
            <strong>${label}</strong><small>${hint}</small>
          </button>`,
      )}
    </div>
  </details>`;
}

/**
 * The toolbar: hidden until the page's script runs, since nothing in it works without it. The script enables
 * "Annuler" and "Rétablir" when there is something to undo or redo.
 */
export function toolbar(): Html {
  return html`<div class="toolbar" role="toolbar" aria-label="${EDIT.toolbar}" hidden>
    <span class="seg" role="group" aria-label="${EDIT.mode}"
      ><button type="button" data-action="read" aria-pressed="true">${EDIT.read}</button
      ><button type="button" data-action="edit" aria-pressed="false">✎ ${EDIT.edit}</button></span
    >
    ${editButton("undo", "↶", EDIT.undo, "Ctrl+Z")}
    ${editButton("redo", "↷", EDIT.redo, "Ctrl+Maj+Z")}
    ${editButton("split", "✂", EDIT.splitByPage, EDIT.splitHint, EDIT.split)}
    <span class="grow"></span>
    <span class="status" role="status"></span>
    ${exportMenu()}
    <button type="button" class="btn primary" data-action="save" title="Ctrl+S">
      ${EDIT.save}
    </button>
    <button type="button" class="btn ghost" data-action="save-as" title="Ctrl+Maj+S">
      ${EDIT.saveAs}
    </button>
  </div>`;
}
