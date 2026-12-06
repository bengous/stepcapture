import { positiveInteger } from "./attribute.ts";
import { cut } from "./describe.ts";
import { SHOWN_TEXT_LIMIT, captionOf, shownTextOf } from "./shown-text.ts";
import type { FieldValue } from "./shown-text.ts";

export type { FieldValue } from "./shown-text.ts";

export interface TableCell {
  readonly header: string;
  readonly text: string;
}

/**
 * Where the target sits in a table. `row` is `null` for a header cell, `row.of` when the true row count is unknown;
 * an absent caption or header is `""`.
 */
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

// The HTML limits: past them a browser clamps the span too.
const MAX_COLSPAN = 1000;
const MAX_ROWSPAN = 65_534;
const TABLES =
  "table:not([role=presentation]):not([role=none]), [role=table], [role=grid], [role=treegrid]";
const LAYOUT_TABLES = "table[role=presentation], table[role=none]";
const ROWS = "tr, [role=row]";
const CELLS = "td, th, [role=cell], [role=gridcell], [role=columnheader], [role=rowheader]";
const HEADER_CELLS = "th:not([scope=row]):not([scope=rowgroup]), [role=columnheader]";

type RowKind = "header" | "body" | "footer";

interface Placed {
  readonly cell: Element;
  readonly column: number;
  readonly span: number;
}

interface VisualRow {
  readonly parts: readonly Element[];
  readonly kind: RowKind;
  readonly declared: number | null;
}

// The td, th and tr of a layout table only lay out: they are neither cells nor rows of the table around it.
function isStructural(element: Element): boolean {
  return (
    !["td", "th", "tr"].includes(element.localName) ||
    !(element.closest("table")?.matches(LAYOUT_TABLES) ?? false)
  );
}

function nearest(start: Element | null, selector: string, stop: Element | null): Element | null {
  for (let current = start; current !== null && current !== stop; current = current.parentElement) {
    if (current.matches(selector) && isStructural(current)) {
      return current;
    }
  }
  return null;
}

/**
 * The cell-role elements whose nearest row is `row` and that sit in no other cell of it. A data grid wraps them in
 * `role="presentation"` elements; a nested table's cells belong to its own rows.
 */
function cellsOf(row: Element): readonly Element[] {
  return [...row.querySelectorAll(CELLS)].filter(
    (cell) => isStructural(cell) && nearest(cell.parentElement, `${CELLS}, ${ROWS}`, row) === null,
  );
}

function rowsOf(table: Element): readonly Element[] {
  return [...table.querySelectorAll(ROWS)].filter(
    (row) => isStructural(row) && nearest(row.parentElement, TABLES, table) === null,
  );
}

function columnSpan(cell: Element): number {
  const span = positiveInteger(cell, "colspan") ?? positiveInteger(cell, "aria-colspan") ?? 1;
  return Math.min(span, MAX_COLSPAN);
}

/** `rowspan="0"` spans to the end of its row group, which `Infinity` stands for. */
function rowSpan(cell: Element): number {
  if (cell.localName !== "td" && cell.localName !== "th") {
    return Math.min(positiveInteger(cell, "aria-rowspan") ?? 1, MAX_ROWSPAN);
  }
  if (cell.getAttribute("rowspan")?.trim() === "0") {
    return Number.POSITIVE_INFINITY;
  }
  return Math.min(positiveInteger(cell, "rowspan") ?? 1, MAX_ROWSPAN);
}

/**
 * Each cell with the 1-based column it starts at: its `aria-colindex` when valid, else the next column that neither a
 * colspan to its left nor a rowspan from a row above holds. A rowspan stops at the end of its row group.
 */
