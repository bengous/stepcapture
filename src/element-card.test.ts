import { describe, expect, test } from "bun:test";

import { contextRegion, topFrameTab } from "./element-card.ts";

const TAB = { id: 7 } as chrome.tabs.Tab;

describe("contextRegion", () => {
  test("shows a small element with its surroundings, centred on it", () => {
    const region = contextRegion(
      { left: 600, top: 300, width: 80, height: 30, viewportWidth: 1280 },
      800,
    );
    expect(region).toEqual({ left: 280, top: 180, width: 720, height: 270 });
  });

  test("stays within the visible page", () => {
    const region = contextRegion(
      { left: 10, top: 760, width: 80, height: 30, viewportWidth: 1280 },
      800,
    );
    expect(region).toEqual({ left: 0, top: 530, width: 720, height: 270 });
  });

  test("caps a large element to a light image that starts at its corner", () => {
    const region = contextRegion(
      { left: 100, top: 50, width: 1100, height: 700, viewportWidth: 1280 },
      800,
    );
    expect(region).toEqual({ left: 100, top: 50, width: 960, height: 540 });
  });

  test("refuses an element outside the visible page", () => {
    expect(() =>
      contextRegion({ left: 10, top: 900, width: 80, height: 30, viewportWidth: 1280 }, 800),
    ).toThrow("outside the visible page");
  });
});

describe("topFrameTab", () => {
  test("answers the top frame of a tab only", () => {
    expect(topFrameTab({ tab: TAB, frameId: 0 })).toBe(TAB);
    expect(() => topFrameTab({ tab: TAB, frameId: 3 })).toThrow("top frame");
    expect(() => topFrameTab({ frameId: 0 })).toThrow("top frame");
  });
});
