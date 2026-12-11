import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

const window = new Window();

let contexts: typeof import("./context.ts");

beforeAll(async () => {
  // The walk tests instances against the page's DOM classes, which happy-dom exposes only on its window.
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
  });
  contexts = await import("./context.ts");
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
  return contexts.contextOf(found, masked, true);
}

describe("dialogs", () => {
  test("an Angular Material dialog gives its title by aria-labelledby", () => {
    expect(
      contextAt(`<div class="cdk-overlay-container"><div class="cdk-global-overlay-wrapper"><div class="cdk-overlay-pane">
        <mat-dialog-container role="dialog" aria-modal="true" aria-labelledby="mat-mdc-dialog-title-0">
        <h2 id="mat-mdc-dialog-title-0" mat-dialog-title>Supprimer le dossier</h2>
        <mat-dialog-actions><button>Annuler</button><button id="t">Confirmer</button></mat-dialog-actions>
        </mat-dialog-container></div></div></div>`),
    ).toEqual([{ kind: "dialog", role: "dialog", name: "Supprimer le dossier", heading: "" }]);
  });

  test("a dialog without a name gives its first heading; an alertdialog and aria-modal count", () => {
    expect(
      contextAt(`<dialog open><p>x</p><h3>Confirmer ?</h3><button id="t">Oui</button></dialog>`),
    ).toEqual([{ kind: "dialog", role: "dialog", name: "", heading: "Confirmer ?" }]);
    expect(
      contextAt(`<div role="alertdialog" aria-label="Erreur"><button id="t">OK</button></div>`),
    ).toEqual([{ kind: "dialog", role: "alertdialog", name: "Erreur", heading: "" }]);
    expect(contextAt(`<div aria-modal="true"><button id="t">OK</button></div>`)).toEqual([
      { kind: "dialog", role: "dialog", name: "", heading: "" },
    ]);
  });

  test("the target itself is never its own dialog, form or group", () => {
    expect(contextAt(`<div role="dialog" id="t" aria-label="D">x</div>`)).toEqual([]);
    expect(contextAt(`<form id="t" aria-label="F"><input></form>`)).toEqual([]);
  });
});

describe("forms and groups", () => {
  test("a form gives its accessible name, else the heading just before it", () => {
    expect(contextAt(`<form aria-label="Recherche"><input id="t"></form>`)).toEqual([
      { kind: "form", name: "Recherche", heading: "" },
    ]);
    expect(
      contextAt(
        `<div class="card"><h6>Informations personnelles</h6><p>Aide</p><form><div><input id="t"></div></form></div>`,
      ),
    ).toEqual([{ kind: "form", name: "", heading: "Informations personnelles" }]);
  });

  test("a form's heading may stand before the box around it", () => {
    expect(
      contextAt(`<h2>Nouvel employé</h2><div class="card"><form><input id="t"></form></div>`),
    ).toEqual([{ kind: "form", name: "", heading: "Nouvel employé" }]);
  });

  test("an unnamed form with no heading near it is left out", () => {
    expect(
      contextAt(`<h1>Loin</h1><p>1</p><p>2</p><p>3</p><p>4</p><form><input id="t"></form>`),
    ).toEqual([]);
  });

  test("a radio says its group's question, a fieldset its legend", () => {
    expect(
      contextAt(`<form aria-labelledby="f"><h2 id="f">Contrat</h2>
        <fieldset><legend>Taux</legend><input type="checkbox" id="x"></fieldset>
        <span id="lbl">Type de contrat</span>
        <mat-radio-group role="radiogroup" aria-labelledby="lbl"><mat-radio-button><label for="t">CDI</label>
        <input type="radio" id="t" name="mat-radio-group-0"></mat-radio-button></mat-radio-group></form>`),
    ).toEqual([
      { kind: "form", name: "Contrat", heading: "" },
      { kind: "group", role: "radiogroup", name: "Type de contrat" },
    ]);
    expect(contextAt(document.body.innerHTML, "#x")).toEqual([
      { kind: "form", name: "Contrat", heading: "" },
      { kind: "group", role: "group", name: "Taux" },
    ]);
  });

  test("an unnamed group is left out, and a fieldset that names its form is said once", () => {
    expect(contextAt(`<div role="group"><input id="t"></div>`)).toEqual([]);
    expect(
      contextAt(
        `<form aria-label="Adresse"><fieldset><legend>Adresse</legend><input id="t"></fieldset></form>`,
      ),
    ).toEqual([{ kind: "form", name: "Adresse", heading: "" }]);
  });

  test("a form's heading opens the form itself, never its first section", () => {
    expect(
      contextAt(`<form><fieldset><legend>Identité</legend><input></fieldset>
        <fieldset><legend>Adresse</legend><input id="t"></fieldset></form>`),
    ).toEqual([{ kind: "group", role: "group", name: "Adresse" }]);
    expect(
      contextAt(
        `<form><div><h3>Identité</h3><input></div><div><h3>Adresse</h3><input id="t"></div></form>`,
      ),
    ).toEqual([]);
    expect(
      contextAt(`<form><p>Aide</p><h2>Inscription</h2><div><input id="t"></div></form>`),
    ).toEqual([{ kind: "form", name: "", heading: "Inscription" }]);
  });

  test("a form in a dialog never takes a heading from outside the dialog", () => {
    expect(
      contextAt(
        `<h1>Page</h1><div role="dialog" aria-label="Note"><form><input id="t"></form></div>`,
      ),
    ).toEqual([{ kind: "dialog", role: "dialog", name: "Note", heading: "" }]);
  });
});

