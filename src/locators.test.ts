import { describe, expect, test } from "bun:test";

import { isGeneratedId, rankXPaths, xpathCandidates, xpathLiteral } from "./locators.ts";
import type { LocatorFacts } from "./locators.ts";

const BASE: LocatorFacts = {
  tag: "input",
  attributes: [],
  role: "textbox",
  label: "",
  labelMode: null,
  labelledBy: null,
  text: "",
  leaf: true,
  scope: null,
  around: [],
  path: "/html/body/form/input[2]",
};

describe("xpathLiteral", () => {
  test("quotes with the kind of quote the text lacks", () => {
    expect(xpathLiteral("Nom")).toBe("'Nom'");
    expect(xpathLiteral("Date d'entrée")).toBe(`"Date d'entrée"`);
  });

  test("builds a concat when the text holds both kinds", () => {
    expect(xpathLiteral(`l'"x"`)).toBe(`concat('l', "'", '"x"')`);
  });
});

describe("isGeneratedId", () => {
  test.each(["mat-input-3", "ng-tns-c12-4", ":r1:", "field_12345", "a1b2c3d4-1234-5678"])(
    "%s is generated",
    (id) => {
      expect(isGeneratedId(id)).toBe(true);
    },
  );

  test.each(["username", "saveButton", "date-naissance"])("%s is stable", (id) => {
    expect(isGeneratedId(id)).toBe(false);
  });
});

describe("xpathCandidates", () => {
  test("orders test id, id, name, label, then the absolute path", () => {
    const candidates = xpathCandidates({
      ...BASE,
      attributes: [
        ["data-testid", "nom"],
        ["id", "nom"],
        ["name", "lastName"],
      ],
      label: "Nom",
      labelMode: "for",
    });
    expect(candidates.map(({ xpath }) => xpath)).toEqual([
      "//input[@data-testid='nom']",
      "//input[@id='nom']",
      "//input[@name='lastName']",
      "//input[@id=//label[normalize-space()='Nom']/@for]",
      "/html/body/form/input[2]",
    ]);
  });

  test("skips a generated id but still anchors on the label it is tied to", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      attributes: [["id", "mat-input-3"]],
      label: "Nom",
      labelMode: "for",
    }).map(({ xpath }) => xpath);
    expect(xpaths).not.toContain("//input[@id='mat-input-3']");
    expect(xpaths).toContain("//input[@id=//label[normalize-space()='Nom']/@for]");
  });

  test("anchors a wrapped control and a sibling label differently", () => {
    expect(xpathCandidates({ ...BASE, label: "Actif", labelMode: "wrapped" })[0]?.xpath).toBe(
      "//label[contains(normalize-space(), 'Actif')]//input",
    );
    expect(xpathCandidates({ ...BASE, label: "Actif", labelMode: "sibling" })[0]?.xpath).toBe(
      "//label[normalize-space()='Actif']/following::input[1]",
    );
  });

  test("names a button by its text, a role element by role and text", () => {
    expect(
      xpathCandidates({ ...BASE, tag: "button", role: "button", text: "Enregistrer" })[0]?.xpath,
    ).toBe("//button[normalize-space()='Enregistrer']");
    expect(
      xpathCandidates({
        ...BASE,
        tag: "div",
        role: "option",
        text: "Genève",
        attributes: [["role", "option"]],
      })[0]?.xpath,
    ).toBe("//*[@role='option'][normalize-space()='Genève']");
  });

  test("names a leaf element by its text, such as a message the tester checks", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      tag: "div",
      role: "status",
      text: "Employé créé",
      attributes: [["role", "status"]],
    });
    expect(xpaths[0]?.xpath).toBe("//*[@role='status'][normalize-space()='Employé créé']");
    expect(
      xpathCandidates({ ...BASE, tag: "div", role: "", text: "Employé créé", leaf: false }).map(
        ({ basis }) => basis,
      ),
    ).toEqual(["path"]);
  });

  test("does not name a text field by its content", () => {
    const xpaths = xpathCandidates({ ...BASE, text: "Some typed text" }).map(({ xpath }) => xpath);
    expect(xpaths).toEqual(["/html/body/form/input[2]"]);
  });
});

