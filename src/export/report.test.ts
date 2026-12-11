import { describe, expect, test } from "bun:test";

import { cardMarkdown, folderName, framedFile, sessionMarkdown, shotFile } from "./report.ts";
import type { Session, Step } from "./session.ts";

type ElementStep = Exclude<Step, { kind: "navigate" }>;

const SESSION: Session = {
  name: "Créer un employé",
  startedAt: "2026-12-02T09:15:30.000Z",
  endedAt: "2026-12-02T09:17:00.000Z",
  maskValues: false,
  tabId: 1,
  recording: false,
  steps: [
    {
      kind: "navigate",
      at: "",
      url: "https://app.test/pim/add?x=1",
      title: "PIM",
      frameUrl: null,
      target: null,
      note: "",
      shot: "shot:a",
      shotError: null,
      highlight: null,
    },
    {
      kind: "fill",
      at: "",
      url: "https://app.test/pim/add",
      title: "PIM",
      frameUrl: null,
      target: {
        description: {
          tag: "input",
          role: "textbox",
          name: "Last name",
          label: "Last name",
          text: "",
          heading: "Add Employee",
          openingTag: '<input name="lastName">',
        },
        xpaths: [{ xpath: "//input[@name='lastName']", basis: "name", matches: 1 }],
        block: {
          container: '<div class="row">',
          html: '<div class="row"><input name="lastName" data-stepcapture-target=""></div>',
        },
        context: [],
        state: { text: "", value: "Dupont", checked: null, disabled: false, visible: true },
      },
      note: "",
      shot: null,
      shotError: "the recorded tab was not the visible one",
      highlight: null,
    },
    {
      kind: "expect",
      at: "",
      url: "https://app.test/pim/1",
      title: "PIM",
      frameUrl: null,
      target: {
        description: {
          tag: "div",
          role: "",
          name: "",
          label: "",
          text: "Successfully Saved",
          heading: "",
          openingTag: '<div class="toast">',
        },
        xpaths: [],
        block: {
          container: '<div class="toast">',
          html: '<div class="toast" data-stepcapture-target="">Successfully Saved</div>',
        },
        context: [
          {
            kind: "table",
            caption: "Dossiers en cours",
            column: { index: 3, header: "Statut" },
            row: {
              index: 5,
              of: 42,
              cells: [
                { header: "N°", text: "2024-118" },
                { header: "Demandeur", text: "Martin" },
                { header: "Statut", text: "En attente" },
              ],
            },
          },
        ],
        state: {
          text: "Successfully Saved",
          value: null,
          checked: null,
          disabled: false,
          visible: true,
        },
      },
      note: "Un message confirme la création",
      shot: "shot:c",
      shotError: null,
      highlight: null,
    },
  ],
};

describe("folderName", () => {
  test("joins the start time and a plain slug of the name", () => {
    expect(folderName(SESSION)).toBe("2026-12-02_09-15-30_creer-un-employe");
    expect(folderName({ ...SESSION, name: "" })).toBe("2026-12-02_09-15-30");
  });
});

