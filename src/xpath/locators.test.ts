import { describe, expect, test } from "bun:test";

import { isGeneratedId, rankXPaths, xpathCandidates, xpathLiteral } from "./locators.ts";
import type { Found, LocatorFacts } from "./locators.ts";

/** A page where each XPath finds `count(xpath)` elements, the step's element at `position` among them (1 by default). */
const counted =
  (count: (xpath: string) => number, position = (_xpath: string): number => 1) =>
  (xpath: string): Found => {
    const matches = count(xpath);
    return { matches, position: matches > 0 ? position(xpath) : 0 };
  };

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
  anchor: null,
  before: null,
  after: "",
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
  test.each([
    "mat-input-3",
    "ng-tns-c12-4",
    ":r1:",
    "«r1»",
    "_R_1dam2d9l7aqll6H2_-input",
    "_r_5_",
    "field_12345",
    "a1b2c3d4-1234-5678",
  ])("%s is generated", (id) => {
    expect(isGeneratedId(id)).toBe(true);
  });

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

  test("anchors a wrapped control by its label's text, whole for an input", () => {
    expect(xpathCandidates({ ...BASE, label: "Actif", labelMode: "wrapped" })[0]?.xpath).toBe(
      "//label[normalize-space()='Actif']//input",
    );
    expect(
      xpathCandidates({ ...BASE, tag: "select", label: "Pays", labelMode: "wrapped" })[0]?.xpath,
    ).toBe("//label[contains(normalize-space(), 'Pays')]//select");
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

describe("xpathCandidates of an element nothing names", () => {
  test("puts its tag alone under each scope, for its rank among the matches there to hold", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      tag: "*[local-name()='svg']",
      role: "",
      around: [{ tag: "li", role: null, by: "contains", text: "contrat.pdf" }],
      anchor: { tag: "ul", name: "id", value: "attachments" },
    }).map(({ xpath }) => xpath);
    expect(xpaths).toContain(
      "//li[contains(normalize-space(), 'contrat.pdf')]//*[local-name()='svg']",
    );
    expect(xpaths).toContain("//ul[@id='attachments']//*[local-name()='svg']");
  });
});

/** The attribute candidates of an element titled "Rechercher" with `facts`. */
const titled = (facts: Partial<LocatorFacts>): string[] =>
  xpathCandidates({ ...BASE, attributes: [["title", "Rechercher"]], ...facts })
    .filter(({ basis }) => basis === "attribute")
    .map(({ xpath }) => xpath);

describe("xpathCandidates of a field", () => {
  test("tries no attribute of a field, whatever its tag or role", () => {
    expect(titled({ tag: "div", role: "textbox" })).toEqual([]);
    expect(titled({ tag: "input", role: "button" })).toEqual([]);
    expect(titled({ tag: "select", role: "" })).toEqual([]);
    expect(titled({ tag: "textarea", role: "" })).toEqual([]);
    expect(titled({ tag: "span", role: "" })).toEqual(["//span[@title='Rechercher']"]);
  });

  test("puts no label's own path under a scope", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      label: "Nom",
      labelMode: "wrapped",
      scope: { tag: "div", headingTag: "h6", headingText: "Personal Details" },
    }).map(({ xpath }) => xpath);
    expect(xpaths).toContain("//label[normalize-space()='Nom']//input");
    expect(xpaths.filter((xpath) => xpath.includes("label"))).toEqual([
      "//label[normalize-space()='Nom']//input",
    ]);
  });
});

/** The label candidates of an input whose aria-labelledby names a span "Canton", with this label and tie. */
const labelled = (label: string, labelMode: LocatorFacts["labelMode"]): string[] =>
  xpathCandidates({
    ...BASE,
    label,
    labelMode,
    labelledBy: { tag: "span", text: "Canton" },
  })
    .filter(({ basis }) => basis === "label")
    .map(({ xpath }) => xpath);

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

  test("goes through aria-labelledby when the label's tie is unknown", () => {
    const byId =
      "//input[contains(concat(' ', normalize-space(@aria-labelledby), ' '), concat(' ', //span[@id][normalize-space()='Canton']/@id, ' '))]";
    expect(labelled("Canton", null)).toEqual([byId]);
    expect(labelled("", "for")).toEqual([byId]);
  });

  test("prefers a native label to aria-labelledby", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      label: "Nom",
      labelMode: "wrapped",
      labelledBy: { tag: "label", text: "Nom" },
    }).filter(({ basis }) => basis === "label");
    expect(xpaths).toEqual([{ xpath: "//label[normalize-space()='Nom']//input", basis: "label" }]);
  });
});

