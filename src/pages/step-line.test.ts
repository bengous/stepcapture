import { describe, expect, test } from "bun:test";

import type { Step } from "../export/session.ts";
import { stepLine, verbOf } from "./step-line.ts";

type ElementStep = Extract<Step, { readonly target: object }>;
type Context = ElementStep["target"]["context"];
type One = Context[number];

function element(
  kind: ElementStep["kind"],
  {
    name = "",
    label = "",
    text = "",
    role = "textbox",
    value = null,
    checked = null,
    note = "",
    context = [],
  }: {
    readonly name?: string;
    readonly label?: string;
    readonly text?: string;
    readonly role?: string;
    readonly value?: string | null;
    readonly checked?: boolean | null;
    readonly note?: string;
    readonly context?: Context;
  } = {},
): ElementStep {
  return {
    kind,
    at: "",
    url: "https://app.test/dossiers",
    title: "Dossiers",
    frameUrl: null,
    note,
    shot: null,
    shotError: "none",
    highlight: null,
    target: {
      description: { tag: "input", role, name, label, text, heading: "", openingTag: "<input>" },
      xpaths: [],
      block: { container: "", html: "" },
      context,
      state: { text, value, checked, disabled: false, visible: true },
    },
  };
}

const row = (index: number, of: number | null) => ({ index, of, cells: [] });

const detail = (context: Context): string =>
  stepLine(element("click", { name: "x", role: "button", context })).detail;

const list = (name: string, owner: string | null, of: number | null): One => ({
  kind: "list",
  role: "listbox",
  name,
  owner: owner === null ? null : { role: "combobox", name: owner },
  item: { index: 2, of, text: "Genève" },
});

describe("stepLine", () => {
  test("a navigation shows its path and the page title", () => {
    expect(
      stepLine({
        kind: "navigate",
        at: "",
        url: "https://app.test/dossiers?page=2",
        title: "Dossiers",
        frameUrl: null,
        target: null,
        note: "",
        shot: null,
        shotError: "none",
        highlight: null,
      }),
    ).toEqual({ what: "/dossiers?page=2", detail: "Dossiers" });
  });

  test("a click shows the target's name, then its role", () => {
    expect(stepLine(element("click", { name: "Filtrer", role: "button" }))).toEqual({
      what: "Filtrer",
      detail: "button",
    });
  });

  test("a fill shows the typed value, masked as the step keeps it", () => {
    expect(stepLine(element("fill", { label: "Demandeur", value: "Martin" })).detail).toBe(
      "textbox · « Martin »",
    );
    expect(stepLine(element("fill", { label: "Demandeur", value: "••••" })).detail).toBe(
      "textbox · « •••• »",
    );
  });

  test("a check says whether it ticked", () => {
    expect(
      stepLine(element("check", { name: "Actif", role: "checkbox", checked: true })).detail,
    ).toBe("checkbox · coché");
    expect(
      stepLine(element("check", { name: "Actif", role: "checkbox", checked: false })).detail,
    ).toBe("checkbox · décoché");
  });

  test("an expect inside a table gives its row, its column and the tester's words", () => {
    const context: Context = [
      {
        kind: "table",
        caption: "Dossiers en cours",
        column: { index: 3, header: "Statut" },
        row: row(2, 3),
      },
    ];
    expect(
      stepLine(
        element("expect", {
          text: "En attente",
          role: "",
          note: "le dossier est en attente",
          context,
        }),
      ),
    ).toEqual({
      what: "En attente",
      detail: "input · ligne 2, colonne Statut · le dossier est en attente",
    });
  });

  test("real grid shapes read without null or empty quotes", () => {
    const table = (
      column: { index: number; header: string },
      at: ReturnType<typeof row> | null,
    ): Context => [{ kind: "table", caption: "", column, row: at }];
    expect(detail(table({ index: 1, header: "" }, row(41, null)))).toBe(
      "button · ligne 41, colonne 1",
    );
    expect(detail(table({ index: 4, header: "Statut" }, null))).toBe(
      "button · en-tête, colonne Statut",
    );
    expect(detail(table({ index: 2, header: `Très ${"long ".repeat(20)}` }, row(1, 1)))).toMatch(
      /^button · ligne 1, colonne Très long .{40,}…$/u,
    );
  });

  test("one place only: the table cell, else the innermost list item or group, else the dialog, never a form", () => {
    const dialog: One = { kind: "dialog", role: "dialog", name: "Nouveau dossier", heading: "" };
    const form: One = { kind: "form", name: "Coordonnées", heading: "" };
    expect(detail([dialog, form, list("Canton", "Canton", 3)])).toBe("button · Canton 2/3");
    expect(detail([list("", "Actions", null)])).toBe("button · Actions n° 2");
    expect(detail([list("", null, 7)])).toBe("button · élément 2/7");
    expect(
      detail([
        { kind: "dialog", role: "alertdialog", name: "", heading: "Supprimer ?" },
        { kind: "group", role: "radiogroup", name: "Type de contrat" },
      ]),
    ).toBe("button · Type de contrat");
    expect(detail([dialog, form])).toBe("button · Nouveau dossier");
    expect(
      detail([{ kind: "dialog", role: "alertdialog", name: "", heading: "Supprimer ?" }]),
    ).toBe("button · Supprimer ?");
    expect(detail([{ kind: "dialog", role: "dialog", name: "", heading: "" }, form])).toBe(
      "button · dialogue",
    );
    expect(detail([form])).toBe("button");
    const cell: One = {
      kind: "table",
      caption: "",
      column: { index: 3, header: "Actions" },
      row: row(1, 2),
    };
    expect(
      detail([dialog, cell, { kind: "group", role: "group", name: "Décision" }, list("", null, 2)]),
    ).toBe("button · ligne 1, colonne Actions");
    expect(
      detail([{ kind: "dialog", role: "dialog", name: `Très ${"long ".repeat(20)}`, heading: "" }]),
    ).toBe(`button · Très ${"long ".repeat(5)}…`);
  });

  test("a target with no name falls back to its label, its text, then its tag", () => {
    expect(stepLine(element("click", { text: "  Voir\n le   dossier " })).what).toBe(
      "Voir le dossier",
    );
    expect(stepLine(element("click", { name: " " })).what).toBe("input");
    expect(stepLine(element("click", { text: "a".repeat(80) })).what).toBe(`${"a".repeat(60)}…`);
    expect(stepLine(element("click", { text: "😀".repeat(70) })).what).toBe(`${"😀".repeat(60)}…`);
  });
});

describe("verbOf", () => {
  test("says each kind as the report does, a navigation in one word, an unticked check as such", () => {
    expect(verbOf(element("click"))).toBe("Cliquer");
    expect(verbOf(element("fill"))).toBe("Saisir");
    expect(verbOf(element("check", { checked: true }))).toBe("Cocher");
    expect(verbOf(element("check", { checked: false }))).toBe("Décocher");
    expect(verbOf(element("expect"))).toBe("Vérifier");
    expect(
      verbOf({
        kind: "navigate",
        at: "",
        url: "https://app.test/",
        title: "",
        frameUrl: null,
        target: null,
        note: "",
        shot: null,
        shotError: "none",
        highlight: null,
      }),
    ).toBe("Ouvrir");
  });
});