describe("sessionMarkdown", () => {
  const files = SESSION.steps.map((step, index) =>
    step.shot === null ? null : { shot: shotFile(index, "png"), framed: null },
  );
  const markdown = sessionMarkdown(SESSION, files);

  test("numbers screenshots after their step, with their format's extension", () => {
    expect(shotFile(0, "png")).toBe("step-01.png");
    expect(shotFile(11, "jpeg")).toBe("step-12.jpg");
    expect(markdown).toContain("- screenshot: ![step 1](step-01.png)");
    expect(markdown).toContain("- screenshot: none (the recorded tab was not the visible one)");
  });

  test("numbers framed copies after their step, with their format's extension", () => {
    expect(framedFile(0, "png")).toBe("step-01-framed.png");
    expect(framedFile(11, "jpeg")).toBe("step-12-framed.jpg");
  });

  test("names each image as the export writes it", () => {
    expect(
      sessionMarkdown(SESSION, [
        { shot: "step-01.jpg", framed: null },
        null,
        { shot: "step-03.jpg", framed: null },
      ]),
    ).toContain("- screenshot: ![step 1](step-01.jpg)");
  });

  test("points at the framed image and says where the element is on it", () => {
    const first = SESSION.steps[0];
    if (first === undefined) {
      throw new Error("no step");
    }
    const framed = {
      ...SESSION,
      steps: [
        {
          ...first,
          highlight: {
            seen: "covered" as const,
            box: { left: 10.4, top: 20, width: 100, height: 30.6 },
            point: { x: 40, y: 35 },
            viewport: { width: 1280, height: 720 },
          },
        },
      ],
    };
    const both = sessionMarkdown(framed, [{ shot: "step-01.png", framed: "step-01-framed.png" }]);
    expect(both).toContain(
      "- screenshot, the element framed: ![step 1](step-01-framed.png) (as taken: step-01.png)",
    );
    expect(both).toContain(
      "- element on the screenshot: 100 × 31 at (10, 20) of a 1280 × 720 view, clicked at (40, 35), covered by another element",
    );
    expect(
      sessionMarkdown(framed, [{ shot: "step-01-framed.png", framed: "step-01-framed.png" }]),
    ).toContain("- screenshot, the element framed: ![step 1](step-01-framed.png)\n");
    const gone = {
      ...framed,
      steps: [
        {
          ...first,
          highlight: {
            seen: "gone" as const,
            box: null,
            point: null,
            viewport: { width: 1280, height: 720 },
          },
        },
      ],
    };
    expect(sessionMarkdown(gone, [{ shot: "step-01.png", framed: null }])).toContain(
      "- element on the screenshot: not shown (removed, hidden or out of view when it was taken)",
    );
  });

  test("refuses a screenshot the export gave no file", () => {
    expect(() => sessionMarkdown(SESSION, [])).toThrow(
      "Step 1 has a screenshot but no image file.",
    );
  });

  test("writes a step with its target, value, candidates and DOM", () => {
    expect(markdown).toContain('## Step 2: fill textbox "Last name"');
    expect(markdown).toContain(
      '- target: role textbox · name "Last name" · label "Last name" · under "Add Employee"',
    );
    expect(markdown).toContain("- value: `Dupont`");
    expect(markdown).toContain("  - `//input[@name='lastName']` (1, name)");
    expect(markdown).toContain(
      '```html\n<div class="row"><input name="lastName" data-stepcapture-target=""></div>\n```',
    );
  });

  test("writes an expectation in the tester words with the state at capture", () => {
    expect(markdown).toContain("- expected (tester): Un message confirme la création");
    expect(markdown).toContain('- text now: "Successfully Saved"');
  });

  test("places a target in its table row, each value under its column", () => {
    expect(markdown).toContain(
      '- in table "Dossiers en cours", row 5 of 42, column "Statut"\n  - N°: 2024-118 · Demandeur: Martin · Statut: En attente',
    );
  });

  test("names a header cell and a table without caption or header", () => {
    const [, fill] = SESSION.steps;
    if (fill === undefined || fill.kind === "navigate") {
      throw new Error("The fixture lost its fill step.");
    }
    const headerOnly = sessionMarkdown(
      {
        ...SESSION,
        steps: [
          {
            ...fill,
            target: {
              ...fill.target,
              context: [
                { kind: "table", caption: "", column: { index: 2, header: "" }, row: null },
              ],
            },
          },
        ],
      },
      [],
    );
    expect(headerOnly).toContain("- in table, header of column 2\n");
    const unknownCount = sessionMarkdown(
      {
        ...SESSION,
        steps: [
          {
            ...fill,
            target: {
              ...fill.target,
              context: [
                {
                  kind: "table",
                  caption: "",
                  column: { index: 1, header: "N°" },
                  row: { index: 41, of: null, cells: [{ header: "N°", text: "2024-140" }] },
                },
              ],
            },
          },
        ],
      },
      [],
    );
    expect(unknownCount).toContain('- in table, row 41, column "N°"\n  - N°: 2024-140\n');
  });

  test("writes the structures around a target outermost first, one line each", () => {
    const [, fill] = SESSION.steps;
    if (fill === undefined || fill.kind === "navigate") {
      throw new Error("The fixture lost its fill step.");
    }
    const chained = sessionMarkdown(
      {
        ...SESSION,
        steps: [
          {
            ...fill,
            target: {
              ...fill.target,
              context: [
                { kind: "dialog", role: "dialog", name: "Nouveau dossier", heading: "" },
                { kind: "form", name: "", heading: "Coordonnées" },
                { kind: "group", role: "radiogroup", name: "Type de contrat" },
                {
                  kind: "list",
                  role: "listbox",
                  name: "Canton",
                  owner: { role: "combobox", name: "Canton" },
                  item: { index: 2, of: 3, text: "" },
                },
              ],
            },
          },
          {
            ...fill,
            target: {
              ...fill.target,
              context: [
                { kind: "dialog", role: "alertdialog", name: "", heading: "" },
                {
                  kind: "list",
                  role: "list",
                  name: "",
                  owner: null,
                  item: { index: 41, of: null, text: "contrat.pdf Supprimer" },
                },
              ],
            },
          },
        ],
      },
      [],
    );
    expect(chained).toContain(
      '- tag: `<input name="lastName">`\n- in dialog "Nouveau dossier"\n- in form with heading "Coordonnées"\n- in radiogroup "Type de contrat"\n- in listbox "Canton" opened from combobox "Canton", item 2 of 3\n- value:',
    );
    expect(chained).toContain(
      "- in alertdialog\n- in list, item 41\n  - item: contrat.pdf Supprimer\n- value:",
    );
  });

  test("titles a box left unticked uncheck, its kind check still", () => {
    const [, fill] = SESSION.steps;
    if (fill === undefined || fill.kind === "navigate") {
      throw new Error("The fixture lost its fill step.");
    }
    const box = (checked: boolean): Session["steps"][number] => ({
      ...fill,
      kind: "check",
      target: {
        ...fill.target,
        description: { ...fill.target.description, role: "checkbox", name: "Actif" },
        state: { ...fill.target.state, value: null, checked },
      },
    });
    const boxes = sessionMarkdown({ ...SESSION, steps: [box(false), box(true)] }, [null, null]);
    expect(boxes).toContain('## Step 1: uncheck checkbox "Actif"');
    expect(boxes).toContain("- checked: false");
    expect(boxes).toContain('## Step 2: check checkbox "Actif"');
  });

  test("shows a navigation by its path", () => {
    expect(markdown).toContain("## Step 1: navigate to /pim/add?x=1");
  });
});