describe("xpathCandidates for repeated elements", () => {
  const RADIO: LocatorFacts = {
    ...BASE,
    role: "radio",
    attributes: [
      ["type", "radio"],
      ["name", "radio-buttons-group"],
      ["value", "male"],
    ],
  };

  test("tells a radio button or a box from its group by its value", () => {
    const xpaths = xpathCandidates(RADIO);
    expect(xpaths.slice(0, 2)).toEqual([
      { xpath: "//input[@name='radio-buttons-group']", basis: "name" },
      { xpath: "//input[@name='radio-buttons-group'][@value='male']", basis: "name" },
    ]);
    const generated = xpathCandidates({
      ...RADIO,
      attributes: [
        ["type", "radio"],
        ["name", "mat-radio-group-0"],
        ["value", "1"],
      ],
    });
    expect(generated.some(({ basis }) => basis === "name")).toBe(false);
    const text = xpathCandidates({
      ...RADIO,
      role: "textbox",
      attributes: [
        ["name", "q"],
        ["value", "x"],
      ],
    });
    expect(text.map(({ xpath }) => xpath)).not.toContain("//input[@name='q'][@value='x']");
  });

  test("names an unlabelled box by the text right after it, under its scopes too", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      role: "checkbox",
      attributes: [["type", "checkbox"]],
      after: "checkbox 1",
      anchor: { tag: "form", name: "id", value: "checkboxes" },
    });
    const after =
      "//input[@type='checkbox'][following-sibling::node()[not(self::comment() or self::text()[not(normalize-space())])][1][normalize-space()='checkbox 1']]";
    expect(xpaths[0]).toEqual({ xpath: after, basis: "label" });
    expect(xpaths).toContainEqual({ xpath: `//form[@id='checkboxes']${after}`, basis: "scoped" });
  });

  test("tries the other stable attributes of an element that is no field, never a value or a state", () => {
    const link: LocatorFacts = {
      ...BASE,
      tag: "a",
      role: "link",
      text: "Add to cart",
      leaf: false,
      attributes: [
        ["href", "#"],
        ["data-product-id", "1"],
        ["data-state", "open"],
        ["data-value", "1"],
        ["data-testid", "add"],
        ["title", "Add to cart"],
      ],
    };
    expect(
      xpathCandidates(link)
        .filter(({ basis }) => basis === "attribute")
        .map(({ xpath }) => xpath),
    ).toEqual(["//a[@data-product-id='1']", "//a[@title='Add to cart']"]);
    const field = { ...BASE, attributes: [["data-row", "2"]] as const };
    expect(xpathCandidates(field).some(({ basis }) => basis === "attribute")).toBe(false);
    expect(
      xpathCandidates({ ...link, attributes: [["href", "/product_details/1"]] }).find(
        ({ basis }) => basis === "attribute",
      )?.xpath,
    ).toBe("//a[@href='/product_details/1']");
  });

  test("scopes under the nearest anchored ancestor, around the row too, and after the nearest anchor before", () => {
    const xpaths = xpathCandidates({
      ...BASE,
      tag: "a",
      role: "link",
      text: "edit",
      around: [{ tag: "tr", role: null, by: "contains", text: "http://www.frank.com" }],
      anchor: { tag: "table", name: "id", value: "table1" },
      before: { tag: "input", name: "id", value: "outlined-password" },
    }).map(({ xpath }) => xpath);
    expect(xpaths).toContain("//table[@id='table1']//a[normalize-space()='edit']");
    expect(xpaths).toContain(
      "//table[@id='table1']//tr[contains(normalize-space(), 'http://www.frank.com')]//a[normalize-space()='edit']",
    );
    expect(xpaths).toContain(
      "//input[@id='outlined-password']/following::a[normalize-space()='edit'][1]",
    );
    expect(new Set(xpaths).size).toBe(xpaths.length);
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
    const ranked = rankXPaths(
      candidates,
      counted((xpath) => (xpath.endsWith("//button") ? 9 : xpath.startsWith("//div") ? 1 : 3)),
    );
    expect(ranked.map(({ basis }) => basis)).toEqual(["scoped", "scoped"]);
    expect(ranked.every(({ matches }) => matches === 1)).toBe(true);
  });

  test("narrows the ambiguous ones by the element's rank among their matches, fewest first, then the path", () => {
    const ranked = rankXPaths(
      candidates,
      counted(
        (xpath) =>
          xpath.startsWith("/html")
            ? 1
            : xpath.endsWith("//button")
              ? 9
              : xpath.startsWith("//div")
                ? 2
                : 5,
        (xpath) => (xpath.startsWith("/html") ? 1 : xpath.startsWith("//div") ? 2 : 4),
      ),
    );
    expect(ranked).toEqual([
      {
        xpath:
          "(//div[./h6[normalize-space()='Personal Details']]//button[normalize-space()='Save'])[2]",
        basis: "rank",
        matches: 1,
      },
      {
        xpath: "(//div[./h6[normalize-space()='Personal Details']]//button[@type='submit'])[2]",
        basis: "rank",
        matches: 1,
      },
      { xpath: "(//button[normalize-space()='Save'])[4]", basis: "rank", matches: 1 },
      { xpath: "/html/body/form/input[2]", basis: "path", matches: 1 },
    ]);
  });

  test("leaves out a candidate that finds another element than the step's", () => {
    const ranked = rankXPaths(
      candidates,
      counted(
        () => 1,
        (xpath) => (xpath.startsWith("//div") ? 0 : 1),
      ),
    );
    expect(ranked.map(({ xpath }) => xpath)).toEqual(["//button[normalize-space()='Save']"]);
  });

  test("goes by the counts alone, unnarrowed, where the path does not find the element", () => {
    const ranked = rankXPaths(
      candidates,
      counted(
        (xpath) =>
          xpath.startsWith("/html")
            ? 1
            : xpath.endsWith("//button")
              ? 9
              : xpath.startsWith("//div")
                ? 2
                : 5,
        () => 0,
      ),
    );
    expect(ranked.map(({ matches }) => matches)).toEqual([2, 2, 5, 1]);
    expect(ranked.some(({ basis }) => basis === "rank")).toBe(false);
  });

  test("leaves out, where the path finds the element, a candidate whose matches do not hold it", () => {
    const ranked = rankXPaths(
      candidates,
      counted(
        (xpath) => (xpath.startsWith("/html") ? 1 : xpath.startsWith("//div") ? 1 : 3),
        (xpath) => (xpath.startsWith("/html") ? 1 : 0),
      ),
    );
    expect(ranked).toEqual([{ xpath: "/html/body/form/input[2]", basis: "path", matches: 1 }]);
  });

  test("drops candidates that match nothing", () => {
    expect(
      rankXPaths(
        candidates,
        counted((xpath) => (xpath.startsWith("/html") ? 1 : 0)),
      ).map(({ basis }) => basis),
    ).toEqual(["path"]);
  });
});
