import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

const window = new Window();
let sent: typeof import("./sent-fields.ts");

beforeAll(async () => {
  Object.assign(globalThis, {
    window,
    document: window.document,
    MutationObserver: window.MutationObserver,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
  });
  sent = await import("./sent-fields.ts");
});
afterAll(() => window.happyDOM.close());

const painted = (): Promise<void> =>
  new Promise((resolve) => {
    // Two animation frames, then a little more.
    setTimeout(resolve, 120);
  });

describe("goneBefore", () => {
  test("names a field whose node left the page in a frame painted long enough before the capture", async () => {
    const field = window.document.createElement("input");
    const kept = window.document.createElement("input");
    window.document.body.append(field, kept);
    const key = sent.keepSent([field as unknown as Node, kept as unknown as Node]);
    field.remove();
    await painted();
    expect(sent.goneBefore(key, 2, Date.now() + 1000)).toEqual({ removed: [0], gone: [0] });
    // A capture started a moment after the frame without it was painted may still show it.
    expect(sent.goneBefore(key, 2, Date.now())).toEqual({ removed: [0], gone: [] });
  });

  test("keeps a field whose node is hidden, not removed", async () => {
    const field = window.document.createElement("input");
    window.document.body.append(field);
    const key = sent.keepSent([field as unknown as Node]);
    field.style.display = "none";
    await painted();
    expect(sent.goneBefore(key, 1, Date.now() + 1000)).toEqual({ removed: [], gone: [] });
  });

  test("keeps a field whose removal was not followed by a painted frame", () => {
    const field = window.document.createElement("input");
    window.document.body.append(field);
    const key = sent.keepSent([field as unknown as Node]);
    field.remove();
    expect(sent.goneBefore(key, 1, Date.now() + 1000)).toEqual({ removed: [0], gone: [] });
  });

  test("keeps whole a report of this document no longer followed, and one of another with no first paint", () => {
    const forgotten = sent.keepSent([]).replace(/\d+$/u, "999");
    expect(sent.goneBefore(forgotten, 3, Date.now() + 1000)).toEqual({ removed: [], gone: [] });
    expect(sent.goneBefore("earlier:1", 3, Date.now() + 1000).gone).toEqual([]);
  });

  test("names every field of a report an earlier document sent, once this one was painted long enough before", () => {
    const { getEntriesByName } = performance;
    performance.getEntriesByName = ((name: string) =>
      name === "first-contentful-paint"
        ? [{ startTime: 0 }]
        : []) as unknown as typeof performance.getEntriesByName;
    try {
      const forgotten = sent.keepSent([]).replace(/\d+$/u, "999");
      expect(sent.goneBefore(forgotten, 3, Date.now() + 1000)).toEqual({ removed: [], gone: [] });
      expect(sent.goneBefore("earlier:1", 3, Date.now() + 1000).gone).toEqual([0, 1, 2]);
      expect(sent.goneBefore("earlier:1", 3, performance.timeOrigin + 100).gone).toEqual([]);
    } finally {
      performance.getEntriesByName = getEntriesByName;
    }
  });
});