/** `step` with its element in another state. */
const withState = (
  step: ElementStep,
  state: Partial<ElementStep["target"]["state"]>,
): ElementStep => ({
  ...step,
  target: { ...step.target, state: { ...step.target.state, ...state } },
});

describe("a step's lines", () => {
  const [, typed, expectation] = SESSION.steps as [unknown, ElementStep, ElementStep];
  /** The section `sessionMarkdown` writes for one step, without the header, without a screenshot. */
  const sectionOf = (step: ElementStep, session: Partial<Pick<Session, "name">> = {}): string =>
    sessionMarkdown({ ...SESSION, ...session, steps: [{ ...step, shot: null, shotError: "-" }] }, [
      null,
    ]);
  test("gives the value chosen or typed, and none for a field left with no value", () => {
    expect(sectionOf({ ...typed, kind: "select" })).toContain("- value: `Dupont`");
    expect(sectionOf(withState(typed, { value: null }))).not.toContain("- value:");
  });

  test("gives an expectation's value and ticked state only when the element has them", () => {
    expect(sectionOf(expectation)).toContain("- state now: visible true · disabled false\n");
    expect(sectionOf(withState(expectation, { value: "42", checked: true }))).toContain(
      "- state now: visible true · disabled false · value `42` · checked true\n",
    );
  });

  test("names the page's title only when it has one, and the frame when the element is in one", () => {
    expect(sectionOf({ ...typed, title: "" })).toContain("- page: /pim/add\n");
    expect(sectionOf(typed)).not.toContain("- frame:");
    expect(sectionOf({ ...typed, frameUrl: "https://forms.test/frame" })).toContain(
      "- frame: https://forms.test/frame\n",
    );
  });

  test("says an element inside a frame placed nowhere is not placed on the screenshot", () => {
    const markdown = sessionMarkdown(
      {
        ...SESSION,
        steps: [
          {
            ...typed,
            shot: "shot:b",
            shotError: null,
            highlight: {
              seen: "unplaced",
              box: null,
              point: null,
              viewport: { width: 1, height: 1 },
            },
          },
        ],
      },
      [{ shot: "step-01.png", framed: null }],
    );
    expect(markdown).toContain("- element on the screenshot: not placed");
  });

  test("heads a scenario without a name as unnamed", () => {
    expect(sectionOf(typed, { name: "" })).toStartWith("# Scenario: (unnamed)\n");
    expect(sectionOf(typed)).toStartWith("# Scenario: Créer un employé\n");
  });
});

