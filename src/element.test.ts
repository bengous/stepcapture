import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

import { descriptionOf } from "./describe.ts";

const window = new Window();

let element: typeof import("./element.ts");
let table: typeof import("./table.ts");
let dom: typeof import("./dom-copy.ts");

beforeAll(async () => {
  // element.ts tests instances against the page's DOM classes, which happy-dom exposes only on its window.
  Object.assign(globalThis, {
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    HTMLSelectElement: window.HTMLSelectElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
    HTMLButtonElement: window.HTMLButtonElement,
    HTMLImageElement: window.HTMLImageElement,
    HTMLAreaElement: window.HTMLAreaElement,
    HTMLTableElement: window.HTMLTableElement,
    ShadowRoot: window.ShadowRoot,
    NodeFilter: window.NodeFilter,
  });
  element = await import("./element.ts");
  table = await import("./table.ts");
  dom = await import("./dom-copy.ts");
});
afterAll(() => window.happyDOM.close());

function renderAs<T extends Element>(
  html: string,
  selector: string,
  type: abstract new () => T,
): T {
  const found = render(html, selector);
  if (!(found instanceof type)) {
    throw new TypeError(`${selector} is not a ${type.name}`);
  }
  return found;
}

function render(html: string, selector: string): Element {
  document.body.innerHTML = html;
  const found = document.querySelector(selector);
  if (found === null) {
    throw new Error(`No ${selector}`);
  }
  return found;
}

describe("descriptionOf", () => {
  test("names a field by its label and finds the heading above it", () => {
    const input = render(
      '<h2>Adresse</h2><p><label for="rue">Rue</label><input id="rue" placeholder="ex. Rue du Lac"></p>',
      "input",
    );
    expect(descriptionOf(input)).toEqual({
      tag: "input",
      role: "textbox",
      name: "Rue",
      label: "Rue",
      text: "",
      heading: "Adresse",
      openingTag: '<input id="rue" placeholder="ex. Rue du Lac">',
    });
  });

  test("names a button by its text and a field without label by its placeholder", () => {
    expect(descriptionOf(render("<button> Valider  la demande </button>", "button")).name).toBe(
      "Valider la demande",
    );
    expect(descriptionOf(render('<input placeholder="Rechercher">', "input")).name).toBe(
      "Rechercher",
    );
  });

  test("takes an aria-labelledby before anything else", () => {
    const button = render(
      '<span id="t">Fermer la fenêtre</span><button aria-labelledby="t">×</button>',
      "button",
    );
    expect(descriptionOf(button).name).toBe("Fermer la fenêtre");
  });

  test("keeps a heading under a heading of higher rank only", () => {
    const title = render(
      '<h2>Carte A</h2><h2>Carte B</h2><h1>Page</h1><h2 id="c">Carte C</h2>',
      "#c",
    );
    expect(descriptionOf(title).heading).toBe("Page");
  });
});

describe("targetOf", () => {
  test("joins the description, ranked XPaths, the block and the state", () => {
    const input = render(
      '<form><label for="n">Nom</label><input id="n" name="nom"></form>',
      "input",
    );
    const target = element.targetOf(input, (xpath) => (xpath.includes("@name") ? 1 : 2), false);
    expect(target.description.name).toBe("Nom");
    expect(target.xpaths).toEqual([{ xpath: "//input[@name='nom']", basis: "name", matches: 1 }]);
    expect(target.block.container).toBe("<form>");
    expect(target.state).toEqual({
      text: "",
      value: "",
      checked: null,
      disabled: false,
      visible: true,
    });
  });
});