const virtualised = `<div role="listbox" aria-label="Communes"><div role="option" aria-posinset="40" SIZE>x</div>
  <div role="option" aria-posinset="41" SIZE id="t">Lausanne</div></div>`;
const virtualisedAt = (size: string) => contextAt(virtualised.replaceAll("SIZE", size))[0];

describe("lists", () => {
  test("a button inside a list item gives the list, the item's position and its text", () => {
    expect(
      contextAt(`<h3 id="pj">Pièces jointes</h3><ul aria-labelledby="pj"><li>a.pdf <button>Supprimer</button></li>
        <li>contrat.pdf <button id="t">Supprimer</button></li><li>c.pdf</li></ul>`),
    ).toEqual([
      {
        kind: "list",
        role: "list",
        name: "Pièces jointes",
        owner: null,
        item: { index: 2, of: 3, text: "contrat.pdf Supprimer" },
      },
    ]);
  });

  test("an item clicked whole gives no text of its own, and only the innermost list counts", () => {
    expect(
      contextAt(
        `<ul><li>Admin<ul><li>A</li><li id="t">Utilisateurs</li></ul></li><li>Aide</li></ul>`,
      ),
    ).toEqual([
      { kind: "list", role: "list", name: "", owner: null, item: { index: 2, of: 2, text: "" } },
    ]);
  });

  test("a virtualised list gives the true position, and an unknown size is null", () => {
    expect(virtualisedAt(`aria-setsize="312"`)).toMatchObject({ item: { index: 41, of: 312 } });
    expect(virtualisedAt(`aria-setsize="-1"`)).toMatchObject({ item: { index: 41, of: null } });
    expect(virtualisedAt("")).toMatchObject({ item: { index: 41, of: null } });
    expect(
      contextAt(`<ul><li aria-setsize="-1">a</li><li aria-setsize="-1" id="t">b</li></ul>`)[0],
    ).toMatchObject({ item: { index: 2, of: null } });
  });

  test("Angular Material tabs give their position from aria-posinset", () => {
    expect(
      contextAt(`<mat-tab-header><div class="mat-mdc-tab-list" role="tablist" aria-label="Dossier"><div class="mat-mdc-tab-labels">
        <div role="tab" id="mat-tab-group-0-label-0" aria-posinset="1" aria-setsize="3">Résumé</div>
        <div role="tab" id="t" aria-posinset="2" aria-setsize="3"><span class="mdc-tab__content"><span class="mdc-tab__text-label">Pièces</span></span></div>
        <div role="tab" aria-posinset="3" aria-setsize="3">Historique</div></div></div></mat-tab-header>`),
    ).toEqual([
      {
        kind: "list",
        role: "tablist",
        name: "Dossier",
        owner: null,
        item: { index: 2, of: 3, text: "" },
      },
    ]);
  });

  test("an option is counted in its optgroup, a tree item in its level", () => {
    expect(
      contextAt(`<div role="listbox" aria-label="Canton"><div role="option">Aucun</div>
        <mat-optgroup role="group"><span role="presentation">Romandie</span><mat-option role="option">Genève</mat-option>
        <mat-option role="option" id="t">Valais</mat-option></mat-optgroup></div>`)[0],
    ).toMatchObject({ item: { index: 2, of: 2 } });
    expect(
      contextAt(`<ul role="tree" aria-label="Dossiers"><li role="treeitem">2023<ul role="group"><li role="treeitem">A</li></ul></li>
        <li role="treeitem">2024<ul role="group"><li role="treeitem">B</li><li role="treeitem">C</li><li role="treeitem" id="t">D</li></ul></li></ul>`),
    ).toEqual([
      {
        kind: "list",
        role: "tree",
        name: "Dossiers",
        owner: null,
        item: { index: 3, of: 3, text: "" },
      },
    ]);
  });

  test("an item's text follows the mask, a password never in clear", () => {
    expect(
      contextAt(
        `<ul><li>Code <input type="password" value="s3cr3t"> <button id="t">Voir</button></li></ul>`,
      )[0],
    ).toMatchObject({ item: { text: "Code •••• Voir" } });
  });

  test("a list inside a list of options is named as masked: its name may be a choice", () => {
    const html = `<div role="listbox" aria-label="Canton"><ul aria-label="Romandie"><li id="t">Genève</li></ul></div>`;
    expect(contextAt(html)[0]).toMatchObject({ kind: "list", name: "••••" });
    document.body.innerHTML = html;
    const item = document.querySelector("#t");
    expect(item === null ? [] : contexts.contextOf(item, masked, false)).toMatchObject([
      { kind: "list", name: "Romandie" },
    ]);
  });

  test("an item's text leaves out a list nested in it", () => {
    expect(
      contextAt(
        `<ul><li>Admin <button id="t">Ouvrir</button><ul><li>Users</li><li>Roles</li></ul></li></ul>`,
      )[0],
    ).toMatchObject({ item: { text: "Admin Ouvrir" } });
  });

  test("a role in another case or with several tokens is counted as its first token", () => {
    expect(
      contextAt(`<div role="Listbox"><div role="Option">A</div><div role="option presentation">B</div>
        <div role="OPTION" id="t">C</div></div>`)[0],
    ).toMatchObject({ role: "listbox", item: { index: 3, of: 3 } });
  });
});