describe("cardMarkdown", () => {
  const [, , expectation] = SESSION.steps;
  if (expectation === undefined || expectation.kind === "navigate") {
    throw new Error("The fixture lost its expect step.");
  }
  const card = { url: expectation.url, title: "PIM", target: expectation.target };

  test("reads as one step section, headed by the element instead of a step number", () => {
    const markdown = cardMarkdown(card, { kind: "pasted" });
    expect(markdown).toStartWith(
      '## Element: div "Successfully Saved"\n\n- page: https://app.test/pim/1 · "PIM"\n- target: tag div\n',
    );
    expect(markdown).toContain(
      '- in table "Dossiers en cours", row 5 of 42, column "Statut"\n  - N°: 2024-118 · Demandeur: Martin · Statut: En attente',
    );
    expect(markdown).toContain('- text now: "Successfully Saved"');
    expect(markdown).toContain("- xpath candidates (matches on the page at capture time):");
    expect(markdown).toContain('```html\n<div class="toast" data-stepcapture-target="">');
    expect(markdown).not.toContain("Step");
    expect(markdown).not.toContain("- screenshot:");
  });

  test("names its image only when the image is a file beside it", () => {
    expect(cardMarkdown(card, { kind: "file", file: "element.png" })).toContain(
      "- screenshot: ![element](element.png)",
    );
  });

  test("says why it has no image", () => {
    expect(cardMarkdown(card, { kind: "none", error: "the tab was not visible" })).toContain(
      "- screenshot: none (the tab was not visible)",
    );
  });

  test("heads an element by its name when it has one, not by its text", () => {
    const named = {
      ...card,
      target: { ...card.target, description: { ...card.target.description, name: "Statut" } },
    };
    expect(cardMarkdown(named, { kind: "pasted" })).toStartWith('## Element: div "Statut"\n');
  });

  test("heads an element without a name by its visible text, cut", () => {
    const long = "Un texte visible assez long pour dépasser la limite de soixante caractères";
    const markdown = cardMarkdown(
      {
        ...card,
        target: { ...card.target, description: { ...card.target.description, text: long } },
      },
      { kind: "pasted" },
    );
    expect(markdown).toStartWith(`## Element: div "${Array.from(long).slice(0, 60).join("")}…"\n`);
  });
});
