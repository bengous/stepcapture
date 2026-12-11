import { describe, expect, test } from "bun:test";

import type { Session, Step } from "../export/session.ts";
import { FIRST_PLACE, WIDGET_LINES, widgetView } from "./view.ts";

function click(name: string, kind: "click" | "expect" = "click", note = ""): Step {
  return {
    kind,
    at: "",
    url: "https://shop.test/",
    title: "",
    frameUrl: null,
    note,
    shot: null,
    shotError: "none",
    highlight: null,
    target: {
      description: {
        tag: "button",
        role: "button",
        name,
        label: "",
        text: "",
        heading: "",
        openingTag: "<button>",
      },
      xpaths: [],
      block: { container: "", html: "" },
      context: [],
      state: { text: "", value: null, checked: null, disabled: false, visible: true },
    },
  };
}

function session(steps: readonly Step[], recording = true): Session {
  const base = {
    name: "Commander",
    startedAt: "2026-12-11T10:00:00.000Z",
    maskValues: false,
    tabId: 7,
    steps,
  };
  return recording
    ? { ...base, recording: true, endedAt: null }
    : { ...base, recording: false, endedAt: "2026-12-11T10:05:00.000Z" };
}

describe("widgetView", () => {
  test("lists the last steps, numbered from the first step of the recording", () => {
    const steps = ["Un", "Deux", "Trois", "Quatre", "Cinq"].map((name) => click(name));
    const view = widgetView(session(steps), FIRST_PLACE, null);
    expect(view.count).toBe(5);
    expect(view.last).toHaveLength(WIDGET_LINES);
    expect(view.last.map(({ number, verb, what }) => `${String(number)} ${verb} ${what}`)).toEqual([
      "3 Cliquer Trois",
      "4 Cliquer Quatre",
      "5 Cliquer Cinq",
    ]);
  });

  test("an expected result says what the tester wrote", () => {
    const view = widgetView(
      session([click("Panier", "expect", "Le panier compte 1 article")]),
      FIRST_PLACE,
      null,
    );
    expect(view.last[0]?.what).toBe("Le panier compte 1 article");
  });

  test("an ended recording says what became of its export", () => {
    const view = widgetView(session([click("Payer")], false), FIRST_PLACE, {
      folder: "recette",
      file: "2026-12-11_commander.zip",
    });
    expect(view.recording).toBe(false);
    expect(view.exported).toBe("Exporté dans le dossier « recette » : 2026-12-11_commander.zip");
    expect(view.exportFailed).toBe(false);
  });

  test("an export being prepared counts its images, as the popup does", () => {
    const view = widgetView(session([click("Payer")], false), FIRST_PLACE, { images: 3, of: 8 });
    expect(view.exported).toBe("Préparation de l'export : image 3 sur 8…");
    expect(view.exportFailed).toBe(false);
  });

  test("no export yet, nothing said", () => {
    expect(widgetView(session([]), FIRST_PLACE, null).exported).toBe("");
  });
});
