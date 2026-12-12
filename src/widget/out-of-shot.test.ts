import { beforeEach, describe, expect, test } from "bun:test";

import type { PageMessage } from "../messages.ts";
import { widgetOff, widgetShownIn } from "./out-of-shot.ts";

// The widget taken off the recorded tab around a capture, against a fake tab whose top frame answers as the test says:
// the token of the document that answers, or no answer (no recorder listens there at that moment).

const TAB_ID = 7;

/** What the top frame answers each `capturing` message, in order; past the list, the last answer again. */
let answers: Array<string | null> = [];
let asked: boolean[] = [];

Object.assign(globalThis, {
  chrome: {
    tabs: {
      sendMessage: (_tabId: number, message: PageMessage): Promise<unknown> => {
        if (message.type !== "capturing") {
          return Promise.resolve(null);
        }
        asked.push(message.on);
        const answer = answers.length > 1 ? answers.shift() : answers[0];
        return answer === null || answer === undefined
          ? Promise.reject(
              new Error("Could not establish connection. Receiving end does not exist."),
            )
          : Promise.resolve(answer);
      },
    },
  },
});

beforeEach(() => {
  answers = [];
  asked = [];
  widgetShownIn(TAB_ID);
});

describe("widgetOff", () => {
  test("a capture where the same document took the widget off and brings it back is kept", async () => {
    answers = ["page"];
    const back = await widgetOff(TAB_ID);
    await expect(back()).resolves.toBeUndefined();
    expect(asked).toEqual([true, false]);
  });

  test("a tab between two documents is asked again until the new one has taken the widget off", async () => {
    answers = [null, null, "new page", "new page"];
    const back = await widgetOff(TAB_ID);
    expect(asked).toEqual([true, true, true]);
    await expect(back()).resolves.toBeUndefined();
  });

  test("a capture during which another document came is refused, to be taken again", async () => {
    answers = ["old page", "new page"];
    const back = await widgetOff(TAB_ID);
    await expect(back()).rejects.toThrow("the page was replaced during the capture");
  });

  test("a capture whose document went away before it brings the widget back is refused", async () => {
    answers = ["old page", null];
    const back = await widgetOff(TAB_ID);
    await expect(back()).rejects.toThrow("the page was replaced during the capture");
  });

  test("a tab that never answers has no recorder, and no widget: the capture goes on", async () => {
    answers = [null];
    const back = await widgetOff(TAB_ID);
    expect(asked.length).toBeGreaterThan(2);
    await expect(back()).resolves.toBeUndefined();
  });

  test("a tab the widget does not show in is not asked", async () => {
    widgetShownIn(TAB_ID + 1);
    const back = await widgetOff(TAB_ID);
    await expect(back()).resolves.toBeUndefined();
    expect(asked).toEqual([]);
  });
});
