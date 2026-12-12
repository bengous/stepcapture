import { beforeEach, describe, expect, test } from "bun:test";

import type { RequestOf } from "../messages.ts";
import { DEFAULT_SETTINGS } from "../settings/defaults.ts";
import type { Surface } from "../settings/defaults.ts";

const RECORDED_TAB = 7;
let stored: Record<string, unknown> = {};
const told: { tabId: number; message: unknown }[] = [];
type Changed = (changes: Record<string, unknown>, area: string) => void;
const changedListeners: Changed[] = [];

/** Stores `items` as `chrome.storage.local` does, telling its listeners. */
function set(items: Record<string, unknown>): Promise<void> {
  stored = { ...stored, ...items };
  const changes = Object.fromEntries(Object.keys(items).map((key) => [key, {}]));
  for (const listener of changedListeners) {
    listener(changes, "local");
  }
  return Promise.resolve();
}

const fakeChrome = {
  storage: {
    local: {
      get: (keys: string | readonly string[]) =>
        Promise.resolve(
          Object.fromEntries(
            (typeof keys === "string" ? [keys] : keys)
              .filter((key) => key in stored)
              .map((key) => [key, stored[key]]),
          ),
        ),
      set,
      remove: (key: string) => {
        const { [key]: _gone, ...rest } = stored;
        stored = rest;
        return Promise.resolve();
      },
    },
    onChanged: {
      addListener: (listener: Changed) => {
        changedListeners.push(listener);
      },
    },
  },
  tabs: {
    getZoom: () => Promise.resolve(1),
    onZoomChange: { addListener: () => {} },
    sendMessage: (tabId: number, message: unknown) => {
      told.push({ tabId, message });
      return Promise.resolve();
    },
  },
};
Object.assign(globalThis, { chrome: fakeChrome });
const { widgetAction, widgetFor, widgetPlace } = await import("./widget.ts");

/** A recording in `RECORDED_TAB`, with the widget chosen or not. */
async function recording(surface: Surface): Promise<void> {
  stored = {};
  await set({
    settings: { ...DEFAULT_SETTINGS, surface },
    session: {
      name: "",
      startedAt: "2026-01-01T00:00:00.000Z",
      maskValues: false,
      tabId: RECORDED_TAB,
      steps: [],
      recording: true,
      endedAt: null,
    },
  });
}

const sender = (tabId: number, frameId: number): chrome.runtime.MessageSender => ({
  tab: { id: tabId } as chrome.tabs.Tab,
  frameId,
});

const stop: RequestOf<"widget"> = { type: "widget", action: "stop" };
const place = { x: 0, y: 0.5, open: false };

/** Sends a widget's stop and its place from `from`, and says what each did. */
async function heard(
  from: chrome.runtime.MessageSender,
): Promise<{ readonly stopped: boolean; readonly placed: boolean }> {
  let stopped = false;
  const work = {
    pick: () => Promise.resolve(),
    stop: () => {
      stopped = true;
      return Promise.resolve();
    },
    resume: () => Promise.resolve(),
    export: () => Promise.resolve(),
  };
  await widgetAction(stop, from, work).catch(() => {});
  await widgetPlace(place, from);
  return { stopped, placed: stored["widgetPlace"] !== undefined };
}

beforeEach(() => {
  told.length = 0;
});

describe("the widget's requests", () => {
  test("are heard from the top frame of the recorded tab, with the widget chosen", async () => {
    await recording("widget");
    expect(await heard(sender(RECORDED_TAB, 0))).toEqual({ stopped: true, placed: true });
    expect(stored["widgetPlace"]).toEqual(place);
    expect(await widgetFor(sender(RECORDED_TAB, 0))).not.toBeNull();
  });

  test("are refused from a frame of the recorded tab", async () => {
    await recording("widget");
    expect(await heard(sender(RECORDED_TAB, 3))).toEqual({ stopped: false, placed: false });
    expect(stored["widgetPlace"]).toBeUndefined();
    expect(await widgetFor(sender(RECORDED_TAB, 3))).toBeNull();
  });

  test("are refused from another tab", async () => {
    await recording("widget");
    expect(await heard(sender(RECORDED_TAB + 1, 0))).toEqual({ stopped: false, placed: false });
    expect(await widgetFor(sender(RECORDED_TAB + 1, 0))).toBeNull();
  });

  test("are refused when the settings do not choose the widget", async () => {
    await recording("panel");
    expect(await heard(sender(RECORDED_TAB, 0))).toEqual({ stopped: false, placed: false });
    expect(await widgetFor(sender(RECORDED_TAB, 0))).toBeNull();
  });
});
