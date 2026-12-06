import { beforeAll, describe, expect, test } from "bun:test";

import type { Measured } from "./covers.ts";
import type { FieldsReport } from "./messages.ts";
import type { Capture } from "./shots.ts";

let staleSent: typeof import("./stale-covers.ts").staleSent;

beforeAll(async () => {
  // The messages' schemas hold the settings', whose module listens to the extension's storage.
  Object.assign(globalThis, { chrome: { storage: { onChanged: { addListener: () => {} } } } });
  ({ staleSent } = await import("./stale-covers.ts"));
});

const viewport = { width: 1000, height: 800 };
const field = (left: number, top: number, secret = false): FieldsReport["fields"][number] => ({
  left,
  top,
  width: 100,
  height: 20,
  secret,
});
const report = (
  fields: FieldsReport["fields"],
  gone?: number[],
  removed?: number[],
): FieldsReport => ({
  viewport,
  fields,
  frames: [],
  ...(gone === undefined ? {} : { gone }),
  ...(removed === undefined ? {} : { removed }),
});
const moment = (top: FieldsReport | null): Measured => ({ top, others: [] });

/** The step's capture: the field sent at (10, 10), its node gone, the page measured with nothing there. */
function stepCapture(fields = [field(10, 10)], measured = report([], [], [0])): Capture {
  return {
    png: "step",
    measured: Promise.resolve([moment(measured)]),
    sent: { report: report(fields), key: "doc:1" },
    tabId: 7,
    since: 1000,
    returned: 1100,
  };
}

/** A later capture of the tab, measured as `measured` shows it. */
function laterCapture(measured = report([])): Capture {
  return {
    png: "later",
    measured: Promise.resolve([moment(measured)]),
    sent: null,
    tabId: 7,
    since: 2000,
    returned: 2100,
  };
}

/** Helpers where the later capture, the top frame's answer and the pixels are as given. */
function helpers({
  later = laterCapture() as Capture | null,
  gone = [0],
  alike = true,
}: { later?: Capture | null; gone?: number[]; alike?: boolean } = {}) {
  const calls = { later: 0, asked: [] as number[] };
  return {
    calls,
    given: {
      later: (): Promise<Capture | null> => {
        calls.later += 1;
        return Promise.resolve(later);
      },
      ask: (_tab: number, sent?: { readonly since: number }): Promise<Measured> => {
        calls.asked.push(sent?.since ?? -1);
        return Promise.resolve(moment(report([], gone)));
      },
      alike: (_one: string, _other: string, parts: readonly unknown[]): Promise<boolean[]> =>
        Promise.resolve(parts.map(() => alike)),
    },
  };
}

describe("staleSent", () => {
  test("drops a field gone before a later capture that covers nothing there and draws it alike", async () => {
    const { given, calls } = helpers();
    expect([...(await staleSent(stepCapture(), true, given))]).toEqual([0]);
    // Asked about the moment the later capture started.
    expect(calls.asked).toEqual([2000]);
  });

  test("keeps it when the later capture draws it otherwise: the step's image may show the field", async () => {
    const { given } = helpers({ alike: false });
    expect((await staleSent(stepCapture(), true, given)).size).toBe(0);
  });

  test("keeps it when its node was not gone from what was painted long enough before the later capture", async () => {
    const { given } = helpers({ gone: [] });
    expect((await staleSent(stepCapture(), true, given)).size).toBe(0);
  });

  test("keeps it when the later capture covers a value there", async () => {
    const { given } = helpers({ later: laterCapture(report([field(50, 15)])) });
    expect((await staleSent(stepCapture(), true, given)).size).toBe(0);
  });

  test("keeps it when no later capture comes", async () => {
    const { given } = helpers({ later: null });
    expect((await staleSent(stepCapture(), true, given)).size).toBe(0);
  });

  test("keeps it when the later capture's viewport is another width (zoom)", async () => {
    const wider = laterCapture({ viewport: { width: 1200, height: 800 }, fields: [], frames: [] });
    const { given } = helpers({ later: wider });
    expect((await staleSent(stepCapture(), true, given)).size).toBe(0);
  });

  test("waits for nothing when the field is still measured, only moved, not covered, or known gone", async () => {
    const still = helpers();
    await staleSent(
      stepCapture([field(10, 10)], report([field(10, 10)], [], [0])),
      true,
      still.given,
    );
    const moved = helpers();
    await staleSent(stepCapture([field(10, 10)], report([field(10, 60)])), true, moved.given);
    const unmasked = helpers();
    await staleSent(stepCapture([field(10, 10)]), false, unmasked.given);
    const known = helpers();
    await staleSent(stepCapture([field(10, 10)], report([], [0], [0])), true, known.given);
    expect([still, moved, unmasked, known].map(({ calls }) => calls.later)).toEqual([0, 0, 0, 0]);
  });

  test("drops a password field without the mask too", async () => {
    const { given } = helpers();
    expect([...(await staleSent(stepCapture([field(10, 10, true)]), false, given))]).toEqual([0]);
  });
});