describe("xpathCandidates under a heading", () => {
  test("scopes the candidates under the nearest heading, with the type as a base", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      tag: "button",
      role: "button",
      text: "Save",
      attributes: [["type", "submit"]],
      scope: { tag: "div", headingTag: "h6", headingText: "Personal Details" },
    }).map(({ xpath }) => xpath);
    expect(xpaths).toContain(
      "//div[./h6[normalize-space()='Personal Details']]//button[@type='submit']",
    );
    expect(xpaths).toContain(
      "//div[./h6[normalize-space()='Personal Details']]//button[normalize-space()='Save']",
    );
  });

  test("scopes them again under the list item's text and the dialog's title", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      tag: "button",
      role: "button",
      text: "Supprimer",
      around: [
        { tag: "li", role: null, by: "contains", text: "contrat.pdf" },
        { tag: "mat-dialog-container", role: "dialog", by: "holds", text: "Pièces jointes" },
        { tag: "div", role: "alertdialog", by: "aria-label", text: "Confirmer" },
      ],
    }).map(({ xpath }) => xpath);
    expect(xpaths).toContain(
      "//li[contains(normalize-space(), 'contrat.pdf')]//button[normalize-space()='Supprimer']",
    );
    expect(xpaths).toContain(
      "//*[@role='dialog'][.//*[normalize-space()='Pièces jointes']]//button[normalize-space()='Supprimer']",
    );
    expect(xpaths).toContain(
      "//*[@role='alertdialog'][@aria-label='Confirmer']//button[normalize-space()='Supprimer']",
    );
  });
});

describe("xpathCandidates through aria-labelledby", () => {
  test("finds a combobox by the text of the element its aria-labelledby names", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      tag: "mat-select",
      role: "combobox",
      attributes: [["aria-labelledby", "mat-mdc-form-field-label-2 mat-select-value-3"]],
      labelledBy: { tag: "label", text: "Canton" },
    });
    expect(xpaths[0]).toEqual({
      xpath:
        "//mat-select[contains(concat(' ', normalize-space(@aria-labelledby), ' '), concat(' ', //label[@id][normalize-space()='Canton']/@id, ' '))]",
      basis: "label",
    });
  });

  test("prefers a native label to aria-labelledby", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      label: "Nom",
      labelMode: "wrapped",
      labelledBy: { tag: "label", text: "Nom" },
    }).filter(({ basis }) => basis === "label");
    expect(xpaths).toEqual([
      { xpath: "//label[contains(normalize-space(), 'Nom')]//input", basis: "label" },
    ]);
  });
});

describe("rankXPaths", () => {
  const candidates = xpathCandidates({
    ...BASE,
    tag: "button",
    role: "button",
    text: "Save",
    attributes: [["type", "submit"]],
    scope: { tag: "div", headingTag: "h6", headingText: "Personal Details" },
  });

  test("keeps the unique candidates, in order, and leaves the path out", () => {
    const ranked = rankXPaths(candidates, (xpath) => (xpath.startsWith("//div") ? 1 : 3));
    expect(ranked.map(({ basis }) => basis)).toEqual(["scoped", "scoped"]);
    expect(ranked.every(({ matches }) => matches === 1)).toBe(true);
  });

  test("falls back to the ambiguous ones by fewest matches, then the path", () => {
    const ranked = rankXPaths(candidates, (xpath) =>
      xpath.startsWith("/html") ? 1 : xpath.startsWith("//div") ? 2 : 5,
    );
    expect(ranked.map(({ matches }) => matches)).toEqual([2, 2, 5, 1]);
    expect(ranked.at(-1)?.basis).toBe("path");
  });

  test("drops candidates that match nothing", () => {
    expect(
      rankXPaths(candidates, (xpath) => (xpath.startsWith("/html") ? 1 : 0)).map(
        ({ basis }) => basis,
      ),
    ).toEqual(["path"]);
  });
});
