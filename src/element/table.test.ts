import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

const window = new Window();

let table: typeof import("./table.ts");

beforeAll(async () => {
  // table.ts tests instances against the page's DOM classes, which happy-dom exposes only on its window.
  Object.assign(globalThis, {
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    HTMLTableElement: window.HTMLTableElement,
  });
  table = await import("./table.ts");
});
afterAll(() => window.happyDOM.close());

const masked = (field: Element): string | null =>
  field instanceof HTMLInputElement ? "••••" : null;

function contextAt(html: string, selector = "#t") {
  document.body.innerHTML = html;
  const found = document.querySelector(selector);
  if (found === null) {
    throw new Error(`No ${selector}`);
  }
  return table.tableContextOf(found, masked);
}

const headersOf = (html: string): readonly string[] | undefined =>
  contextAt(html)?.row?.cells.map(({ header }) => header);
const textsOf = (html: string): readonly string[] | undefined =>
  contextAt(html)?.row?.cells.map(({ text }) => text);

describe("header rows", () => {
  test("a th row inside the body or the footer never replaces a column header", () => {
    const html = `<table><thead><tr><th>N°</th><th>Nom</th></tr></thead><tbody>
      <tr><th colspan="2">Clos</th></tr><tr><td>1</td><td id="t">A</td></tr>
      <tr><th colspan="2">Ouvert</th></tr><tr><td>2</td><td>B</td></tr></tbody>
      <tfoot><tr><th>Total</th><th>30</th></tr></tfoot></table>`;
    expect(headersOf(html)).toEqual(["N°", "Nom"]);
    expect(contextAt(html)?.column).toEqual({ index: 2, header: "Nom" });
  });

  test("a first row of inputs is a body row, in an ARIA grid and in a table without thead", () => {
    const grid = `<div role="grid"><div role="row"><div role="columnheader">Article</div><div role="columnheader">Qté</div></div>
      <div role="row"><div role="gridcell"><input id="t" value="Vis"></div><div role="gridcell"><input value="3"></div></div>
      <div role="row"><div role="gridcell"><input value="Clou"></div><div role="gridcell"><input value="5"></div></div></div>`;
    expect(contextAt(grid)?.row).toMatchObject({ index: 1, of: 2 });
    const native = `<table><tr><th>Article</th></tr><tr><td><input id="t"></td></tr><tr><td><input></td></tr></table>`;
    expect(contextAt(native)?.row).toMatchObject({ index: 1, of: 2 });
    const grouped = `<div role="grid"><div role="rowgroup">
      <div role="row"><div role="columnheader">Article</div></div>
      <div role="row"><div role="gridcell"><input id="t"></div></div>
      <div role="row"><div role="gridcell"><input></div></div></div>
      <div role="rowgroup"><div role="row"><div role="gridcell"><input></div></div></div></div>`;
    expect(contextAt(grouped)?.row).toMatchObject({ index: 1, of: 3 });
  });

  test("a layout table in a data cell leaves the target in the outer cell", () => {
    const context =
      contextAt(`<table><thead><tr><th>N°</th><th>Nom</th><th>Action</th></tr></thead><tbody>
      <tr><td>1</td><td>A</td><td><table role="presentation"><tr><td>x</td><td><button id="t">Ouvrir</button></td></tr></table></td></tr>
      <tr><td>2</td><td>B</td><td>y</td></tr></tbody></table>`);
    expect(context?.column).toEqual({ index: 3, header: "Action" });
    expect(context?.row).toEqual({
      index: 1,
      of: 2,
      cells: [
        { header: "N°", text: "1" },
        { header: "Nom", text: "A" },
        { header: "Action", text: "x Ouvrir" },
      ],
    });
  });

  test("a header spanning several columns labels each, the innermost header row winning", () => {
    const html = `<table><thead><tr><th rowspan="2">N°</th><th colspan="2">Actions</th></tr>
      <tr><th>Modifier</th></tr></thead><tbody>
      <tr><td>1</td><td><button>M</button></td><td><button id="t">S</button></td></tr></tbody></table>`;
    expect(headersOf(html)).toEqual(["N°", "Modifier", "Actions"]);
    expect(contextAt(html)?.column).toEqual({ index: 3, header: "Actions" });
  });
});

