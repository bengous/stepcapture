import { cut, quoted } from "./describe.ts";

/** A field's value as the step keeps it, masked or not; `null` for a field without one. */
export type FieldValue = (field: Element) => string | null;

export interface TableCell {
  readonly header: string;
  readonly text: string;
}

/** Where the target sits in a table. `row` is `null` for a header cell, `row.of` when the true row count is unknown; an absent caption or header is `""`. */
export interface TableContext {
  readonly kind: "table";
  readonly caption: string;
  readonly column: { readonly index: number; readonly header: string };
  readonly row: {
    readonly index: number;
    readonly of: number | null;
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

/**
 * A row in `<thead>`, a row of column headers, or a row of cells without text right after a header row: the filter
 * row a data grid puts under its headers (AG Grid's floating filters are `gridcell`s holding inputs).
 */
function isHeaderRow(row: Element): boolean {
  const cells = cellsOf(row);
  if (row.parentElement?.localName === "thead") {
    return true;
  }
  if (cells.length > 0 && cells.every((cell) => cell.matches(HEADER_CELLS))) {
    return true;
  }
  const previous = row.previousElementSibling;
  return (
    previous !== null &&
    previous.matches(ROWS) &&
    cells.every((cell) => quoted(shownText(cell, null)) === "") &&
    isHeaderRow(previous)
  );
}

/**
 * The cells of `row`: the cell-role elements whose nearest row is `row` and that sit in no other cell of it. A data
 * grid wraps them in `role="presentation"` elements; a nested table's cells belong to its own rows.
 */
function cellsOf(row: Element): readonly Element[] {
  return [...row.querySelectorAll(CELLS)].filter((cell) => {
    const outer = cell.parentElement?.closest(`${CELLS}, ${ROWS}`) ?? null;
    return outer === row;
  });
}

function rowsOf(table: Element): readonly Element[] {
  return [...table.querySelectorAll(ROWS)].filter((row) => row.closest(TABLES) === table);
}

/** A positive integer attribute of `element`; `null` when absent or invalid. */
function countAt(element: Element, ...names: readonly string[]): number | null {
  for (const name of names) {
    const value = element.getAttribute(name);
    if (value !== null && /^\d+$/u.test(value.trim())) {
      const count = Number.parseInt(value, 10);
      return count >= 1 ? count : null;
    }
  }
  return null;
}

interface Placed {
  readonly cell: Element;
  readonly column: number;
}

/**
 * Each cell of each row with the 1-based column it starts at: its `aria-colindex` when valid, else the next column
 * that neither a colspan to its left nor a rowspan from a row above holds.
 */
function placeAll(rows: readonly Element[]): ReadonlyMap<Element, readonly Placed[]> {
  const placed = new Map<Element, readonly Placed[]>();
  let held = new Map<number, number>();
  for (const row of rows) {
    const next = new Map<number, number>();
    let column = 1;
    const cells: Placed[] = [];
    for (const cell of cellsOf(row)) {
      const declared = countAt(cell, "aria-colindex");
      if (declared === null) {
        while (held.has(column)) {
          column += 1;
        }
      } else {
        column = declared;
      }
      cells.push({ cell, column });
      const span = countAt(cell, "colspan", "aria-colspan") ?? 1;
      const down = countAt(cell, "rowspan", "aria-rowspan") ?? 1;
      for (let covered = column; covered < column + span; covered += 1) {
        if (down > 1) {
          next.set(covered, down - 1);
        }
      }
      column += span;
    }
    for (const [covered, left] of held) {
      if (left > 1) {
        next.set(covered, left - 1);
      }
    }
    held = next;
    placed.set(row, cells);
  }
  return placed;
}

/**
 * The body row's 1-based index and the body row count. A virtualised grid renders a few rows only: its
 * `aria-rowindex` and `aria-rowcount`, which count header rows too, give the true ones; an unknown count is `null`.
 */
function rowPosition(
  row: Element,
  table: Element,
  headerRows: readonly Element[],
  body: readonly Element[],
): { index: number; of: number | null } {
  const declared = countAt(row, "aria-rowindex");
  if (declared === null) {
    return { index: body.indexOf(row) + 1, of: body.length };
  }
  const headerOffset = Math.max(
    headerRows.length,
    ...headerRows.map((header) => countAt(header, "aria-rowindex") ?? 0),
  );
  const total = countAt(table, "aria-rowcount");
  return {
    index: declared - headerOffset,
    of: total === null ? null : total - headerOffset,
  };
}

/**
 * The text a tester sees in `node`, hidden subtrees (icons) left out. A field gives what `fieldValue` keeps of it, a
 * checkbox `[x]` or `[ ]`; with no `fieldValue`, as for a header, a field gives nothing.
 */
function shownText(node: Node, fieldValue: FieldValue | null): string {
  if (node instanceof Element) {
    if (node.matches(DROPPED) || node.getAttribute("aria-hidden") === "true") {
      return "";
    }
    if (node.matches(FIELDS)) {
      if (fieldValue === null) {
        return " ";
      }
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
  const placed = placeAll(rows);
  const headerRows = rows.filter((one) => isHeaderRow(one));
  const headers = new Map<number, string>();
  for (const headerRow of headerRows) {
    for (const { cell: header, column } of placed.get(headerRow) ?? []) {
      const text = cut(quoted(shownText(header, null)), CELL_LIMIT);
      if (text !== "") {
        headers.set(column, text);
      }
    }
  }
  const cells = placed.get(row) ?? [];
  const column = cells.find((at) => at.cell === cell)?.column ?? 1;
  const body = rows.filter((one) => !isHeaderRow(one));
  return {
    kind: "table",
    caption: cut(captionOf(table), CELL_LIMIT),
    column: { index: column, header: headers.get(column) ?? "" },
    row: body.includes(row)
      ? {
          ...rowPosition(row, table, headerRows, body),
          cells: cells.map((at) => ({
            header: headers.get(at.column) ?? "",
            text: cut(quoted(shownText(at.cell, fieldValue)), CELL_LIMIT),
          })),
        }
      : null,
  };
}
