import { cut, quoted } from "./describe.ts";

/** A field's value as the step keeps it, masked or not; `null` for a field without one. */
export type FieldValue = (field: Element) => string | null;

export interface TableCell {
  readonly header: string;
  readonly text: string;
}

/** Where the target sits in a table. `row` is `null` for a header cell; an absent caption or header is `""`. */
export interface TableContext {
  readonly kind: "table";
  readonly caption: string;
  readonly column: { readonly index: number; readonly header: string };
  readonly row: {
    readonly index: number;
    readonly of: number;
    readonly cells: readonly TableCell[];
  } | null;
}

export const CELL_LIMIT = 200;
const TABLES =
  "table:not([role=presentation]):not([role=none]), [role=table], [role=grid], [role=treegrid]";
const ROWS = "tr, [role=row]";
const CELLS = "td, th, [role=cell], [role=gridcell], [role=columnheader], [role=rowheader]";
const HEADER_CELLS = "th:not([scope=row]):not([scope=rowgroup]), [role=columnheader]";
const DROPPED = "script, style, noscript, template";
const FIELDS = "input, select, textarea";

function isHeaderRow(row: Element): boolean {
  const cells = cellsOf(row);
  return (
    row.parentElement?.localName === "thead" ||
    (cells.length > 0 && cells.every((cell) => cell.matches(HEADER_CELLS)))
  );
}

function cellsOf(row: Element): readonly Element[] {
  return [...row.children].filter((child) => child.matches(CELLS));
}

function rowsOf(table: Element): readonly Element[] {
  return [...table.querySelectorAll(ROWS)].filter((row) => row.closest(TABLES) === table);
}

function spanOf(cell: Element): number {
  const span = Number.parseInt(
    cell.getAttribute("colspan") ?? cell.getAttribute("aria-colspan") ?? "1",
    10,
  );
  return Number.isInteger(span) && span > 1 ? span : 1;
}

/** Each cell of `row` with the 1-based column it starts at, colspans counted. */
function positioned(row: Element): readonly { cell: Element; column: number }[] {
  let column = 1;
  return cellsOf(row).map((cell) => {
    const at = { cell, column };
    column += spanOf(cell);
    return at;
  });
}

/** The text a tester sees in `node`: a field gives what `fieldValue` keeps of it, a checkbox `[x]` or `[ ]`. */
function shownText(node: Node, fieldValue: FieldValue): string {
  if (node instanceof Element) {
    if (node.matches(DROPPED)) {
      return "";
    }
    if (node.matches(FIELDS)) {
      if (node instanceof HTMLInputElement && (node.type === "checkbox" || node.type === "radio")) {
        return node.checked ? " [x] " : " [ ] ";
      }
      return ` ${fieldValue(node) ?? ""} `;
    }
    return [...node.childNodes].map((child) => shownText(child, fieldValue)).join("");
  }
  return node.nodeType === Node.TEXT_NODE ? (node.textContent ?? "") : "";
}

function captionOf(table: Element): string {
  if (table instanceof HTMLTableElement && table.caption !== null) {
    return quoted(table.caption.textContent);
  }
  const labelledBy = (table.getAttribute("aria-labelledby") ?? "")
    .split(/\s+/u)
    .flatMap((id) => {
      // oxlint-disable-next-line unicorn/prefer-query-selector -- an id is not always a CSS identifier (`1st`).
      const one = id === "" ? null : table.ownerDocument.getElementById(id);
      const text = one === null ? "" : quoted(one.textContent);
      return text === "" ? [] : [text];
    })
    .join(" ");
  return labelledBy === "" ? quoted(table.getAttribute("aria-label") ?? "") : labelledBy;
}

/** The table, row and column of the cell holding `element`; `null` outside a table cell. */
export function tableContextOf(element: Element, fieldValue: FieldValue): TableContext | null {
  const cell = element.closest(CELLS);
  const row = cell?.parentElement?.closest(ROWS) ?? null;
  const table = row?.closest(TABLES) ?? null;
  if (cell === null || row === null || table === null || !cellsOf(row).includes(cell)) {
    return null;
  }
  const rows = rowsOf(table);
  const headers = new Map<number, string>();
  for (const headerRow of rows.filter((one) => isHeaderRow(one))) {
    for (const { cell: header, column } of positioned(headerRow)) {
      const text = cut(quoted(header.textContent), CELL_LIMIT);
      if (text !== "") {
        headers.set(column, text);
      }
    }
  }
  const column = positioned(row).find((at) => at.cell === cell)?.column ?? 1;
  const body = rows.filter((one) => !isHeaderRow(one));
  const index = body.indexOf(row);
  return {
    kind: "table",
    caption: cut(captionOf(table), CELL_LIMIT),
    column: { index: column, header: headers.get(column) ?? "" },
    row:
      index === -1
        ? null
        : {
            index: index + 1,
            of: body.length,
            cells: positioned(row).map((at) => ({
              header: headers.get(at.column) ?? "",
              text: cut(quoted(shownText(at.cell, fieldValue)), CELL_LIMIT),
            })),
          },
  };
}