function placeAll(
  rows: readonly Element[],
  cells: ReadonlyMap<Element, readonly Element[]>,
): ReadonlyMap<Element, readonly Placed[]> {
  const placed = new Map<Element, readonly Placed[]>();
  let held = new Map<number, number>();
  let group: Element | null = null;
  for (const row of rows) {
    if (row.parentElement !== group) {
      group = row.parentElement;
      held = new Map();
    }
    const next = new Map<number, number>();
    let column = 1;
    const own: Placed[] = [];
    for (const cell of cells.get(row) ?? []) {
      const declared = positiveInteger(cell, "aria-colindex");
      if (declared === null) {
        while (held.has(column)) {
          column += 1;
        }
      } else {
        column = declared;
      }
      const span = columnSpan(cell);
      own.push({ cell, column, span });
      const down = rowSpan(cell);
      if (down > 1) {
        for (let covered = column; covered < column + span; covered += 1) {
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
    placed.set(row, own);
  }
  return placed;
}

function isColumnHeaderRow(cells: readonly Element[]): boolean {
  return cells.length > 0 && cells.every((cell) => cell.matches(HEADER_CELLS));
}

/**
 * A data grid's filter row: an ARIA row without text in a container that holds header rows and nothing else (AG
 * Grid's `.ag-header` holds its column group, column and floating filter rows, the filters being `gridcell`s with
 * inputs). Never a native `tr`, and never in the table itself or a `tbody`/`tfoot`, where header and body rows meet.
 */
function isFilterRow(
  row: Element,
  table: Element,
  siblings: readonly Element[],
  headers: ReadonlySet<Element>,
  cells: readonly Element[],
): boolean {
  const parent = row.parentElement;
  return (
    row.localName !== "tr" &&
    parent !== null &&
    parent !== table &&
    !parent.matches("thead, tbody, tfoot") &&
    siblings.some((sibling) => headers.has(sibling)) &&
    siblings.every((sibling) => sibling === row || headers.has(sibling)) &&
    cells.every((cell) => shownTextOf(cell, null) === "")
  );
}

function sectionOf(row: Element): string {
  return row.localName === "tr" ? (row.parentElement?.localName ?? "") : "";
}

/**
 * Header rows are those of `<thead>`, else the leading rows of column headers: a `th` row further down, or in the
 * body of a table that has a `<thead>`, is a group or a total.
 */
function classify(
  table: Element,
  rows: readonly Element[],
  cells: ReadonlyMap<Element, readonly Element[]>,
): ReadonlyMap<Element, RowKind> {
  const headers = new Set(rows.filter((row) => isColumnHeaderRow(cells.get(row) ?? [])));
  const byParent = Map.groupBy(rows, (row) => row.parentElement);
  const hasHead = rows.some((row) => sectionOf(row) === "thead");
  const kinds = new Map<Element, RowKind>();
  let seenBody = hasHead;
  for (const row of rows) {
    const section = sectionOf(row);
    const siblings = byParent.get(row.parentElement) ?? [];
    let kind: RowKind = "body";
    if (section === "thead") {
      kind = "header";
    } else if (section === "tfoot") {
      kind = "footer";
    } else if (
      !seenBody &&
      (headers.has(row) ||
        (siblings.length < rows.length &&
          isFilterRow(row, table, siblings, headers, cells.get(row) ?? [])))
    ) {
      kind = "header";
    }
    seenBody ||= kind === "body";
    kinds.set(row, kind);
  }
  return kinds;
}

/** Rows that share an `aria-rowindex` are one row a grid split in parts (pinned columns). */
function visualRows(
  rows: readonly Element[],
  kinds: ReadonlyMap<Element, RowKind>,
): readonly VisualRow[] {
  const byIndex = new Map<number, Element[]>();
  const order: (Element | number)[] = [];
  for (const row of rows) {
    const declared = positiveInteger(row, "aria-rowindex");
    if (declared === null) {
      order.push(row);
    } else {
      const parts = byIndex.get(declared);
      if (parts === undefined) {
        byIndex.set(declared, [row]);
        order.push(declared);
      } else {
        parts.push(row);
      }
    }
  }
  return order.map((key) => {
    const parts = typeof key === "number" ? (byIndex.get(key) ?? []) : [key];
    const [first] = parts;
    return {
      parts,
      kind: first === undefined ? "body" : (kinds.get(first) ?? "body"),
      declared: typeof key === "number" ? key : null,
    };
  });
}

/**
 * The body row's 1-based index and the body row count. A virtualised grid renders a few rows only: its
 * `aria-rowindex` and `aria-rowcount`, which count header rows too, give the true ones; an unknown count is `null`.
 * `null` when the indexes contradict each other.
 */
function rowPosition(
  row: VisualRow,
  table: Element,
  visual: readonly VisualRow[],
): { index: number; of: number | null } | null {
  const body = visual.filter(({ kind }) => kind === "body");
  if (row.declared === null) {
    return { index: body.indexOf(row) + 1, of: body.length };
  }
  const headers = visual.filter(({ kind }) => kind === "header");
  const declaredHeaders = headers.flatMap(({ declared }) => (declared === null ? [] : [declared]));
  const offset =
    declaredHeaders.length > 0 && declaredHeaders.length === headers.length
      ? Math.max(...declaredHeaders)
      : headers.length;
  const index = row.declared - offset;
  if (index < 1) {
    return null;
  }
  const total = positiveInteger(table, "aria-rowcount");
  const of = total === null ? null : total - offset;
  return { index, of: of !== null && of >= index ? of : null };
}

/** Each column's header: a spanning header labels every column it spans, and the innermost header row wins. */
function headersOf(
  visual: readonly VisualRow[],
  placedIn: (row: VisualRow) => readonly Placed[],
): ReadonlyMap<number, string> {
  const headers = new Map<number, string>();
  for (const header of visual.filter(({ kind }) => kind === "header")) {
    for (const { cell, column, span } of placedIn(header)) {
      const text = shownTextOf(cell, null);
      if (text !== "") {
        for (let covered = column; covered < column + span; covered += 1) {
          headers.set(covered, text);
        }
      }
    }
  }
  return headers;
}

/** The table whose cell holds `element`, the one `tableContextOf` describes; `null` outside a table cell. */
export function tableAround(element: Element): Element | null {
  const row = nearest(nearest(element, CELLS, null)?.parentElement ?? null, ROWS, null);
  return nearest(row?.parentElement ?? null, TABLES, null);
}

/**
 * The table, row and column of the cell holding `element`; `null` outside a table cell, in a footer row, or where the
 * table's structure contradicts itself.
 */
export function tableContextOf(element: Element, fieldValue: FieldValue): TableContext | null {
  const cell = nearest(element, CELLS, null);
  const row = nearest(cell?.parentElement ?? null, ROWS, null);
  const table = nearest(row?.parentElement ?? null, TABLES, null);
  if (cell === null || row === null || table === null) {
    return null;
  }
  const rows = rowsOf(table);
  const cells = new Map(rows.map((one) => [one, cellsOf(one)]));
  if (!(cells.get(row)?.includes(cell) ?? false)) {
    return null;
  }
  const placed = placeAll(rows, cells);
  const visual = visualRows(rows, classify(table, rows, cells));
  const placedIn = (one: VisualRow): readonly Placed[] =>
    one.parts.flatMap((part) => placed.get(part) ?? []).toSorted((a, b) => a.column - b.column);
  const headers = headersOf(visual, placedIn);
  const target = visual.find(({ parts }) => parts.includes(row));
  if (target === undefined || target.kind === "footer") {
    return null;
  }
  const targetCells = placedIn(target);
  const columns = targetCells.map(({ column }) => column);
  if (new Set(columns).size !== columns.length) {
    return null;
  }
  const column = targetCells.find((at) => at.cell === cell)?.column ?? 1;
  const position = target.kind === "body" ? rowPosition(target, table, visual) : null;
  if (target.kind === "body" && position === null) {
    return null;
  }
  return {
    kind: "table",
    caption: cut(captionOf(table), SHOWN_TEXT_LIMIT),
    column: { index: column, header: headers.get(column) ?? "" },
    row:
      position === null
        ? null
        : {
            ...position,
            cells: targetCells.map((at) => ({
              header: headers.get(at.column) ?? "",
              text: shownTextOf(at.cell, fieldValue),
            })),
          },
  };
}
