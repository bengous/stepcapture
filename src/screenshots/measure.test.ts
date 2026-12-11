import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import type { FieldsReport, PageMessage } from "../messages.ts";

// A tab whose top frame names one frame of another origin: the frames that answer the round, as the top frame
// answers, are the test's.

const TAB_ID = 7;
const viewport = { width: 1000, height: 800 };
const box = { left: 0, top: 100, width: 400, height: 300 };
const top: FieldsReport = { viewport, fields: [], frames: [{ box, clip: box }] };
const inner: FieldsReport = {
  viewport: { width: 400, height: 300 },
  fields: [{ left: 1, top: 2, width: 3, height: 4, secret: false }],
  frames: [],
};

/** Who answers the round once the top frame is asked, with which report. */
let answers: Array<{
  readonly report: FieldsReport;
  readonly sender: chrome.runtime.MessageSender;
}>;

let heardFields: typeof import("./measure.ts").heardFields;
let measure: typeof import("./measure.ts").measure;

beforeAll(async () => {
  // What `measure.ts` imports listens to storage as it loads: the fake browser is there before it.
  Object.assign(globalThis, {
    chrome: { storage: { local: {}, onChanged: { addListener: () => {} } }, tabs: {} },
  });
  ({ heardFields, measure } = await import("./measure.ts"));
});

beforeEach(() => {
  answers = [];
  Object.assign(chrome, {
    tabs: {
      sendMessage: (_tabId: number, message: PageMessage): Promise<unknown> => {
        if (message.type === "fields") {
          for (const { report, sender } of answers) {
            heardFields(message.round, report, sender);
          }
        }
        return Promise.resolve(top);
      },
    },
  });
});

const frame = (tabId: number, frameId: number): chrome.runtime.MessageSender => ({
  tab: { id: tabId } as chrome.tabs.Tab,
  frameId,
});

describe("measure", () => {
  test("gathers the report a frame of another origin of the tab sends", async () => {
    answers = [{ report: inner, sender: frame(TAB_ID, 3) }];
    expect(await measure(TAB_ID)).toEqual({ top, others: [inner] });
  });

  test("takes no report from another tab, or from the top frame, which answered already", async () => {
    answers = [
      { report: inner, sender: frame(TAB_ID + 1, 3) },
      { report: inner, sender: frame(TAB_ID, 0) },
    ];
    const started = Date.now();
    expect(await measure(TAB_ID)).toEqual({ top, others: [] });
    // The frame named never answered: it was waited for, a moment only.
    expect(Date.now() - started).toBeLessThan(900);
  });

  test("answers a report that comes after its round is over, and keeps it nowhere", () => {
    expect(heardFields("a round long gone", inner, frame(TAB_ID, 3))).toBeNull();
  });
});
