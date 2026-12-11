import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

import { rememberChoice, shownEchoes } from "../mask/choice.ts";
import { looseKey } from "../mask/fold.ts";
import {
  hidingRepeats,
  isEditable,
  maskingAlso,
  maskRepeats,
  rememberPassword,
  rememberValue,
  withoutRepeats,
} from "../mask/mask.ts";
import { xpathCandidates } from "../xpath/locators.ts";
import type { Found } from "../xpath/locators.ts";
import { descriptionOf } from "./describe.ts";

const window = new Window();

/** A page where each XPath finds `count(xpath)` elements, the step's element first among them when it finds any. */
const counted =
  (count: (xpath: string) => number) =>
  (xpath: string): Found => {
    const matches = count(xpath);
    return { matches, position: matches > 0 ? 1 : 0 };
  };
const ONE = counted(() => 1);

let element: typeof import("./element.ts");
let table: typeof import("./table.ts");
let anchors: typeof import("../xpath/anchors.ts");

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
  anchors = await import("../xpath/anchors.ts");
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

function headingAbove(found: Element | null): string {
  if (found === null) {
    throw new Error("No element");
  }
  return descriptionOf(found, false).heading;
}

describe("descriptionOf", () => {
  test("names a field by its label and finds the heading above it", () => {
    const input = render(
      '<h2>Adresse</h2><p><label for="rue">Rue</label><input id="rue" placeholder="ex. Rue du Lac"></p>',
      "input",
    );
    expect(descriptionOf(input, false)).toEqual({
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
    expect(
      descriptionOf(render("<button> Valider  la demande </button>", "button"), false).name,
    ).toBe("Valider la demande");
    expect(descriptionOf(render('<input placeholder="Rechercher">', "input"), false).name).toBe(
      "Rechercher",
    );
  });

  test("reads only the text the page draws: not the head, a style, a script, a noscript or a template", () => {
    document.head.innerHTML = "<title>Onglet</title><style>body { margin: 0 }</style>";
    render(
      '<p>Fiche</p><button><style>b { color: red }</style>Valider</button><script>run()</script><noscript>Sans JS</noscript><template>Modèle</template><div contenteditable="true">Secret</div>',
      "p",
    );
    const page = document.documentElement;
    expect(descriptionOf(page, false).text).toBe("FicheValiderSecret");
    expect(descriptionOf(page, true).text).toBe("FicheValider••••");
    expect(element.stateOf(page, true).text).toBe("FicheValider••••");
    const button = document.querySelector("button");
    expect(button === null ? null : descriptionOf(button, false).name).toBe("Valider");
    document.head.innerHTML = "";
  });

  test("takes an aria-labelledby before anything else", () => {
    const button = render(
      '<span id="t">Fermer la fenêtre</span><button aria-labelledby="t">×</button>',
      "button",
    );
    expect(descriptionOf(button, false).name).toBe("Fermer la fenêtre");
  });

  test("keeps a heading under a heading of higher rank only", () => {
    const title = render(
      '<h2>Carte A</h2><h2>Carte B</h2><h1>Page</h1><h2 id="c">Carte C</h2>',
      "#c",
    );
    expect(descriptionOf(title, false).heading).toBe("Page");
    const closer = render('<h1>Page</h1><h2>Carte B</h2><h2 id="c">Carte C</h2>', "#c");
    expect(descriptionOf(closer, false).heading).toBe("Page");
  });

  test("passes over a heading the page hides or makes no heading", () => {
    for (const between of [
      '<h3 style="display: none">Caché</h3>',
      '<h3 role="presentation">Décor</h3>',
    ]) {
      expect(headingAbove(render(`<h2>Adresse</h2>${between}<input id="t">`, "#t"))).toBe(
        "Adresse",
      );
    }
  });

  test("finds the heading before a shadow root's host, or before the element in that root", () => {
    document.body.innerHTML =
      '<h2>Imbrique</h2><div id="outer"></div><h2>Champ</h2><div id="field"></div><h2>Autre ombre</h2>';
    const outer = document.querySelector("#outer")?.attachShadow({ mode: "open" });
    const field = document.querySelector("#field")?.attachShadow({ mode: "open" });
    if (outer === undefined || field === undefined) {
      throw new Error("No hosts");
    }
    outer.innerHTML = '<div id="nest"></div>';
    const nested = outer.querySelector("#nest")?.attachShadow({ mode: "open" });
    if (nested === undefined) {
      throw new Error("No nested host");
    }
    nested.innerHTML = '<div contenteditable="true">x</div>';
    field.innerHTML =
      '<input id="before" aria-label="Avant"><h3>Dedans</h3><input id="after" aria-label="Après">';
    expect(headingAbove(nested.querySelector("div"))).toBe("Imbrique");
    expect(headingAbove(field.querySelector("#before"))).toBe("Champ");
    expect(headingAbove(field.querySelector("#after"))).toBe("Dedans");
  });
});

describe("absolutePath", () => {
  test("finds an element outside HTML, an icon's path, by its local name", () => {
    const path = render(
      `<span><svg><path d="M0"></path><path d="M1"></path></svg></span>`,
      "path:last-child",
    );
    expect(element.absolutePath(path)).toBe(
      "/html/body/span/*[local-name()='svg']/*[local-name()='path'][2]",
    );
  });
});

describe("anchors", () => {
  test("the nearest ancestor a test attribute or a stable id names, not a generated id", () => {
    const link = render(
      `<div data-testid="tables"><table id="table1"><tbody><tr><td><div id="mat-cell-12"><a href="#">edit</a></div></td></tr></tbody></table></div>`,
      "a",
    );
    expect(anchors.anchorAbove(link, false)).toEqual({ tag: "table", name: "id", value: "table1" });
  });

  test("the nearest anchored element before, deepest last first, never an ancestor", () => {
    const button = render(
      `<div id="demo"><div><label>Password</label><div><input id="outlined-password"><span><i></i></span></div></div>
      <div><span></span><button aria-label="display the password"></button></div></div>`,
      "button",
    );
    expect(anchors.anchorBefore(button, false)).toEqual({
      tag: "input",
      name: "id",
      value: "outlined-password",
    });
    const first = render(`<div id="outer"><button>x</button></div>`, "button");
    expect(anchors.anchorBefore(first, false)).toBeNull();
  });

  test("the text right after an unlabelled box, not past the next control", () => {
    document.body.innerHTML = `<form id="checkboxes"><input type="checkbox"> checkbox 1<br><!-- x --><input type="checkbox"><input type="checkbox"><span>checkbox 3</span></form>`;
    const boxes = [...document.querySelectorAll("input")];
    expect(boxes.map((box) => anchors.textAfter(box, false))).toEqual([
      "checkbox 1",
      "",
      "checkbox 3",
    ]);
    expect(anchors.textAfter(boxes[0] as Element, true)).toBe("");
  });

  test("no text after a field other than an unlabelled box or radio button, nor after a control holding text", () => {
    document.body.innerHTML = `<input type="text"> Nom <input type="radio"> Oui <input type="checkbox"><select><option>Oui</option></select>`;
    const fields = [...document.querySelectorAll("input")];
    expect(fields.map((field) => anchors.textAfter(field, false))).toEqual(["", "Oui", ""]);
  });

  test("a box named by the text after it gets a candidate on it", () => {
    document.body.innerHTML = `<form id="checkboxes"><input type="checkbox"> checkbox 1<br><input type="checkbox"> checkbox 2</form>`;
    const box = document.querySelectorAll("input")[1] as Element;
    const xpaths = element.targetOf(box, ONE, true).xpaths.map(({ xpath }) => xpath);
    expect(xpaths[0]).toContain("[normalize-space()='checkbox 2']]");
  });
});

describe("targetOf", () => {
  test("joins the description, ranked XPaths, the block and the state", () => {
    const input = render(
      '<form><label for="n">Nom</label><input id="n" name="nom"></form>',
      "input",
    );
    const target = element.targetOf(
      input,
      counted((xpath) => (xpath.includes("@name") ? 1 : 2)),
      false,
    );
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

describe("the structures around a target", () => {
  test("show the value a list box built of elements shows, in an item, masked with the mask", () => {
    const html =
      '<ul><li><div role="combobox">Lausanne</div><button id="t">Effacer</button></li><li>b</li></ul>';
    const itemText = (maskValues: boolean): unknown => {
      const target = element.targetOf(render(html, "#t"), ONE, maskValues).context[0];
      return target?.kind === "list" ? target.item.text : null;
    };
    expect(itemText(true)).toBe("•••• Effacer");
    expect(itemText(false)).toBe("Lausanne Effacer");
  });
});

describe("stateOf", () => {
  test("says whether a box or a radio is ticked, and nothing for another field", () => {
    for (const type of ["checkbox", "radio"]) {
      const box = render(`<input type="${type}" checked>`, "input");
      expect(element.stateOf(box, false).checked).toBe(true);
    }
    expect(element.stateOf(render('<input type="text">', "input"), false).checked).toBeNull();
  });

  test("an element the page says is disabled is disabled, natively or by aria-disabled", () => {
    const states = [
      "<button disabled>",
      '<button aria-disabled="true">',
      '<button aria-disabled="false">',
      "<button>",
    ].map((html) => element.stateOf(render(`${html}Ok</button>`, "button"), false).disabled);
    expect(states).toEqual([true, true, false, false]);
  });
});

describe("locatorFacts", () => {
  test("reads the label tie and the heading scope", () => {
    const input = render(
      `<div class="card"><h6>Personal Details</h6><div><label for="ln">Last name</label><input id="ln" name="lastName"></div></div>`,
      "input",
    );
    const facts = element.locatorFacts(
      input,
      {
        tag: "input",
        role: "textbox",
        name: "Last name",
        label: "Last name",
        text: "",
        heading: "Personal Details",
        openingTag: "",
      },
      false,
    );
    expect(facts.labelMode).toBe("for");
    expect(facts.label).toBe("Last name");
    expect(facts.scope).toEqual({ tag: "div", headingTag: "h6", headingText: "Personal Details" });
    expect(facts.path).toBe("/html/body/div/div/input");
  });

  test("tells a wrapping label from one that sits before the field", () => {
    const wrapped = render('<label>Actif <input type="checkbox"></label>', "input");
    expect(element.locatorFacts(wrapped, descriptionOf(wrapped, false), false).labelMode).toBe(
      "wrapped",
    );
    const before = render('<label for="x">Nom</label><input name="nom">', "input");
    expect(element.locatorFacts(before, descriptionOf(before, false), false).labelMode).toBeNull();
    const tied = render('<label for="x">Nom</label><input id="x">', "input");
    expect(element.locatorFacts(tied, descriptionOf(tied, false), false).labelMode).toBe("for");
  });

  test("reads the item's own text and the dialog's title around a button", () => {
    const button = render(
      `<div role="dialog" aria-labelledby="t"><h2 id="t">Pièces jointes</h2><ul>
        <li><span>contrat.pdf</span> <input value="note"><ul><li>Version 2</li></ul><button>Supprimer</button></li>
        <li><span>annexe.pdf</span> <button>Supprimer</button></li></ul></div>`,
      "li button",
    );
    expect(element.locatorFacts(button, descriptionOf(button, false), false).around).toEqual([
      { tag: "li", role: null, by: "contains", text: "contrat.pdf" },
      { tag: "div", role: "dialog", by: "holds", text: "Pièces jointes" },
    ]);
    const lone = render("<ul><li><button>Supprimer</button></li></ul>", "button");
    expect(element.locatorFacts(lone, descriptionOf(lone, false), false).around).toEqual([]);
    const select = render(
      `<table><tr><td>Marc Rochat</td><td><div role="combobox" aria-label="Rôle">Choisir</div></td><td><div role="combobox" aria-label="Lieu">Lausanne et environs</div></td></tr></table>`,
      "[aria-label=Rôle]",
    );
    expect(element.locatorFacts(select, descriptionOf(select, false), false).around).toEqual([
      { tag: "tr", role: null, by: "contains", text: "Marc Rochat" },
    ]);
  });

  test("names an item by its nearest item's longest text, the first of equals", () => {
    const button = render(
      `<ul><li><span>contrat.pdf</span><ol><li><span>Version</span> <span>Annexe2</span><button>Ouvrir</button></li></ol></li></ul>`,
      "button",
    );
    expect(element.locatorFacts(button, descriptionOf(button, false), false).around).toEqual([
      { tag: "li", role: null, by: "contains", text: "Version" },
    ]);
  });

  test("an option's text names its item without the mask, never with it", () => {
    const button = render(
      `<table><tr><td><div role="listbox"><span role="option">Genève centre</span></div><span role="option">Lausanne</span></td><td><button>Voir</button></td></tr></table>`,
      "button",
    );
    expect(element.locatorFacts(button, descriptionOf(button, false), false).around).toEqual([
      { tag: "tr", role: null, by: "contains", text: "Lausanne" },
    ]);
    expect(element.locatorFacts(button, descriptionOf(button, true), true).around).toEqual([]);
  });

  test("names a dialog by the title its aria-labelledby names, when the dialog holds it", () => {
    const inside = render(
      `<div role="dialog" aria-labelledby="t"><h2>Étape 2</h2><p id="t">Pièces jointes</p><button>Fermer</button></div>`,
      "button",
    );
    expect(element.locatorFacts(inside, descriptionOf(inside, false), false).around).toEqual([
      { tag: "div", role: "dialog", by: "holds", text: "Pièces jointes" },
    ]);
    const outside = render(
      `<p id="t">Pièces jointes</p><div role="dialog" aria-labelledby="t"><button>Fermer</button></div>`,
      "button",
    );
    expect(element.locatorFacts(outside, descriptionOf(outside, false), false).around).toEqual([]);
  });

  test("reads the label an aria-labelledby names outside the element, never its own value", () => {
    const select = render(
      `<label id="l">Canton</label><div role="combobox" aria-labelledby="l v"><span id="v">Valais</span></div>`,
      "[role=combobox]",
    );
    expect(element.locatorFacts(select, descriptionOf(select, false), false).labelledBy).toEqual({
      tag: "label",
      text: "Canton",
    });
    const unnamed = render(
      `<div role="combobox" aria-labelledby="v"><span id="v">Valais</span></div>`,
      "[role=combobox]",
    );
    expect(
      element.locatorFacts(unnamed, descriptionOf(unnamed, false), false).labelledBy,
    ).toBeNull();
  });

  test("passes over an empty heading for the scope of the next one up", () => {
    const button = render(
      "<section><h2>Adresse</h2><div><h3></h3><button>Ok</button></div></section>",
      "button",
    );
    expect(element.scopeOf(button, false)).toEqual({
      tag: "section",
      headingTag: "h2",
      headingText: "Adresse",
    });
  });

  test("says whether the element holds no other element", () => {
    for (const [html, leaf] of [
      ["<button>Ok</button>", true],
      ["<button><b>Ok</b></button>", false],
    ] as const) {
      const button = render(html, "button");
      expect(element.locatorFacts(button, descriptionOf(button, false), false).leaf).toBe(leaf);
    }
  });

  test("finds no scope without a heading among the near ancestors", () => {
    const button = render("<div><div><button>Ok</button></div></div>", "button");
    expect(element.scopeOf(button, false)).toBeNull();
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
    const target = element.targetOf(password, ONE, false);
    expect(JSON.stringify(target)).not.toContain("secret");
    expect(target.description.openingTag).toBe(`<input type="password" value="${element.MASK}">`);
  });

  test("gives a select its chosen text and a checkbox no value", () => {
    const select = renderAs(
      '<select><option value="1">Valais</option><option value="2">Genève</option></select>',
      "select",
      HTMLSelectElement,
    );
    select.value = "2";
    expect(element.valueOf(select, false)).toBe("Genève");
    expect(element.valueOf(render('<input type="checkbox">', "input"), false)).toBeNull();
  });

  test("gives an editable element's root its text, a line per paragraph, and a part of it no value", () => {
    const editor =
      '<div id="root" contenteditable="true"><p>Première ligne</p><p><br></p><p id="part">Seconde <b>ligne</b></p></div>';
    expect(element.valueOf(render(editor, "#root"), false)).toBe("Première ligne\nSeconde ligne");
    expect(element.valueOf(render(editor, "#root"), true)).toBe(element.MASK);
    expect(element.valueOf(render(editor, "#part"), false)).toBeNull();
    expect(
      element.valueOf(render('<div contenteditable="false">Lu</div>', "div"), false),
    ).toBeNull();
  });
});

/** The target of `one` with every XPath candidate, ranked or not, as one text. */
function everything(one: Element, maskValues: boolean): string {
  return JSON.stringify([
    element.targetOf(one, ONE, maskValues),
    xpathCandidates(element.locatorFacts(one, descriptionOf(one, maskValues), maskValues)),
  ]);
}

describe("echoes of a typed value", () => {
  // As Angular renders a form in development mode: each bound directive input mirrored as `ng-reflect-*`, the value
  // cut to 30 characters, on the field and on the host of a component that wraps one.
  const LOGIN = `<form><h2>Connexion</h2>
    <mat-form-field><label for="user">Utilisateur</label><input id="user" name="user" ng-reflect-name="user" ng-reflect-model="agent.dupont"></mat-form-field>
    <mat-form-field><label for="pwd">Mot de passe</label><input id="pwd" type="password" name="pwd" ng-reflect-name="pwd" ng-reflect-type="password" ng-reflect-model="Hunter2-SECRET-abcdefghijklmno" value="Hunter2-SECRET-abcdefghijklmnop"></mat-form-field>
    <app-pin ng-reflect-model="PIN-4711" data-testid="pin"><input type="Password" aria-label="Code"></app-pin>
    <mat-slider><input type="range" ng-reflect-model="42" aria-valuetext="42 %" aria-label="Part"></mat-slider>
    <textarea aria-label="Remarque">Remarque saisie</textarea>
    <table><tr><td id="cell">Note <textarea aria-label="Note">Note saisie</textarea></td></tr></table>
    <button type="submit">Se connecter</button></form>`;
  const SECRETS = ["Hunter2", "PIN-4711"];
  const TYPED = ["agent.dupont", "42", "Remarque saisie", "Note saisie"];

  test("what repeats a password stays out of every target, whatever the mask", () => {
    for (const selector of ["#user", "#pwd", "app-pin", "app-pin input", "button", "form"]) {
      for (const maskValues of [false, true]) {
        const shown = everything(render(LOGIN, selector), maskValues);
        expect([selector, maskValues, SECRETS.filter((secret) => shown.includes(secret))]).toEqual([
          selector,
          maskValues,
          [],
        ]);
      }
    }
  });

  test("the echo keeps its name, masked, beside the bindings that name the field", () => {
    const target = element.targetOf(render(LOGIN, "#pwd"), ONE, false);
    expect(target.description.openingTag).toBe(
      `<input id="pwd" type="password" name="pwd" ng-reflect-name="pwd" ng-reflect-type="password" ng-reflect-model="${element.MASK}" value="${element.MASK}">`,
    );
    expect(element.contextBlock(render(LOGIN, "app-pin input"), false).html).toContain(
      `<app-pin ng-reflect-model="${element.MASK}" data-testid="pin">`,
    );
  });

  test("with the mask, no typed value is left: attributes, text area, block, locators and state", () => {
    for (const selector of ["#user", "mat-slider input", "textarea", "#cell", "button"]) {
      const shown = everything(render(LOGIN, selector), true);
      expect([selector, TYPED.filter((typed) => shown.includes(typed))]).toEqual([selector, []]);
    }
    const area = element.targetOf(render(LOGIN, "textarea"), ONE, true);
    expect([area.description.text, area.state.text]).toEqual([element.MASK, element.MASK]);
    expect(element.contextBlock(render(LOGIN, "button"), true).html).toContain(
      `<input type="range" ng-reflect-model="${element.MASK}" aria-valuetext="${element.MASK}" aria-label="Part">`,
    );
  });

  test("without the mask, a field other than a password keeps its echoes", () => {
    const block = element.contextBlock(render(LOGIN, "button"), false).html;
    expect(TYPED.filter((typed) => !block.includes(typed))).toEqual([]);
    expect(element.targetOf(render(LOGIN, "#user"), ONE, false).description.openingTag).toBe(
      '<input id="user" name="user" ng-reflect-name="user" ng-reflect-model="agent.dupont">',
    );
  });

  test("with the mask, a value the application states is kept: an option's, a radio button's, a button's", () => {
    const CHOICES = `<form><select id="canton"><option value="VS">Valais</option><option value="GE">Genève</option></select>
      <label><input type="radio" name="statut" value="employe"> Employé</label>
      <input type="checkbox" name="cgu" value="oui">
      <input type="submit" value="Envoyer"><button name="action" value="save">Enregistrer</button>
      <mat-option value="FR">Fribourg</mat-option>
      <input name="ville" value="Lausanne"><input type="hidden" name="choix" value="Juriste"></form>`;
    const block = element.contextBlock(render(CHOICES, "select"), true).html;
    for (const kept of [
      '<option value="VS">',
      '<input type="radio" name="statut" value="employe">',
      '<input type="checkbox" name="cgu" value="oui">',
      '<input type="submit" value="Envoyer">',
      '<button name="action" value="save">',
      '<mat-option value="FR">',
      `<input name="ville" value="${element.MASK}">`,
      `<input type="hidden" name="choix" value="${element.MASK}">`,
    ]) {
      expect(block).toContain(kept);
    }
    expect(descriptionOf(render(CHOICES, "[type=radio]"), true).openingTag).toBe(
      '<input type="radio" name="statut" value="employe">',
    );
    expect(descriptionOf(render(CHOICES, "[name=ville]"), true).openingTag).toBe(
      `<input name="ville" value="${element.MASK}">`,
    );
  });

  test("a password field the page shows as text stays a password field, whatever the mask", () => {
    for (const maskValues of [false, true]) {
      const password = renderAs(LOGIN, "#pwd", HTMLInputElement);
      password.value = "Hunter2-SECRET-abcdefghijklmnop";
      // What `src/recorder/content.ts` does when a "show password" button changes the field's type.
      rememberPassword(password);
      password.setAttribute("type", "text");
      const shown = [password, ...document.querySelectorAll("#user, button, form")]
        .map((one) => everything(one, maskValues))
        .join("");
      expect([maskValues, SECRETS.filter((secret) => shown.includes(secret))]).toEqual([
        maskValues,
        [],
      ]);
      expect(element.valueOf(password, maskValues)).toBe(element.MASK);
      expect(descriptionOf(password, maskValues).openingTag).toBe(
        `<input id="pwd" type="text" name="pwd" ng-reflect-name="pwd" ng-reflect-type="password" ng-reflect-model="${element.MASK}" value="${element.MASK}">`,
      );
    }
  });

  test("a text field the page asks the browser to fill with the current password is one", () => {
    const stated = renderAs(
      '<input autocomplete="section-login Current-Password" value="Hunter2">',
      "input",
      HTMLInputElement,
    );
    expect(element.valueOf(stated, false)).toBe(element.MASK);
    expect(everything(stated, false)).not.toContain("Hunter2");
    // `new-password` is what pages put on an ordinary field to keep the browser from filling it.
    const unfilled = renderAs(
      '<input autocomplete="new-password" value="Lausanne">',
      "input",
      HTMLInputElement,
    );
    expect(element.valueOf(unfilled, false)).toBe("Lausanne");
    expect(descriptionOf(unfilled, false).openingTag).toBe(
      '<input autocomplete="new-password" value="Lausanne">',
    );
  });

  test("a password in an open shadow root masks what its host repeats", () => {
    const host = render(
      '<form><app-secret ng-reflect-model="PIN-4711" value="PIN-4711"></app-secret><button>Valider</button></form>',
      "app-secret",
    );
    host.attachShadow({ mode: "open" }).innerHTML = '<label>Code <input type="password"></label>';
    expect(descriptionOf(host, false).openingTag).toBe(
      `<app-secret ng-reflect-model="${element.MASK}" value="${element.MASK}">`,
    );
    for (const selector of ["app-secret", "button", "form"]) {
      const one = document.querySelector(selector);
      expect([selector, one !== null && everything(one, false).includes("PIN-4711")]).toEqual([
        selector,
        false,
      ]);
    }
  });

  // A rich text editor: an editable element, its text typed, a part of it that is not.
  const EDITOR = `<section><h2>Dossier</h2><table><tr><td id="cell">
      <div id="editor" contenteditable="true" role="textbox" aria-label="Remarque"><p>Texte saisi</p><ul><li id="item"><b>Point</b> saisi</li></ul></div>
    </td></tr></table><p contenteditable="false">Lecture seule</p><div id="empty" contenteditable> </div><button>Enregistrer</button></section>`;
  const EDITED = ["Texte", "Point", "saisi"];

  test("with the mask, the text typed in an editable element is left nowhere", () => {
    for (const selector of [
      "#editor",
      "#cell",
      "#item",
      "#item b",
      "#editor p",
      "button",
      "section",
    ]) {
      const shown = everything(render(EDITOR, selector), true);
      expect([selector, EDITED.filter((typed) => shown.includes(typed))]).toEqual([selector, []]);
    }
    const editor = element.targetOf(render(EDITOR, "#editor"), ONE, true);
    expect([editor.description.text, editor.state.text]).toEqual([element.MASK, element.MASK]);
    const empty = element.targetOf(render(EDITOR, "#empty"), ONE, true);
    expect([empty.description.text, empty.state.text]).toEqual(["", ""]);
    const item = element.targetOf(render(EDITOR, "#item"), ONE, true);
    expect(item.block.html).toContain(
      `<p>${element.MASK}</p><ul><li id="item" data-stepcapture-target=""><b>${element.MASK}</b>${element.MASK}</li></ul>`,
    );
    expect(item.block.html).toContain('<p contenteditable="false">Lecture seule</p>');
    expect(JSON.stringify(item.context)).toContain(element.MASK);
  });

  test("without the mask, an editable element reads as the text it is", () => {
    const shown = everything(render(EDITOR, "#item"), false);
    expect(EDITED.filter((typed) => !shown.includes(typed))).toEqual([]);
    expect(element.targetOf(render(EDITOR, "#editor"), ONE, false).state.text).toBe(
      "Texte saisiPoint saisi",
    );
  });
});

describe("cleanedHtml and contextBlock", () => {
  test("drops scripts, styles, handlers and SVG drawing, masks password values", () => {
    const form = render(
      `<form><script>alert(1)</script><style>p{}</style><input type="password" value="pw" style="color:red" onclick="x()"><svg><path d="M0 0"/></svg></form>`,
      "form",
    );
    const html = element.cleanedHtml(form, null, false);
    expect(html).toBe(`<form><input type="password" value="${element.MASK}"><svg></svg></form>`);
  });

  test("leaves out the widget the recorder draws in the page", () => {
    const body = render(`<div><p>Texte</p><stepcapture-widget></stepcapture-widget></div>`, "div");
    expect(element.cleanedHtml(body, null, false)).toBe("<div><p>Texte</p></div>");
  });

  test("marks the target and widens to the largest ancestor under the limit", () => {
    const button = render(
      `<main><section><h2>Adresse</h2><label>Rue <input name="rue"></label><button type="submit">Enregistrer</button></section><p>${"x".repeat(3000)}</p></main>`,
      "button",
    );
    const block = element.contextBlock(button, false);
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
    expect(descriptionOf(input, false).openingTag).toBe('<input name="rue" data-testid="rue">');
    expect(element.contextBlock(input, false).html).toBe(
      '<p><input name="rue" data-testid="rue" data-stepcapture-target=""></p>',
    );
  });

  test("cuts an element that alone exceeds the limit", () => {
    const paragraph = render(`<p>${"y".repeat(element.BLOCK_LIMIT * 2)}</p>`, "p");
    expect(element.contextBlock(paragraph, false).html.length).toBe(element.BLOCK_LIMIT + 1);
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

// As intl-tel-input renders its country list: each option carries its country's code and dial code, a flag named by
// its code, an image whose `alt` names the country; the field that shows the choice carries the chosen flag's class
// and names the option it shows by its id.
const COUNTRY = (code: string, dial: string, name: string, flag: string): string =>
  `<li role="option" id="iti-0__item-${code}" class="iti__country iti__standard" aria-selected="false" data-country-code="${code}" data-dial-code="${dial}"><div class="iti__flag-box"><div class="iti__flag iti__${code}"></div></div><img alt="${flag}" src="/flags/${code}.png" class="iti__img"><span class="iti__country-name">${name}</span> <span class="iti__dial-code">+${dial}</span></li>`;

// Last in the file: the values these tests remember stay in the page's memory, as a recording's do.
describe("a choice in a select built from other elements, with the mask", () => {
  // As intl-tel-input renders its country list (`COUNTRY`); a language picker built from links, MUI's options numbered by
  // place, and options named by a code.
  const PICKERS = `<main><h2>Coordonnées</h2>
    <div class="iti"><div role="combobox" id="cb" aria-controls="countries" aria-activedescendant="iti-0__item-ch" data-country="ch" aria-label="Pays" tabindex="0"><div class="iti__flag iti__ch"></div></div>
    <ul role="listbox" id="countries" aria-label="Liste des pays">${COUNTRY("de", "49", "Allemagne", "Drapeau allemand")}${COUNTRY("ch", "41", "Suisse", "Drapeau suisse")}${COUNTRY("fr", "33", "France", "Drapeau français")}</ul></div>
    <div role="listbox" id="langs" aria-label="Langue"><a role="option" href="/lang/it" class="lang">Italiano</a><a role="option" href="/lang/rm" class="lang">Rumantsch</a></div>
    <ul role="listbox" id="ages"><li role="option" id="ages-option-0" class="MuiMenuItem-root" data-value="10">Ten</li><li role="option" id="ages-option-1" class="MuiMenuItem-root" data-value="20">Twenty</li><li role="option" id="ages-option-2" class="MuiMenuItem-root" data-value="30">Thirty</li></ul>
    <div role="listbox" id="codes" aria-label="Indicatif"><span role="option" aria-label="CH">🇨🇭</span><span role="option" aria-label="FR">🇫🇷</span></div>
    <ul role="listbox" id="floors"><li role="option" data-value="11">Étage 11</li><li role="option" data-value="12">Étage 12</li><li role="option" data-value="13">Étage 13</li></ul>
    <div role="listbox" id="years"><div role="option" id="year-1987">Année 1987</div><div role="option" id="year-1988">Année 1988</div><div role="option" id="year-1989">Année 1989</div></div>
    <div role="listbox" id="airports"><div class="wrap" data-airport="PANDOR"><div role="option">Pandor Field</div></div><div class="wrap" data-airport="KELSO"><div role="option">Kelso Strip</div></div></div>
    <ul role="listbox" id="found"><li role="option" data-country-code="lt" class="match">Lituanie</li></ul></main>`;
  // What names a country or a language, and their numbers, whole or in an XPath.
  const NAMING = [
    "Suisse",
    "France",
    "Allemagne",
    "Drapeau",
    "item-ch",
    "item-fr",
    "item-de",
    "iti__ch",
    "iti__fr",
    "iti__de",
    "/flags/",
    "41",
    "33",
    "49",
    "'ch'",
    '"ch"',
    "/lang/",
    "Rumantsch",
    "Italiano",
    "Twenty",
    '"20"',
    "'20'",
    '"CH"',
    "'CH'",
    "🇨🇭",
    "Étage",
    "11",
    "12",
    "13",
    "198",
    "Année",
    "PANDOR",
    "KELSO",
    "Pandor",
    "Kelso",
    "Lituanie",
    '"lt"',
    "'lt'",
  ];
  const leaks = (target: unknown): string[] => {
    // The quotes of an attribute, unescaped: `"ch"` as the opening tag writes it.
    const shown = JSON.stringify(target).replaceAll(String.raw`\"`, '"');
    return NAMING.filter((one) => shown.includes(one));
  };

  test("an option's codes, flag, image, link and number name it nowhere: tag, name, block, context, locators", () => {
    document.body.innerHTML = PICKERS;
    const chosen = [
      document.querySelector("#iti-0__item-ch .iti__country-name"),
      document.querySelector("#iti-0__item-ch"),
      document.querySelector("#iti-0__item-ch img"),
      document.querySelector("[href='/lang/rm']"),
      document.querySelector("#ages-option-1"),
      document.querySelector("[aria-label='CH']"),
      document.querySelector("#floors [data-value='12']"),
      document.querySelector("#year-1988"),
      document.querySelector("[data-airport='PANDOR'] [role=option]"),
      document.querySelector("#found [role=option]"),
    ].filter((one): one is Element => one !== null);
    for (const one of chosen) {
      rememberChoice(one.closest("[role=option]") ?? one);
    }
    expect(chosen).toHaveLength(10);
    for (const one of chosen) {
      const target = element.targetOf(one, ONE, true);
      expect([one.outerHTML.slice(0, 40), leaks(target)]).toEqual([one.outerHTML.slice(0, 40), []]);
    }
    const option = element.targetOf(chosen[1] as Element, ONE, true);
    expect(option.description.openingTag).toBe(
      '<li role="option" id="••••" class="iti__country iti__standard" aria-selected="false" data-country-code="••••" data-dial-code="••••">',
    );
    expect(option.description.name).toBe("••••");
    // What wraps an option alone is masked as the option is, but for what every option's wrapper carries.
    const airport = element.targetOf(chosen[8] as Element, ONE, true);
    expect(airport.block.html).toContain('<div class="wrap" data-airport="••••">');
    // The place of an option stays: its rank, and an id or a class that every option carries but for its number.
    const age = element.targetOf(chosen[4] as Element, ONE, true);
    expect(age.description.openingTag).toBe(
      '<li role="option" id="ages-option-1" class="MuiMenuItem-root" data-value="••••">',
    );
    expect(age.xpaths[0]?.xpath).toBe("//li[@id='ages-option-1']");
  });

  test("the field that shows the choice: its flag's class, the option it names", () => {
    document.body.innerHTML = PICKERS;
    const field = document.querySelector("#cb");
    if (field === null) {
      throw new Error("No field");
    }
    const target = element.targetOf(field, ONE, true);
    expect(target.description.openingTag).toContain('aria-activedescendant="••••"');
    expect(target.block.html).toContain('<div class="iti__flag ••••">');
    expect(leaks(target)).toEqual([]);
    // An option the tester has not chosen yet, the one a key moved to, is named by its id no more than the chosen one.
    field.setAttribute("aria-activedescendant", "iti-0__item-fr");
    expect(element.targetOf(field, ONE, true).description.openingTag).toContain(
      'aria-activedescendant="••••"',
    );
  });

  test("a part of an option too long for the block is still read as a part of the option", () => {
    const long = '<span class="part">détail</span>'.repeat(150);
    document.body.innerHTML = `<ul role="listbox"><li role="option"><img alt="CH" src="/f/ch.png"> ${long}</li><li role="option"><img alt="FR" src="/f/fr.png"> ${long}</li></ul>`;
    const image = document.querySelector("img");
    if (image === null) {
      throw new Error("No image");
    }
    const target = element.targetOf(image, ONE, true);
    expect(target.block.html).toBe('<img alt="••••" src="••••" data-stepcapture-target="">');
    expect(target.description.name).toBe("••••");
  });

  test("an attribute value the mask hid in the option chosen is masked where the page writes it as text", () => {
    document.body.innerHTML = `<ul role="listbox"><li role="option" data-value="niveau-haut">Haut</li><li role="option" data-value="niveau-bas">Bas</li></ul><p id="code">Code niveau-haut</p>`;
    const option = document.querySelector("li");
    const code = document.querySelector("#code");
    if (option === null || code === null) {
      throw new Error("No option");
    }
    rememberChoice(option);
    expect(element.targetOf(code, ONE, true).state.text).toBe("Code ••••");
  });

  test("with no listbox, the list is the nearest element that holds another option: what wraps the option alone is masked", () => {
    document.body.innerHTML = `<main><div class="menu" id="menu"><div class="slot" data-airport="QOVRAN"><div role="option">Qovran Field</div></div><div class="slot" data-airport="TELMIK"><div role="option">Telmik Field</div></div></div><p id="after">Gate QOVRAN</p></main>`;
    const option = document.querySelector("[data-airport='QOVRAN'] [role=option]");
    if (option === null) {
      throw new Error("No option");
    }
    rememberChoice(option);
    const target = element.targetOf(option, ONE, true);
    expect(target.block.html).toContain(
      '<div class="slot" data-airport="••••"><div role="option" data-stepcapture-target="">••••</div></div>',
    );
    expect(target.block.html).toContain(
      '<div class="slot" data-airport="••••"><div role="option">••••</div></div>',
    );
    expect(target.block.html).toContain('<div class="menu" id="menu">');
    expect(JSON.stringify(target)).not.toMatch(/QOVRAN|TELMIK|Qovran|Telmik/u);
    // The wrapper's code is remembered as the option's own attributes are.
    const after = document.querySelector("#after");
    expect(after === null ? "" : element.targetOf(after, ONE, true).state.text).toBe("Gate ••••");
    // An option alone, with no other option on the page, is its own list: its wrapper is the page's.
    document.body.innerHTML = `<div class="slot" data-airport="ZEPHOR"><div role="option">Zephor Field</div></div>`;
    const alone = document.querySelector("[role=option]");
    expect(alone === null ? "" : element.targetOf(alone, ONE, true).block.html).toBe(
      '<div class="slot" data-airport="ZEPHOR"><div role="option" data-stepcapture-target="">••••</div></div>',
    );
  });

  test("what labels or describes an option outside the list is masked as the option is, the neighbours' too", () => {
    document.body.innerHTML = `<section><div role="listbox"><div role="option" id="o-1" aria-describedby="desc-hxq hint">Hexaquill</div><div role="option" id="o-2" aria-describedby="desc-bmv hint">Bramvale</div><div role="option" id="o-3" aria-labelledby="lab-trq" aria-describedby="hint">Torquay</div></div><span id="desc-hxq" class="sr" hidden>About Hexaquill</span><span id="desc-bmv" class="sr" hidden>About <b>Bramvale</b></span><span id="lab-trq" hidden>Port of Torquay</span><span id="hint" hidden>Press Enter to choose</span></section>`;
    const option = document.querySelector("#o-1");
    if (option === null) {
      throw new Error("No option");
    }
    rememberChoice(option);
    const target = element.targetOf(option, ONE, true);
    expect(target.block.html).toContain(
      '<span id="••••" class="••••" hidden="">••••</span><span id="••••" class="••••" hidden="">••••<b>••••</b></span><span id="••••" hidden="">••••</span>',
    );
    // A hint every option names says nothing of one of them.
    expect(target.block.html).toContain('<span id="hint" hidden="">Press Enter to choose</span>');
    expect(JSON.stringify(target)).not.toMatch(/Hexaquill|Bramvale|Torquay|hxq|bmv|trq/u);
    // The description itself, clicked or read, says nothing of its option.
    const neighbour = document.querySelector("#desc-bmv b");
    const described = neighbour === null ? null : element.targetOf(neighbour, ONE, true);
    expect(JSON.stringify(described)).not.toMatch(/Bramvale|bmv/u);
    const section = document.querySelector("section");
    expect(section === null ? "" : element.targetOf(section, ONE, true).state.text).not.toMatch(
      /Bramvale|Torquay/u,
    );
    // Without the mask, it reads as the page wrote it.
    expect(element.targetOf(option, ONE, false).block.html).toContain(
      '<span id="desc-bmv" class="sr" hidden="">About <b>Bramvale</b></span>',
    );
  });

  test("what describes an option inside its list, beside the options, is masked as the option is", () => {
    document.body.innerHTML = `<div role="listbox"><span id="d-arc" hidden>Sur la côte</span><div role="option" id="arc" aria-describedby="d-arc">Arcadia</div><div role="option" aria-describedby="d-bel">Belmont</div><span id="d-bel" hidden>Dans les <b>terres</b></span></div>`;
    const option = document.querySelector("#arc");
    const neighbour = document.querySelector("#d-bel");
    if (option === null || neighbour === null) {
      throw new Error("No option");
    }
    rememberChoice(option);
    expect(JSON.stringify(element.targetOf(neighbour, ONE, true))).not.toMatch(/terres/u);
    expect(JSON.stringify(element.targetOf(neighbour, ONE, false))).toMatch(/terres/u);
    // Clicked, even on a part of it, it is a choice of its option: what it says is masked where the page repeats it.
    rememberChoice(neighbour.querySelector("b") ?? neighbour);
    expect(hidingRepeats(true, () => withoutRepeats("Région : Dans les terres"))).toBe(
      "Région : ••••",
    );
  });

  test("in a shadow root, what describes an option is masked as the option is", () => {
    document.body.innerHTML = `<div id="host"></div>`;
    const root = document.querySelector("#host")?.attachShadow({ mode: "open" });
    if (root === undefined) {
      throw new Error("No host");
    }
    root.innerHTML = `<div role="listbox"><div role="option" id="s-1" aria-describedby="s-d1">Odessa</div><div role="option" id="s-2" aria-describedby="s-d2">Riga</div></div><p id="s-d2">Port de la Baltique</p>`;
    const option = root.querySelector("#s-1");
    const neighbour = root.querySelector("#s-d2");
    if (option === null || neighbour === null) {
      throw new Error("No option");
    }
    rememberChoice(option);
    expect(JSON.stringify(element.targetOf(neighbour, ONE, true))).not.toMatch(/Baltique/u);
  });

  test("each text in an option chosen is remembered on its own", () => {
    const option = render(
      `<ul role="listbox"><li role="option" id="nr"><span>Norvège</span> <span>+47</span></li><li role="option"><span>Danemark</span> <span>+45</span></li></ul>`,
      "#nr",
    );
    rememberChoice(option);
    expect(hidingRepeats(true, () => withoutRepeats("Pays : Norvège"))).toBe("Pays : ••••");
  });

  test("an option alone in its list masks nothing around the list, whatever other option the page holds", () => {
    document.body.innerHTML = `<section id="sec-a"><h2>Recherche</h2><div class="field" id="field-a"><input id="qa" role="combobox" aria-controls="lb-a"><div role="listbox" id="lb-a" class="panel-a"><div role="option" id="opt-a1" data-code="QXRM">Quillotine</div></div></div></section>
      <section id="sec-b"><div role="listbox" id="lb-b"><div role="option" id="ob1">Alpha</div><div role="option" id="ob2">Bravo</div></div></section>
      <section id="sec-f"><h2 id="lbl-f">Pays de livraison</h2><div id="wrap-f" class="solo"><div role="option" id="of1" aria-labelledby="lbl-f">Liechtenstein</div></div><button id="after-f">Continuer vers le paiement</button></section>`;
    const inList = document.querySelector("#opt-a1");
    const alone = document.querySelector("#of1");
    const after = document.querySelector("#after-f");
    if (inList === null || alone === null || after === null) {
      throw new Error("No option");
    }
    rememberChoice(inList);
    const chosen = element.targetOf(inList, ONE, true);
    expect(chosen.block.html).toContain('<div class="field" id="field-a">');
    expect(chosen.block.html).toContain('<div role="listbox" id="lb-a" class="panel-a">');
    // Scoped by what is around the list, as without another option in the page, not by the absolute path alone.
    expect(chosen.xpaths[0]?.xpath).toBe("//section[./h2[normalize-space()='Recherche']]//div");
    expect(JSON.stringify(chosen)).not.toMatch(/Quillotine|QXRM/u);
    rememberChoice(alone);
    const next = element.targetOf(after, ONE, true);
    expect(next.description.name).toBe("Continuer vers le paiement");
    expect(next.block.html).toContain('">Pays de livraison</h2>');
    expect(next.block.html).toContain('<div id="wrap-f" class="solo">');
    expect(next.xpaths[0]?.xpath).toBe("//button[@id='after-f']");
    expect(JSON.stringify(next)).not.toMatch(/Liechtenstein/u);
  });

  test("an option far below any other is alone in its list: the plain elements around it are the page's", () => {
    const deep = "<div>".repeat(7);
    document.body.innerHTML = `<div id="far" data-zone="ZONE-NORD">${deep}<div role="option" id="of">Vexmoor</div>${"</div>".repeat(7)}</div><div class="menu"><div role="option">Alpha</div><div role="option">Bravo</div></div>`;
    const option = document.querySelector("#of");
    const far = document.querySelector("#far");
    if (option === null || far === null) {
      throw new Error("No option");
    }
    expect(element.targetOf(far, ONE, true).description.openingTag).toBe(
      '<div id="far" data-zone="ZONE-NORD">',
    );
  });

  test("an option alone in a listbox beside another listbox is alone in its list", () => {
    document.body.innerHTML = `<div id="pair" data-pair="PAIRE-7"><div role="listbox" id="one" data-kind="KIND-UN"><div role="option">Zorvane</div></div><div role="listbox" id="two"><div role="option">Alpha</div><div role="option">Bravo</div></div></div>`;
    const list = document.querySelector("#one");
    if (list === null) {
      throw new Error("No list");
    }
    expect(element.targetOf(list, ONE, true).description.openingTag).toBe(
      '<div role="listbox" id="one" data-kind="KIND-UN">',
    );
  });

  test("a group of options names part of the choice: its heading and name scope nothing and are masked (#46)", () => {
    // As MUI groups an autocomplete's options, then as Select2 names a group, then a group headed by a heading.
    document.body.innerHTML = `<h2>Films</h2><ul role="listbox" id="films"><li class="MuiAutocomplete-group"><div class="MuiListSubheader-root">Quorvantes</div><ul class="MuiAutocomplete-groupUl"><li role="option" id="films-option-0" class="MuiAutocomplete-option">Quaxel</li><li role="option" id="films-option-1" class="MuiAutocomplete-option">Quimbre</li></ul></li><li class="MuiAutocomplete-group"><div class="MuiListSubheader-root">Brelandes</div><ul class="MuiAutocomplete-groupUl"><li role="option" id="films-option-2" class="MuiAutocomplete-option">Brask</li></ul></li></ul>
      <ul role="listbox" id="zones"><li role="group" aria-label="Zone Tharvique" data-group="THARV" data-i="1988"><strong>Zone Tharvique</strong><ul><li role="option" data-i="0">Tharvel</li><li role="option" data-i="1">Thormes</li></ul></li><li role="group" aria-label="Zone Ombrelle" data-group="OMBR" data-i="2047"><strong>Zone Ombrelle</strong><ul><li role="option" data-i="2">Ombrin</li><li role="option" data-i="3">Orvelle</li></ul></li></ul>
      <div role="listbox" id="ports"><div class="grp"><h3>Vexlandie</h3><div role="option">Vexport</div><div role="option">Vexhaven</div></div><div class="grp"><h3>Morlandie</h3><div role="option">Morport</div></div></div>
      <button id="after">Valider le choix</button>`;
    // A group's attribute shaped as the options' place, but not the group's own place, may be the value (a year).
    const groupNames =
      /Quorvantes|Brelandes|Tharvique|THARV|Ombrelle|OMBR|Vexlandie|Morlandie|1988|2047/u;
    for (const selector of ["#films-option-1", "#zones [role=option]", "#ports [role=option]"]) {
      const option = document.querySelector(selector);
      if (option === null) {
        throw new Error(`No ${selector}`);
      }
      rememberChoice(option);
      const target = element.targetOf(option, ONE, true);
      expect([selector, JSON.stringify(target).match(groupNames)?.[0] ?? null]).toEqual([
        selector,
        null,
      ]);
      // Without the mask, the group reads as the page wrote it, and scopes a candidate.
      expect(JSON.stringify(element.targetOf(option, ONE, false))).toMatch(groupNames);
    }
    // What every group carries stays, as what every option carries does.
    const films = document.querySelector("#films-option-1");
    expect(films === null ? "" : element.targetOf(films, ONE, true).block.html).toContain(
      '<li class="MuiAutocomplete-group"><div class="MuiListSubheader-root">••••</div><ul class="MuiAutocomplete-groupUl">',
    );
    // Without the mask, the group's heading is the heading the option is under, and scopes a candidate.
    const port = document.querySelector("#ports [role=option]");
    if (port === null) {
      throw new Error("No port");
    }
    expect(descriptionOf(port, false).heading).toBe("Vexlandie");
    expect(element.scopeOf(port, false)?.headingText).toBe("Vexlandie");
    expect(element.scopeOf(port, true)?.headingText).not.toBe("Vexlandie");
    const heading = document.querySelector("#ports h3");
    expect(heading === null ? "" : element.targetOf(heading, ONE, true).description.name).toBe(
      "••••",
    );
    // What follows the lists is the page's: its own name, under the page's heading, not a group's.
    const after = document.querySelector("#after");
    const next = after === null ? null : element.targetOf(after, ONE, true);
    expect(next?.description.name).toBe("Valider le choix");
    expect(next?.description.heading).toBe("Films");
    expect(next?.xpaths[0]?.xpath).toBe("//button[@id='after']");
  });

  test("what labels a chosen option outside it scopes none of its candidates", () => {
    document.body.innerHTML = `<div role="listbox"><div role="option" id="lo-1" aria-labelledby="lab-l1">Lorvanne</div><div role="option" id="lo-2" aria-labelledby="lab-l2">Kestrelle</div></div><span id="lab-l1" hidden>Quai numéro neuf</span><span id="lab-l2" hidden>Quai numéro dix</span>`;
    const option = document.querySelector("#lo-1");
    if (option === null) {
      throw new Error("No option");
    }
    rememberChoice(option);
    expect(JSON.stringify(element.targetOf(option, ONE, true))).not.toMatch(/Quai/u);
    expect(element.locatorFacts(option, descriptionOf(option, false), false).labelledBy).toEqual({
      tag: "span",
      text: "Quai numéro neuf",
    });
  });

  test("a panel that labels its whole list is the page's: only the options in it are masked (#67)", () => {
    document.body.innerHTML = `<section><h2>Plan</h2><div id="panel-n" class="card"><p>Choisissez votre formule ici</p><div class="plans"><div role="option" id="on1" aria-labelledby="panel-n">Premiumissime</div><div role="option" id="on2">Basiquement</div></div><span id="click-n">Aide sur les formules</span></div></section>`;
    const option = document.querySelector("#on1");
    const help = document.querySelector("#click-n");
    if (option === null || help === null) {
      throw new Error("No option");
    }
    rememberChoice(option);
    const chosen = element.targetOf(option, ONE, true);
    expect(JSON.stringify(chosen)).not.toMatch(/Premiumissime|Basiquement/u);
    const next = element.targetOf(help, ONE, true);
    expect(next.state.text).toBe("Aide sur les formules");
    expect(next.xpaths[0]?.xpath).toBe("//span[@id='click-n']");
    expect(next.block.html).toContain("<p>Choisissez votre formule ici</p>");
    expect(next.block.html).toContain('class="card"><p>Choisissez votre formule ici</p>');
    expect(JSON.stringify(next)).not.toMatch(/Premiumissime|Basiquement/u);
    // A card that holds its option alone, and labels it, is that option's: masked as it is.
    document.body.innerHTML = `<div class="plans"><div id="card-z" class="offer"><p>Offre Zénithale</p><div role="option" aria-labelledby="card-z">Choisir</div></div><div id="card-b" class="offer"><p>Offre Basale</p><div role="option" aria-labelledby="card-b">Choisir</div></div></div><span id="after-z">Suite</span>`;
    const card = document.querySelector("#card-z [role=option]");
    const after = document.querySelector("#after-z");
    if (card === null || after === null) {
      throw new Error("No card");
    }
    rememberChoice(card);
    expect(JSON.stringify(element.targetOf(card, ONE, true))).not.toMatch(/Zénith|Basale/u);
    expect(JSON.stringify(element.targetOf(after, ONE, true))).not.toMatch(/Zénith/u);
    // A card that holds its option with another list's options (a quantity) is the option's still.
    document.body.innerHTML = `<div class="plans"><div id="card-q" class="offer"><p>Offre Quintale</p><div role="listbox" aria-label="Quantité"><div role="option">1</div><div role="option">2</div></div><div role="option" aria-labelledby="card-q">Choisir</div></div><div id="card-r" class="offer"><p>Offre Rondale</p><div role="listbox" aria-label="Quantité"><div role="option">1</div><div role="option">2</div></div><div role="option" aria-labelledby="card-r">Choisir</div></div></div><span id="after-q">Suite</span>`;
    const quint = document.querySelector("[aria-labelledby='card-q']");
    const following = document.querySelector("#after-q");
    if (quint === null || following === null) {
      throw new Error("No card");
    }
    rememberChoice(quint);
    expect(JSON.stringify(element.targetOf(quint, ONE, true))).not.toMatch(/Quintale|Rondale/u);
    expect(JSON.stringify(element.targetOf(following, ONE, true))).not.toMatch(/Quintale/u);
  });

  test("an option labelled by its own card, which holds a heading, masks the card as its own (#97)", () => {
    document.body.innerHTML = `<h2>Montres</h2><div class="cards">
      <div id="card-1" class="card"><h3>Kelvarix Prestige</h3><p>Prix 249 CHF</p><div role="option" id="pick-1" aria-labelledby="card-1">Sélectionner</div></div>
      <div id="card-2" class="card"><h3>Dorvane Classic</h3><p>Prix 99 CHF</p><div role="option" id="pick-2" aria-labelledby="card-2">Sélectionner</div></div>
    </div><button id="next">Continuer</button>`;
    const option = document.querySelector("#pick-1");
    const next = document.querySelector("#next");
    if (option === null || next === null) {
      throw new Error("No card");
    }
    rememberChoice(option);
    const chosen = element.targetOf(option, ONE, true);
    expect(JSON.stringify(chosen)).not.toMatch(/Kelvarix|249|Dorvane|99 CHF/u);
    expect(chosen.description.heading).toBe("Montres");
    expect(chosen.context).toEqual([]);
    const after = element.targetOf(next, ONE, true);
    expect(after.description.name).toBe("Continuer");
    expect(after.description.heading).toBe("Montres");
    expect(after.xpaths[0]?.xpath).toBe("//button[@id='next']");
    expect(JSON.stringify(after)).not.toMatch(/Kelvarix|249|Dorvane/u);
    // Without the mask, the cards read as the page wrote them.
    expect(element.targetOf(option, ONE, false).description.heading).toBe("Kelvarix Prestige");
    // A section the option names, which holds a button beside it, is not its card: its heading stays.
    document.body.innerHTML = `<section id="sec-z"><h2>Livraison express</h2><div role="option" id="solo" aria-labelledby="sec-z">Oui</div><button id="go-z">Payer</button></section><div class="menu"><div role="option">Alpha</div><div role="option">Bravo</div></div>`;
    const solo = document.querySelector("#solo");
    const pay = document.querySelector("#go-z");
    if (solo === null || pay === null) {
      throw new Error("No section");
    }
    rememberChoice(solo);
    const paid = element.targetOf(pay, ONE, true);
    expect(paid.description.heading).toBe("Livraison express");
    expect(paid.block.html).toContain("Livraison express</h2>");
  });

  test("an option's own card is the ancestor it names, past a wrapper with an id of its own", () => {
    document.body.innerHTML = `<h2>Montres</h2><div class="cards">
      <div id="card-7" class="card"><h3>Ostrava Prime</h3><div id="actions-7"><div role="option" id="pick-7" aria-labelledby="card-7">Sélectionner</div></div></div>
      <div id="card-8" class="card"><h3>Valmor Sport</h3><div id="actions-8"><div role="option" id="pick-8" aria-labelledby="card-8">Sélectionner</div></div></div>
    </div>`;
    const option = document.querySelector("#pick-7");
    if (option === null) {
      throw new Error("No card");
    }
    rememberChoice(option);
    const chosen = element.targetOf(option, ONE, true);
    expect(JSON.stringify(chosen)).not.toMatch(/Ostrava|Valmor/u);
    expect(chosen.description.heading).toBe("Montres");
  });

  test("a list four levels above its option is its list: the option's wrapper is masked as its part (#68)", () => {
    document.body.innerHTML = `<div class="menu"><div class="slot" data-slot="SLOT-QXV"><div><div><div role="option">Quixvane</div></div></div></div><div class="slot" data-slot="SLOT-ORB"><div><div><div role="option">Orbelle</div></div></div></div></div>`;
    const option = document.querySelector("[data-slot='SLOT-QXV'] [role=option]");
    if (option === null) {
      throw new Error("No option");
    }
    rememberChoice(option);
    expect(JSON.stringify(element.targetOf(option, ONE, true))).not.toMatch(/QXV|ORB/u);
  });

  test("an element an option names, read inside a larger one, shows its text masked (#68)", () => {
    document.body.innerHTML = `<div role="listbox"><div role="option" aria-describedby="desc-q">Quellin</div><div role="option" aria-describedby="desc-o">Orvane</div></div><div id="notes" class="notes"><span id="desc-q">À propos de Quellin</span> et la suite</div>`;
    const notes = document.querySelector("#notes");
    expect(notes === null ? "" : element.targetOf(notes, ONE, true).state.text).toBe(
      "•••• et la suite",
    );
  });

  test("an option inside another, both alone, has no peers: what it names stays the page's (#68)", () => {
    document.body.innerHTML = `<div class="x"><div role="option" id="outer">Dehors<div><div role="option" id="inner" aria-describedby="note-i">Dedans</div></div></div></div><span id="note-i">Note lisible</span>`;
    const note = document.querySelector("#note-i");
    expect(note === null ? "" : element.targetOf(note, ONE, true).state.text).toBe("Note lisible");
  });

  test("an option holding a list of options is masked as an option, its own text and attributes", () => {
    document.body.innerHTML = `<div role="menu" id="menu-g"><div role="option" id="og1" data-x="SUB-ORANGE">Orange<div role="listbox" id="sub-g"><div role="option" id="og1a" data-x="SUB-SANGUINE">Sanguine</div><div role="option" id="og1b" data-x="SUB-NAVEL">Navel</div></div></div><div role="option" id="og2" data-x="SUB-POMME">Pomme</div></div>`;
    const inner = document.querySelector("#og1a");
    if (inner === null) {
      throw new Error("No option");
    }
    rememberChoice(inner);
    const target = element.targetOf(inner, ONE, true);
    expect(JSON.stringify(target)).not.toMatch(
      /ORANGE|Orange|SANGUINE|Sanguine|NAVEL|Navel|POMME|Pomme/u,
    );
  });

  test("without the mask, every attribute reads as the page wrote it", () => {
    document.body.innerHTML = PICKERS;
    const option = document.querySelector("#iti-0__item-ch .iti__country-name");
    if (option === null) {
      throw new Error("No option");
    }
    const target = element.targetOf(option, ONE, false);
    expect(target.block.html).toContain('data-country-code="ch"');
    expect(target.block.html).toContain('alt="Drapeau suisse"');
    expect(target.state.text).toBe("Suisse");
    const link = element.targetOf(
      document.querySelector("[href='/lang/rm']") ?? option,
      ONE,
      false,
    );
    expect(link.description.openingTag).toBe('<a role="option" href="/lang/rm" class="lang">');
    expect(link.xpaths.map(({ xpath }) => xpath)).toContain("//a[@href='/lang/rm']");
  });

  test("an anchor never shows a remembered value: the next one up names the scope", () => {
    rememberValue("Dossier-Marchand-88", false);
    const link = render(
      `<section id="dossiers"><div id="dossier-marchand-88"><a href="#">ouvrir</a></div></section>`,
      "a",
    );
    expect(
      element.targetOf(link, ONE, true).xpaths.every(({ xpath }) => !xpath.includes("88")),
    ).toBe(true);
    expect(hidingRepeats(true, () => anchors.anchorAbove(link, true))).toEqual({
      tag: "section",
      name: "id",
      value: "dossiers",
    });
    expect(hidingRepeats(false, () => anchors.anchorAbove(link, false))).toEqual({
      tag: "div",
      name: "id",
      value: "dossier-marchand-88",
    });
  });

  test("the text right after a box never shows a remembered value", () => {
    rememberValue("Clause-Secrete-12", false);
    document.body.innerHTML = `<form><input type="checkbox"> Clause-Secrete-12</form>`;
    const box = document.querySelector("input");
    if (box === null) {
      throw new Error("No box");
    }
    const xpaths = element.targetOf(box, ONE, true).xpaths.map(({ xpath }) => xpath);
    expect(xpaths.some((xpath) => xpath.includes("Clause"))).toBe(false);
    expect(hidingRepeats(true, () => anchors.textAfter(box, false))).toBe("••••");
  });
});

/** The option `selector` finds in a list holding `html`, chosen. */
const optionIn = (html: string, selector: string): Element => {
  const option = render(`<ul role="listbox">${html}</ul>`, selector);
  rememberChoice(option);
  return option;
};

describe("what the mask remembers of an option chosen", () => {
  test("a number the same in every option, or each option's place, says nothing of the option", () => {
    const option = optionIn(
      `<li role="option" id="menu-3-option-0">Ten</li><li role="option" id="menu-3-option-1">Twenty</li><li role="option" id="menu-3-option-2">Thirty</li>`,
      "#menu-3-option-1",
    );
    expect(shownEchoes(option, true)(["id", "menu-3-option-1"])).toBe("menu-3-option-1");
  });

  test("an option's class names that name it read as one mask beside the shared ones", () => {
    const option = optionIn(
      `<li role="option" class="pick pick-qa flag-qa">Qatar</li><li role="option" class="pick pick-om flag-om">Oman</li>`,
      ".pick-om",
    );
    expect(shownEchoes(option, true)(["class", "pick pick-om flag-om"])).toBe("pick ••••");
  });

  test("an option's text is remembered as a value, not a password", () => {
    optionIn(
      `<li role="option">Kirghizistan</li><li role="option">Tadjikistan</li>`,
      "li:last-child",
    );
    expect(hidingRepeats(false, () => withoutRepeats("Pays : Tadjikistan"))).toBe(
      "Pays : Tadjikistan",
    );
    expect(hidingRepeats(true, () => withoutRepeats("Pays : Tadjikistan"))).toBe("Pays : ••••");
  });

  test("neither its style, its handlers nor a single character are remembered as what names it", () => {
    optionIn(
      `<li role="option" style="color: teal" onclick="pick('teal')" data-key="t">Sarcelle</li><li role="option" style="color: plum" onclick="pick('plum')" data-key="p">Prune</li>`,
      "li:last-child",
    );
    const outside = render("<p>Couleur</p>", "p");
    const shown = shownEchoes(outside, true);
    expect(shown(["data-color", "color: plum"])).toBe("color: plum");
    expect(shown(["data-action", "pick('plum')"])).toBe("pick('plum')");
    expect(shown(["data-key", "p"])).toBe("p");
  });

  test("a state the page writes is never masked as a value an option chosen carries", () => {
    optionIn(
      `<li role="option" data-open="false">Fermé</li><li role="option" data-open="true">Ouvert</li>`,
      "li:last-child",
    );
    const outside = render("<button>Menu</button>", "button");
    const shown = shownEchoes(outside, true);
    expect(shown(["aria-expanded", "true"])).toBe("true");
    expect(shown(["data-open", "true"])).toBe("••••");
  });
});

/** `text` as a step shows it without the mask: the passwords alone hidden. */
const unmasked = (text: string): string => hidingRepeats(false, () => withoutRepeats(text));

describe("the values the mask hides", () => {
  afterAll(() => maskingAlso(() => new Map()));

  test("a value another frame remembers is hidden as that frame knows it, a password staying one", () => {
    rememberValue("Locale-claire-4411", false);
    rememberValue("Locale-secrete-4412", true);
    maskingAlso(
      () =>
        new Map([
          [looseKey("Locale-claire-4411"), false],
          [looseKey("Locale-secrete-4412"), false],
          [looseKey("Voisine-claire-4413"), false],
        ]),
    );
    expect(unmasked("Locale-claire-4411")).toBe("Locale-claire-4411");
    expect(unmasked("Locale-secrete-4412")).toBe("••••");
    expect(unmasked("Voisine-claire-4413")).toBe("Voisine-claire-4413");
    expect(hidingRepeats(true, () => withoutRepeats("Voisine-claire-4413"))).toBe("••••");
  });

  test("a value in one element is masked there alone, the text beside it kept", () => {
    rememberValue("Zq7-name-7707", false);
    const paragraph = render("<p><b>Zq7-name-7707</b> est connecté</p>", "p");
    hidingRepeats(true, () => maskRepeats(paragraph));
    expect(paragraph.innerHTML).toBe("<b>••••</b> est connecté");
  });

  test("a document in design mode makes its body editable, not each element in it", () => {
    const paragraph = render("<p>Texte</p>", "p");
    document.designMode = "on";
    try {
      expect([isEditable(document.body), isEditable(paragraph)]).toEqual([true, false]);
    } finally {
      document.designMode = "off";
    }
  });
});
