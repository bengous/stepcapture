import { expect, test } from "bun:test";

import type { Request } from "../messages.ts";
import { isPageRequest } from "./senders.ts";

// Only the type decides: a request of each kind, with what else it holds left out.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- isPageRequest reads the type alone.
const asked = (type: Request["type"]): Request => ({ type }) as Request;

test("a page may report steps and fields, ask for cards, and send the widget's buttons and place", () => {
  for (const type of [
    "status",
    "step",
    "fields",
    "card",
    "save-card",
    "widget",
    "widget-place",
  ] as const) {
    expect(isPageRequest(asked(type))).toBe(true);
  }
});

test("only the extension's pages start, stop, export, clear or change the settings", () => {
  for (const type of [
    "start",
    "stop",
    "resume",
    "pick",
    "unpick",
    "delete",
    "export",
    "clear",
    "copy",
    "getSettings",
    "saveSettings",
  ] as const) {
    expect(isPageRequest(asked(type))).toBe(false);
  }
});