describe("popups and nesting", () => {
  const select = `<div class="cdk-overlay-container"><div class="cdk-global-overlay-wrapper"><div class="cdk-overlay-pane">
    <mat-dialog-container role="dialog" aria-modal="true" aria-labelledby="mat-mdc-dialog-title-0">
    <h2 id="mat-mdc-dialog-title-0">Nouveau dossier</h2>
    <form aria-label="Dossier"><fieldset><legend>Domicile</legend><mat-form-field><label id="mat-mdc-form-field-label-0">Canton</label>
    <mat-select role="combobox" id="mat-select-0" aria-labelledby="mat-mdc-form-field-label-0 mat-select-value-0"
      aria-controls="mat-select-0-panel" aria-expanded="true" aria-activedescendant="mat-option-1">
    <div class="mat-mdc-select-value" id="mat-select-value-0">Genève</div></mat-select></mat-form-field></fieldset></form>
    </mat-dialog-container></div></div>
    <div class="cdk-overlay-connected-position-bounding-box"><div class="cdk-overlay-pane">
    <div role="listbox" id="mat-select-0-panel" PANEL_LABEL>
    <mat-option role="option" id="mat-option-0">Genève</mat-option><mat-option role="option" id="mat-option-1">Valais</mat-option>
    <mat-option role="option" id="mat-option-2">Fribourg</mat-option></div></div></div></div>`;

  test("an option of a select's overlay panel follows the select back into its dialog, form and group", () => {
    expect(
      contextAt(
        select.replace("PANEL_LABEL", 'aria-labelledby="mat-mdc-form-field-label-0"'),
        "#mat-option-1",
      ),
    ).toEqual([
      { kind: "dialog", role: "dialog", name: "Nouveau dossier", heading: "" },
      { kind: "form", name: "Dossier", heading: "" },
      { kind: "group", role: "group", name: "Domicile" },
      {
        kind: "list",
        role: "listbox",
        name: "Canton",
        owner: { role: "combobox", name: "Canton" },
        item: { index: 2, of: 3, text: "" },
      },
    ]);
  });

  test("a select's chosen value is never its name, even when its panel has none", () => {
    const [, , , list] = contextAt(select.replace("PANEL_LABEL", ""), "#mat-option-2");
    expect(list).toMatchObject({ name: "", owner: { role: "combobox", name: "Canton" } });
    expect(JSON.stringify(list)).not.toContain("Genève");
  });

  test("a menu found by its trigger's aria-controls is named after the trigger", () => {
    expect(
      contextAt(`<button aria-haspopup="menu" aria-expanded="true" aria-controls="mat-menu-panel-0">Actions</button>
        <div class="cdk-overlay-container"><div class="cdk-overlay-pane"><div id="mat-menu-panel-0" role="menu" class="mat-mdc-menu-panel">
        <div class="mat-mdc-menu-content"><button role="menuitem">Modifier</button><button role="menuitem" id="t">
        <span class="mat-mdc-menu-item-text">Archiver</span></button></div></div></div></div>`),
    ).toEqual([
      {
        kind: "list",
        role: "menu",
        name: "",
        owner: { role: "button", name: "Actions" },
        item: { index: 2, of: 2, text: "" },
      },
    ]);
  });

  test("a table in a dialog gives both, outermost first", () => {
    const found =
      contextAt(`<div role="dialog" aria-label="Historique"><table><thead><tr><th>Date</th><th>Action</th></tr></thead>
      <tbody><tr><td>1.12</td><td><button id="t">Voir</button></td></tr></tbody></table></div>`);
    expect(found.map(({ kind }) => kind)).toEqual(["dialog", "table"]);
    expect(found[1]).toMatchObject({
      column: { index: 2, header: "Action" },
      row: { index: 1, of: 1 },
    });
  });

  test("a list inside a table cell comes after the table", () => {
    const found = contextAt(
      `<table><tr><th>Pièces</th></tr><tr><td><ul><li>a</li><li><a href="#" id="t">b</a></li></ul></td></tr></table>`,
    );
    expect(found.map(({ kind }) => kind)).toEqual(["table", "list"]);
  });

  test("a table between an item and its list comes inside the list", () => {
    const found = contextAt(`<div role="listbox" aria-label="Agents"><table><tr><th>Nom</th></tr>
      <tr><td><div role="option">Anne</div></td></tr><tr><td><div role="option" id="t">Marc</div></td></tr></table></div>`);
    expect(found.map(({ kind }) => kind)).toEqual(["list", "table"]);
    expect(found[1]).toMatchObject({ column: { header: "Nom" }, row: { index: 2, of: 2 } });
  });

  test("an option of an overlay whose select sits in a table cell keeps the select's row and column", () => {
    const found = contextAt(
      `<table><thead><tr><th>Agent</th><th>Rôle</th></tr></thead><tbody>
      <tr><td>Anne</td><td><mat-select role="combobox" aria-label="Rôle" id="mat-select-1"></mat-select></td></tr>
      <tr><td>Marc</td><td><mat-select role="combobox" aria-label="Rôle" id="mat-select-2" aria-expanded="true"
        aria-controls="mat-select-2-panel"></mat-select></td></tr></tbody></table>
      <div class="cdk-overlay-container"><div role="listbox" id="mat-select-2-panel" aria-label="Rôle">
      <mat-option role="option">Lecteur</mat-option><mat-option role="option" id="t">Éditeur</mat-option></div></div>`,
    );
    expect(found.map(({ kind }) => kind)).toEqual(["table", "list"]);
    expect(found[0]).toMatchObject({
      column: { index: 2, header: "Rôle" },
      row: { index: 2, of: 2, cells: [{ header: "Agent", text: "Marc" }, { header: "Rôle" }] },
    });
  });

  test("a control that says it opens a popup, or has it open, owns the list it names", () => {
    const list = `<ul id="lb" role="listbox"><li role="option">A</li><li role="option" id="t">B</li></ul>`;
    for (const opens of ['aria-haspopup="listbox"', 'aria-expanded="true"']) {
      expect(
        contextAt(`<button ${opens} aria-controls="lb">Ville</button>${list}`)[0],
      ).toMatchObject({ owner: { role: "button", name: "Ville" } });
    }
    expect(
      contextAt(
        `<button aria-haspopup="false" aria-expanded="false" aria-controls="lb">Ville</button>${list}`,
      )[0],
    ).toMatchObject({ owner: null });
  });

  test("a combobox owns the list whose option it names as active", () => {
    expect(
      contextAt(`<input role="combobox" aria-label="Ville" aria-activedescendant="t">
        <ul role="listbox"><li role="option">Sion</li><li role="option" id="t">Sierre</li></ul>`)[0],
    ).toMatchObject({ owner: { role: "combobox", name: "Ville" }, item: { index: 2, of: 2 } });
  });

  test("an item is counted in its innermost group, and an item inside another item is no item of the list", () => {
    expect(
      contextAt(`<div role="listbox"><div role="group"><div role="group"><div role="option">A</div>
        <div role="option" id="t">B</div></div><div role="option">C</div></div></div>`)[0],
    ).toMatchObject({ item: { index: 2, of: 2 } });
    expect(
      contextAt(
        `<ul aria-label="Liste"><li>A</li><li><span role="option" id="t">x</span></li></ul>`,
      )[0],
    ).toMatchObject({ name: "Liste", item: { index: 2, of: 2 } });
  });

  test("a size the page gives smaller than the position is not believed", () => {
    expect(
      contextAt(`<ul><li aria-posinset="5" aria-setsize="3" id="t">e</li></ul>`)[0],
    ).toMatchObject({ item: { index: 5, of: null } });
  });

  test("an element that names a list it does not open is no owner", () => {
    expect(
      contextAt(`<input type="search" aria-controls="lb"><ul id="lb" role="listbox" aria-label="Résultats">
        <li role="option">A</li><li role="option" id="t">B</li></ul>`)[0],
    ).toMatchObject({ owner: null });
  });

  test("the walk crosses an open shadow root, and finds an owner inside it", () => {
    document.body.innerHTML = `<div role="dialog" aria-label="Contacts"><div id="host"></div></div>`;
    const root = document.querySelector("#host")?.attachShadow({ mode: "open" });
    if (root === undefined) {
      throw new Error("No shadow host");
    }
    root.innerHTML = `<button aria-haspopup="listbox" aria-expanded="true" aria-controls="lb">Agent</button>
      <ul><li>Anne <button>Appeler</button></li><li>Marc <button id="t">Appeler</button></li></ul>
      <div role="listbox" id="lb"><div role="option" id="o">X</div></div>`;
    const inside = (selector: string): Element => {
      const found = root.querySelector(selector);
      if (found === null) {
        throw new Error(`No ${selector}`);
      }
      return found;
    };
    expect(contexts.contextOf(inside("#t"), masked, true)).toEqual([
      { kind: "dialog", role: "dialog", name: "Contacts", heading: "" },
      {
        kind: "list",
        role: "list",
        name: "",
        owner: null,
        item: { index: 2, of: 2, text: "Marc Appeler" },
      },
    ]);
    expect(contexts.contextOf(inside("#o"), masked, true)[1]).toMatchObject({
      owner: { role: "button", name: "Agent" },
    });
  });

  test("an item its set cannot list, across a shadow root, gets no list entry rather than item 0", () => {
    document.body.innerHTML = `<ul aria-label="Agents"><li>Anne</li><div id="host"></div></ul>`;
    const root = document.querySelector("#host")?.attachShadow({ mode: "open" });
    if (root === undefined) {
      throw new Error("No shadow host");
    }
    root.innerHTML = `<li id="t">Marc</li>`;
    const item = root.querySelector("#t");
    if (item === null) {
      throw new Error("No #t");
    }
    expect(contexts.contextOf(item, masked, true)).toEqual([]);
  });
});