describe("locatorFacts", () => {
  test("reads the label tie and the heading scope", () => {
    const input = render(
      `<div class="card"><h6>Personal Details</h6><div><label for="ln">Last name</label><input id="ln" name="lastName"></div></div>`,
      "input",
    );
    const facts = element.locatorFacts(input, {
      tag: "input",
      role: "textbox",
      name: "Last name",
      label: "Last name",
      text: "",
      heading: "Personal Details",
      openingTag: "",
    });
    expect(facts.labelMode).toBe("for");
    expect(facts.label).toBe("Last name");
    expect(facts.scope).toEqual({ tag: "div", headingTag: "h6", headingText: "Personal Details" });
    expect(facts.path).toBe("/html/body/div/div/input");
  });

  test("tells a wrapping label from one that sits before the field", () => {
    const wrapped = render('<label>Actif <input type="checkbox"></label>', "input");
    expect(element.locatorFacts(wrapped, descriptionOf(wrapped)).labelMode).toBe("wrapped");
    const before = render('<label for="x">Nom</label><input name="nom">', "input");
    expect(element.locatorFacts(before, descriptionOf(before)).labelMode).toBeNull();
    const tied = render('<label for="x">Nom</label><input id="x">', "input");
    expect(element.locatorFacts(tied, descriptionOf(tied)).labelMode).toBe("for");
  });

  test("reads the item's own text and the dialog's title around a button", () => {
    const button = render(
      `<div role="dialog" aria-labelledby="t"><h2 id="t">Pièces jointes</h2><ul>
        <li><span>contrat.pdf</span> <input value="note"><ul><li>Version 2</li></ul><button>Supprimer</button></li>
        <li><span>annexe.pdf</span> <button>Supprimer</button></li></ul></div>`,
      "li button",
    );
    expect(element.locatorFacts(button, descriptionOf(button)).around).toEqual([
      { tag: "li", role: null, by: "contains", text: "contrat.pdf" },
      { tag: "div", role: "dialog", by: "holds", text: "Pièces jointes" },
    ]);
    const lone = render("<ul><li><button>Supprimer</button></li></ul>", "button");
    expect(element.locatorFacts(lone, descriptionOf(lone)).around).toEqual([]);
    const select = render(
      `<table><tr><td>Marc Rochat</td><td><div role="combobox" aria-label="Rôle">Choisir</div></td><td><div role="combobox" aria-label="Lieu">Lausanne et environs</div></td></tr></table>`,
      "[aria-label=Rôle]",
    );
    expect(element.locatorFacts(select, descriptionOf(select)).around).toEqual([
      { tag: "tr", role: null, by: "contains", text: "Marc Rochat" },
    ]);
  });

  test("reads the label an aria-labelledby names outside the element, never its own value", () => {
    const select = render(
      `<label id="l">Canton</label><div role="combobox" aria-labelledby="l v"><span id="v">Vaud</span></div>`,
      "[role=combobox]",
    );
    expect(element.locatorFacts(select, descriptionOf(select)).labelledBy).toEqual({
      tag: "label",
      text: "Canton",
    });
    const unnamed = render(
      `<div role="combobox" aria-labelledby="v"><span id="v">Vaud</span></div>`,
      "[role=combobox]",
    );
    expect(element.locatorFacts(unnamed, descriptionOf(unnamed)).labelledBy).toBeNull();
  });

  test("finds no scope without a heading among the near ancestors", () => {
    const button = render("<div><div><button>Ok</button></div></div>", "button");
    expect(element.scopeOf(button)).toBeNull();
  });

  test("indexes siblings of the same tag in the absolute path", () => {
    const second = render("<ul><li>a</li><li>b</li></ul>", "li:nth-child(2)");
    expect(element.absolutePath(second)).toBe("/html/body/ul/li[2]");
  });
});

