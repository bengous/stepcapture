// Where a step's element sits, in words: its dialog, form, group, list or table, outermost first.
import type { Step } from "../export/session.ts";
import { html } from "./html.ts";
import type { Html } from "./html.ts";
import { CONTEXTS, WORDS } from "./labels.ts";

type Context = Extract<Step, { readonly target: object }>["target"]["context"][number];

const named = (name: string): Html | null => (name === "" ? null : html` « ${name} »`);

const position = (index: number, of: number | null): string =>
  of === null ? String(index) : `${String(index)} ${WORDS.of} ${String(of)}`;

function tableText({ caption, column, row }: Extract<Context, { kind: "table" }>): Html {
  const columnText =
    column.header === ""
      ? html`${WORDS.column} ${column.index}`
      : html`${WORDS.column} « ${column.header} »`;
  const place =
    row === null
      ? html`${WORDS.header}, ${columnText}`
      : html`${WORDS.row} ${position(row.index, row.of)}, ${columnText}`;
  return html`${CONTEXTS.table}${named(caption)}, ${place}`;
}

function listText({ name, owner, item }: Extract<Context, { kind: "list" }>): Html {
  const opener =
    owner === null
      ? null
      : html`, ${WORDS.openedFrom} ${owner.role || WORDS.item}${named(owner.name)}`;
  return html`${CONTEXTS.list}${named(name)}${opener}, ${WORDS.item}
  ${position(item.index, item.of)}`;
}

/** One context as a sentence: what it is, its name, and the element's place in it. */
export function contextText(context: Context): Html {
  switch (context.kind) {
    case "dialog":
    case "form":
      return html`${CONTEXTS[context.kind]}${named(context.name || context.heading)}`;
    case "group":
      return html`${CONTEXTS.group}${named(context.name)}`;
    case "list":
      return listText(context);
    case "table":
      return tableText(context);
    default: {
      const unknown: never = context;
      throw new Error(`Unknown context: ${JSON.stringify(unknown)}`);
    }
  }
}

/** What a context shows beyond its sentence: a table row's cells, a list item's text. */
export function contextMore(context: Context): Html | null {
  if (context.kind === "table" && context.row !== null && context.row.cells.length > 0) {
    return html`<ul class="cells">
      ${context.row.cells.map(
        ({ header, text }) =>
          html`<li>
            ${header === "" ? null : html`<span class="cell-header">${header}</span> `}${text}
          </li>`,
      )}
    </ul>`;
  }
  if (context.kind === "list" && context.item.text !== "") {
    return html`<p class="item-text">${context.item.text}</p>`;
  }
  return null;
}