describe("rows", () => {
  const footed = `<table><thead><tr><th>N°</th><th>Montant</th></tr></thead><tbody>
    <tr><td>1</td><td>10</td></tr><tr><td>2</td><td id="t">20</td></tr></tbody>
    <tfoot><tr><td>Total</td><td id="f">30</td></tr></tfoot></table>`;

  test("footer rows are not body rows, and a footer target has no context", () => {
    expect(contextAt(footed)?.row).toMatchObject({ index: 2, of: 2 });
    expect(contextAt(footed, "#f")).toBeNull();
  });

  test("rows that share an aria-rowindex are one row, their cells in column order", () => {
    const context = contextAt(`<div role="treegrid" aria-rowcount="101">
      <div role="rowgroup"><div role="row" aria-rowindex="1"><div role="columnheader" aria-colindex="1">Sel</div></div></div>
      <div role="rowgroup"><div role="row" aria-rowindex="1"><div role="columnheader" aria-colindex="2">Nom</div></div></div>
      <div role="rowgroup"><div role="row" aria-rowindex="2"><div role="gridcell" aria-colindex="1">x</div></div>
        <div role="row" aria-rowindex="3"><div role="gridcell" aria-colindex="1">y</div></div></div>
      <div role="rowgroup"><div role="row" aria-rowindex="2"><div role="gridcell" aria-colindex="2" id="t">Dupont</div></div>
        <div role="row" aria-rowindex="3"><div role="gridcell" aria-colindex="2">Martin</div></div></div></div>`);
    expect(context?.row).toEqual({
      index: 1,
      of: 100,
      cells: [
        { header: "Sel", text: "x" },
        { header: "Nom", text: "Dupont" },
      ],
    });
  });

  test("a grid without header rows counts its rows from the first, the last one of a count it gives", () => {
    const context = contextAt(`<div role="grid" aria-rowcount="3">
      <div role="row" aria-rowindex="2"><div role="gridcell">b</div></div>
      <div role="row" aria-rowindex="3"><div role="gridcell" id="t">c</div></div></div>`);
    expect(context?.row).toMatchObject({ index: 3, of: 3 });
    const fewer = contextAt(`<div role="grid" aria-rowcount="2">
      <div role="row" aria-rowindex="3"><div role="gridcell" id="t">c</div></div></div>`);
    expect(fewer?.row).toMatchObject({ index: 3, of: null });
  });

  test("a row index the header rows contradict gives no context", () => {
    expect(
      contextAt(`<div role="grid"><div role="row" aria-rowindex="3"><div role="columnheader">N°</div></div>
        <div role="row" aria-rowindex="2"><div role="gridcell" id="t">1</div></div></div>`),
    ).toBeNull();
  });
});

describe("spans", () => {
  test("rowspan 0 holds its column to the end of its body, and no rowspan leaves thead", () => {
    const html = `<table><thead><tr><th rowspan="5">Service</th><th>Nom</th><th>Statut</th></tr></thead><tbody>
      <tr><td rowspan="0">RH</td><td>Anne</td><td>Clos</td></tr>
      <tr><td>Marc</td><td>Ouvert</td></tr><tr><td>Luc</td><td id="t">Clos</td></tr></tbody></table>`;
    expect(headersOf(html)).toEqual(["Nom", "Statut"]);
    expect(contextAt(html)?.column).toEqual({ index: 3, header: "Statut" });
    expect(
      contextAt(`<table><thead><tr><th rowspan="9">A</th><th>B</th></tr></thead><tbody>
        <tr><td>1</td><td id="t">2</td></tr></tbody></table>`)?.column,
    ).toEqual({ index: 2, header: "B" });
  });

  test("a cell spanning rows holds its column in those rows only", () => {
    for (const span of [2, 3]) {
      const rows = Array.from(
        { length: 4 },
        (_, index) =>
          `<tr>${index === 0 ? `<td rowspan="${String(span)}">RH</td>` : ""}<td>Anne</td><td>Clos</td></tr>`,
      );
      // The row just past the span starts at the first column again.
      rows[span] = `<tr><td>Luc</td><td id="t">Clos</td></tr>`;
      const html = `<table><thead><tr><th>Service</th><th>Nom</th><th>Statut</th></tr></thead><tbody>${rows.slice(0, span + 1).join("")}</tbody></table>`;
      expect(contextAt(html)?.column).toEqual({ index: 2, header: "Nom" });
    }
  });

  test("an outsize span is clamped", () => {
    const started = performance.now();
    const context = contextAt(`<table><tr><th colspan="999999999">A</th><th>B</th></tr>
      <tr><td rowspan="999999999" colspan="999999999">1</td><td id="t">2</td></tr></table>`);
    expect(context?.column).toEqual({ index: 1001, header: "B" });
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("cell text", () => {
  test("an inline element inside a word keeps the word whole", () => {
    // happy-dom computes no display from the default stylesheet: the one Chromium computes is given.
    const html = `<table><tr><th>Titre</th><th>Action</th></tr><tr>
      <td>Ré<b style="display: inline">sumé</b> <span style="display: contents">an<i style="display: inline">nuel</i></span></td><td id="t">x</td></tr></table>`;
    expect(textsOf(html)).toEqual(["Résumé annuel", "x"]);
  });

  test("a hidden input gives nothing and a button input its label, never masked", () => {
    const html = `<table><tr><th>N°</th><th>Action</th></tr><tr>
      <td>1<input type="hidden" value="s3cr3t"></td>
      <td><input type="submit" value="Envoyer"><input type="image" alt="Imprimer"><input id="t" value="x"></td></tr></table>`;
    expect(textsOf(html)).toEqual(["1", "Envoyer Imprimer ••••"]);
  });

  test("hidden content is no text", () => {
    expect(
      textsOf(`<table><tr><th>Nom</th></tr><tr><td id="t">A<span hidden>interne</span><span aria-hidden="true">i</span>
        <span style="display:none">caché</span><span style="visibility:hidden">invisible</span></td></tr></table>`),
    ).toEqual(["A"]);
  });

  test("a line break or a block child separates words", () => {
    expect(
      textsOf(`<table><tr><th>Adresse</th><th>Prix</th></tr><tr><td id="t">Rue du Lac 1<br>1000 Lausanne</td>
        <td><div>£28</div><div>5% increase</div></td></tr></table>`),
    ).toEqual(["Rue du Lac 1 1000 Lausanne", "£28 5% increase"]);
  });
});