describe("valueOf", () => {
  test("masks a password always and other fields on request", () => {
    const password = renderAs('<input type="password">', "input", HTMLInputElement);
    password.value = "secret";
    expect(element.valueOf(password, false)).toBe(element.MASK);
    const text = renderAs("<input>", "input", HTMLInputElement);
    text.value = "Dupont";
    expect(element.valueOf(text, false)).toBe("Dupont");
    expect(element.valueOf(text, true)).toBe(element.MASK);
  });

  test("a password the page wrote in the value attribute stays out of the target", () => {
    const password = render('<input type="password" value="secret">', "input");
    const target = element.targetOf(password, () => 1, false);
    expect(JSON.stringify(target)).not.toContain("secret");
    expect(target.description.openingTag).toBe(`<input type="password" value="${element.MASK}">`);
  });

  test("gives a select its chosen text and a checkbox no value", () => {
    const select = renderAs(
      '<select><option value="1">Vaud</option><option value="2">Genève</option></select>',
      "select",
      HTMLSelectElement,
    );
    select.value = "2";
    expect(element.valueOf(select, false)).toBe("Genève");
    expect(element.valueOf(render('<input type="checkbox">', "input"), false)).toBeNull();
  });
});

describe("cleanedHtml and contextBlock", () => {
  test("drops scripts, styles, handlers and SVG drawing, masks password values", () => {
    const form = render(
      `<form><script>alert(1)</script><style>p{}</style><input type="password" value="pw" style="color:red" onclick="x()"><svg><path d="M0 0"/></svg></form>`,
      "form",
    );
    const html = dom.cleanedHtml(form, null);
    expect(html).toBe(`<form><input type="password" value="${element.MASK}"><svg></svg></form>`);
  });

  test("marks the target and widens to the largest ancestor under the limit", () => {
    const button = render(
      `<main><section><h2>Adresse</h2><label>Rue <input name="rue"></label><button type="submit">Enregistrer</button></section><p>${"x".repeat(3000)}</p></main>`,
      "button",
    );
    const block = dom.contextBlock(button);
    expect(block.container).toBe("<section>");
    expect(block.html).toContain(
      '<button type="submit" data-stepcapture-target="">Enregistrer</button>',
    );
    expect(block.html).toContain("<h2>Adresse</h2>");
  });

  test("leaves out what another extension wrote on the page", () => {
    const input = render(
      `<p><input name="rue" data-dashlane-rid="3caf" data-kwimpalastatus="alive" data-testid="rue"></p>`,
      "input",
    );
    expect(descriptionOf(input).openingTag).toBe('<input name="rue" data-testid="rue">');
    expect(dom.contextBlock(input).html).toBe(
      '<p><input name="rue" data-testid="rue" data-stepcapture-target=""></p>',
    );
  });

  test("cuts an element that alone exceeds the limit", () => {
    const paragraph = render(`<p>${"y".repeat(dom.BLOCK_LIMIT * 2)}</p>`, "p");
    expect(dom.contextBlock(paragraph).html.length).toBe(dom.BLOCK_LIMIT + 1);
  });

  test("leaves out an element's deepest levels before cutting it, and says how many elements went", () => {
    const rows = Array.from(
      { length: 40 },
      (_, index) => `<tr><td>Dossier ${String(index)}</td><td><button>Voir</button></td></tr>`,
    ).join("");
    const dossiers = render(
      `<table class="dossiers"><thead><tr><th>N°</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table>`,
      "table",
    );
    expect(dom.cleanedHtml(dossiers, null).length).toBeGreaterThan(dom.BLOCK_LIMIT);
    const { html } = dom.contextBlock(dossiers);
    expect(html).toBe(
      '<table class="dossiers" data-stepcapture-target=""><thead><tr><!-- 2 elements left out --></tr></thead><tbody><tr><!-- 3 elements left out --></tr>'.concat(
        "<tr><!-- 3 elements left out --></tr>".repeat(39),
        "</tbody></table>",
      ),
    );
  });

  test("keeps Material's classes whole and leaves out Angular's encapsulation attributes and comments", () => {
    const classes =
      "mat-mdc-cell mdc-data-table__cell cdk-cell cdk-column-position mat-column-position mat-mdc-table-sticky";
    const cell = render(
      `<table><tbody><tr _ngcontent-ng-c1627662481=""><td _ngcontent-ng-c1627662481="" class="${classes}" role="cell" aria-label="${"z".repeat(150)}"> 3 </td><!----></tr></tbody></table>`,
      "td",
    );
    expect(dom.contextBlock(cell).html).toBe(
      `<table><tbody><tr><td class="${classes}" role="cell" aria-label="${"z".repeat(150)}" data-stepcapture-target=""> 3 </td></tr></tbody></table>`,
    );
  });
});

