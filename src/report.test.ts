import { describe, expect, test } from "bun:test";

import { folderName, sessionMarkdown, shotFile } from "./report.ts";
import type { Session } from "./session.ts";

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
        state: { text: "", value: "Dupont", checked: null, disabled: false, visible: true },
      },
      note: "",
      shot: null,
      shotError: "the recorded tab was not the visible one",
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
  const markdown = sessionMarkdown(SESSION);

  test("numbers screenshots after their step", () => {
    expect(shotFile(0)).toBe("step-01.png");
    expect(markdown).toContain("- screenshot: ![step 1](step-01.png)");
    expect(markdown).toContain("- screenshot: none (the recorded tab was not the visible one)");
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

  test("shows a navigation by its path", () => {
    expect(markdown).toContain("## Step 1: navigate to /pim/add?x=1");
  });
});
