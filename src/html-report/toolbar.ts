// The toolbar at the top of the page, which only the page's script makes work: it stays hidden until the script runs.
import { EXPORTERS } from "./exports.ts";
import { html } from "./html.ts";
import type { Html } from "./html.ts";
import { EDIT } from "./labels.ts";

/** The toolbar: hidden until the page's script runs, since nothing in it works without it. */
export function toolbar(): Html {
  return html`<div class="toolbar" role="toolbar" aria-label="${EDIT.toolbar}" hidden>
    <span class="seg" role="group" aria-label="${EDIT.mode}"
      ><button type="button" data-action="read" aria-pressed="true">${EDIT.read}</button
      ><button type="button" data-action="edit" aria-pressed="false">✎ ${EDIT.edit}</button></span
    >
    <button type="button" class="btn ghost edit-only" data-action="undo" title="Ctrl+Z" disabled>
      ↶ ${EDIT.undo}
    </button>
    <button
      type="button"
      class="btn ghost edit-only"
      data-action="redo"
      title="Ctrl+Maj+Z"
      disabled
    >
      ↷ ${EDIT.redo}
    </button>
    <button type="button" class="btn ghost edit-only" data-action="split">
      ${EDIT.splitByPage}
    </button>
    <span class="grow"></span>
    <span class="status" role="status"></span>
    <details class="menu">
      <summary class="btn">${EDIT.export} ▾</summary>
      <div class="menu-list">
        ${Object.entries(EXPORTERS).map(
          ([kind, { label, hint }]) =>
            html`<button type="button" data-action="export" data-export="${kind}">
              <strong>${label}</strong><small>${hint}</small>
            </button>`,
        )}
      </div>
    </details>
    <button type="button" class="btn primary" data-action="save" title="Ctrl+S">
      ${EDIT.save}
    </button>
    <button type="button" class="btn ghost" data-action="save-as" title="Ctrl+Maj+S">
      ${EDIT.saveAs}
    </button>
  </div>`;
}