describe("cardBlock", () => {
  test("wraps the target in the elements around it up to body, each with its nearest children, the rest counted", () => {
    const rows = Array.from(
      { length: 200 },
      (_, index) => `<tr><td>${String(index)}</td><td>Name ${String(index)}</td></tr>`,
    ).join("");
    const cell = render(
      `<app-root _nghost-ng-c1=""><main id="content"><h1>Éléments</h1><table-basic-example><table class="mat-mdc-table"><thead><tr><th>No.</th><th>Name</th></tr></thead><tbody>${rows}</tbody></table><script>x()</script></table-basic-example><footer>Fin</footer></main></app-root>`,
      "tbody tr:nth-child(101) td:nth-child(2)",
    );
    const { container, html } = dom.cardBlock(cell);
    expect(container).toBe("<app-root _nghost-ng-c1>");
    expect(html).toStartWith(
      '<app-root><main id="content"><h1>Éléments</h1><table-basic-example><table class="mat-mdc-table"><thead><tr><th>No.</th><th>Name</th></tr></thead><tbody><!-- ',
    );
    expect(html).toContain(
      '<tr><td>99</td><td>Name 99</td></tr><tr><td>100</td><td data-stepcapture-target="">Name 100</td></tr><tr><td>101</td><td>Name 101</td></tr>',
    );
    expect(html).toMatch(
      /<!-- \d+ elements left out --><\/tbody><\/table><\/table-basic-example><footer>Fin<\/footer><\/main><\/app-root>$/u,
    );
    const shownRows = html.match(/<tr>/gu)?.length ?? 0;
    const leftOut = [...html.matchAll(/<!-- (\d+) elements left out -->/gu)].map(([, count]) =>
      Number(count),
    );
    expect(shownRows - 1 + leftOut.reduce((sum, count) => sum + count, 0)).toBe(200);
    expect(html.length).toBeLessThanOrEqual(dom.CARD_HTML_LIMIT);
    expect(html).not.toContain("script");
  });

  test("goes through the host of an open shadow root, and leaves out the outermost elements past the limit", () => {
    const wide = `<div class="${"a".repeat(1000)}">`;
    const host = render(
      `${wide}${wide}${wide}<section id="outer"><x-field></x-field></section></div></div></div>`,
      "x-field",
    );
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>label{}</style><label>Nom <input name="nom"></label><span>aide</span>`;
    const input = root.querySelector("input");
    if (input === null) {
      throw new Error("No input in the shadow root.");
    }
    const { html } = dom.cardBlock(input);
    expect(html).toStartWith(dom.OUTER_LEFT_OUT);
    expect(html).toEndWith(
      '<section id="outer"><x-field><!-- shadow root (open) --><label>Nom <input name="nom" data-stepcapture-target=""></label><span>aide</span></x-field></section></div></div>',
    );
  });
});

function tableContextOf(target: Element, maskValues: boolean) {
  return table.tableContextOf(target, (field) => element.valueOf(field, maskValues));
}

function virtualised(rowCount: string): string {
  return `<div role="grid" aria-label="Dossiers" ${rowCount}>
      <div role="row" aria-rowindex="1"><div role="columnheader" aria-colindex="1">N°</div>
        <div role="columnheader" aria-colindex="7">Statut</div></div>
      <div role="row" aria-rowindex="41"><div role="gridcell" aria-colindex="1">2024-139</div>
        <div role="gridcell" aria-colindex="7">Clos</div></div>
      <div role="row" aria-rowindex="42"><div role="gridcell" aria-colindex="1">2024-140</div>
        <div role="gridcell" aria-colindex="7"><span id="v">En attente</span></div></div></div>`;
}

describe("tableContextOf", () => {
  test("gives the caption, the column header and the body row of a native table", () => {
    const span = render(
      `<table><caption>Dossiers en cours</caption>
        <thead><tr><th>N°</th><th>Demandeur</th><th>Statut</th></tr></thead>
        <tbody><tr><td>2024-117</td><td>Dubois</td><td>Clos</td></tr>
        <tr><td>2024-118</td><td>Martin</td><td><span id="s">En attente</span></td></tr></tbody></table>`,
      "#s",
    );
    expect(tableContextOf(span, false)).toEqual({
      kind: "table",
      caption: "Dossiers en cours",
      column: { index: 3, header: "Statut" },
      row: {
        index: 2,
        of: 2,
        cells: [
          { header: "N°", text: "2024-118" },
          { header: "Demandeur", text: "Martin" },
          { header: "Statut", text: "En attente" },
        ],
      },
    });
  });

  test("reads an ARIA grid built from divs, its caption from aria-labelledby", () => {
    const button = render(
      `<h3 id="t">Demandes</h3><div role="grid" aria-labelledby="t">
        <div role="row"><div role="columnheader">Nom</div><div role="columnheader">Action</div></div>
        <div role="row"><div role="gridcell">Durand</div><div role="gridcell"><button>Ouvrir</button></div></div></div>`,
      "button",
    );
    expect(tableContextOf(button, false)).toEqual({
      kind: "table",
      caption: "Demandes",
      column: { index: 2, header: "Action" },
      row: {
        index: 1,
        of: 1,
        cells: [
          { header: "Nom", text: "Durand" },
          { header: "Action", text: "Ouvrir" },
        ],
      },
    });
  });

  test("labels every column a header spans and leaves a missing header and caption empty", () => {
    const cell = render(
      `<table><tr><th colspan="2">Personne</th><th></th></tr>
        <tr><td>Anne</td><td>Rochat</td><td id="c">12</td></tr></table>`,
      "#c",
    );
    expect(tableContextOf(cell, false)).toEqual({
      kind: "table",
      caption: "",
      column: { index: 3, header: "" },
      row: {
        index: 1,
        of: 1,
        cells: [
          { header: "Personne", text: "Anne" },
          { header: "Personne", text: "Rochat" },
          { header: "", text: "12" },
        ],
      },
    });
  });

  test("masks a typed field in a cell as the step value is masked", () => {
    const html = `<table><thead><tr><th>Nom</th><th>Code</th><th>Ok</th></tr></thead><tbody><tr>
      <td><input id="n" value="Rochat"></td><td><input type="password" value="secret"></td>
      <td><input type="checkbox" checked></td></tr></tbody></table>`;
    const texts = (maskValues: boolean) =>
      tableContextOf(render(html, "#n"), maskValues)?.row?.cells.map(({ text }) => text);
    expect(texts(false)).toEqual(["Rochat", "••••", "[x]"]);
    expect(texts(true)).toEqual(["••••", "••••", "[x]"]);
  });

  test("gives a header cell its column and no row, and nothing outside a table", () => {
    const header = render(
      `<table aria-label="Liste"><thead><tr><th>A</th><th id="h">B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>`,
      "#h",
    );
    expect(tableContextOf(header, false)).toEqual({
      kind: "table",
      caption: "Liste",
      column: { index: 2, header: "B" },
      row: null,
    });
    expect(tableContextOf(render("<p><b>x</b></p>", "b"), false)).toBeNull();
    const layout = render('<table role="presentation"><tr><td id="l">x</td></tr></table>', "#l");
    expect(tableContextOf(layout, false)).toBeNull();
  });

  test("takes the true row and column of a virtualised grid from its ARIA indexes", () => {
    expect(tableContextOf(render(virtualised('aria-rowcount="501"'), "#v"), false)).toEqual({
      kind: "table",
      caption: "Dossiers",
      column: { index: 7, header: "Statut" },
      row: {
        index: 41,
        of: 500,
        cells: [
          { header: "N°", text: "2024-140" },
          { header: "Statut", text: "En attente" },
        ],
      },
    });
  });

  test("states no row count when the grid does not know it", () => {
    for (const rowCount of ['aria-rowcount="-1"', ""]) {
      const row = tableContextOf(render(virtualised(rowCount), "#v"), false)?.row;
      expect(row?.index).toBe(41);
      expect(row?.of).toBeNull();
    }
  });

  test("reads an AG Grid: cells wrapped under their row, a group, a column and a filter header row", () => {
    const cell = render(
      `<div role="treegrid" aria-rowcount="1003" aria-label="Participants"><div role="rowgroup">
        <div role="presentation" class="ag-header">
          <div role="row" aria-rowindex="1"><div role="presentation">
            <div role="columnheader" aria-colindex="1">Participant</div></div></div>
          <div role="row" aria-rowindex="2"><div role="presentation">
            <div role="columnheader" aria-colindex="1"><span class="ag-header-cell-text">Name</span>
              <span role="presentation" aria-hidden="true">menu</span></div>
            <div role="columnheader" aria-colindex="2"><input type="checkbox" aria-label="Tout"></div>
            <div role="columnheader" aria-colindex="3"><span>Year</span><span aria-hidden="true">↑</span></div></div></div>
          <div role="row" aria-rowindex="3"><div role="presentation">
            <div role="gridcell" aria-colindex="1"><input value="To"></div>
            <div role="gridcell" aria-colindex="3"><input></div></div></div>
        </div>
        <div role="presentation"><div role="presentation">
          <div role="row" aria-rowindex="10"><div role="presentation">
            <div role="gridcell" aria-colindex="1">Tony Smith</div>
            <div role="gridcell" aria-colindex="2"><input type="checkbox"></div>
            <div role="gridcell" aria-colindex="3"><span id="y">2024</span></div></div></div>
        </div></div></div></div>`,
      "#y",
    );
    expect(tableContextOf(cell, false)).toEqual({
      kind: "table",
      caption: "Participants",
      column: { index: 3, header: "Year" },
      row: {
        index: 7,
        of: 1000,
        cells: [
          { header: "Name", text: "Tony Smith" },
          { header: "", text: "[ ]" },
          { header: "Year", text: "2024" },
        ],
      },
    });
  });

  test("keeps a nested table's cells out of the outer row", () => {
    const inner = render(
      `<table><thead><tr><th>Dossier</th><th>Détail</th></tr></thead><tbody><tr><td>A</td>
        <td><table><tr><th>Clé</th></tr><tr><td id="i">x</td></tr></table></td></tr></tbody></table>`,
      "#i",
    );
    expect(tableContextOf(inner, false)?.column).toEqual({ index: 1, header: "Clé" });
    const outer = tableContextOf(render(document.body.innerHTML, "td"), false);
    expect(outer?.row?.cells.map(({ header }) => header)).toEqual(["Dossier", "Détail"]);
  });

  test("attributes headers through a rowspan in the body", () => {
    const cell = render(
      `<table><thead><tr><th>Service</th><th>Nom</th><th>Statut</th></tr></thead><tbody>
        <tr><td rowspan="2">RH</td><td>Anne</td><td>Clos</td></tr>
        <tr><td>Marc</td><td id="r">Ouvert</td></tr></tbody></table>`,
      "#r",
    );
    expect(tableContextOf(cell, false)).toEqual({
      kind: "table",
      caption: "",
      column: { index: 3, header: "Statut" },
      row: {
        index: 2,
        of: 2,
        cells: [
          { header: "Nom", text: "Marc" },
          { header: "Statut", text: "Ouvert" },
        ],
      },
    });
  });
});
