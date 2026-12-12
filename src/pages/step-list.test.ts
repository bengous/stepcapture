import { beforeEach, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

import type { Step } from "../export/session.ts";

const window = new Window();
const stored = new Map<string, string>();
/** The keys the side panel read from storage, in order. */
let reads: string[] = [];
/** Holds the next read until it is let go, for a render that overlaps another. */
let held: Promise<unknown> | null = null;

Object.assign(globalThis, {
  document: window.document,
  chrome: {
    storage: {
      local: {
        get: async (key: string) => {
          reads.push(key);
          await held;
          const url = stored.get(key);
          return url === undefined ? {} : { [key]: url };
        },
      },
    },
  },
});
const { lastShotIn } = await import("./step-list.ts");

/** A step opening a page, with its screenshot stored under `shot:<name>`, or none. */
function opened(name: string, shot = true): Step {
  return {
    kind: "navigate",
    at: "",
    url: `https://app.test/${name}`,
    title: name,
    frameUrl: null,
    note: "",
    ...(shot ? { shot: `shot:${name}`, shotError: null } : { shot: null, shotError: "none" }),
    highlight: null,
    target: null,
  };
}

function shown(figure: HTMLElement): { readonly image: string; readonly caption: string } {
  return {
    image: figure.querySelector("img")?.getAttribute("src") ?? "",
    caption: figure.querySelector("figcaption")?.textContent ?? "",
  };
}

const [a, b, c, d] = ["a", "b", "c", "d"].map((name) => opened(name)) as [Step, Step, Step, Step];

beforeEach(() => {
  stored.clear();
  for (const name of ["a", "b", "c", "d"]) {
    stored.set(`shot:${name}`, `data:image/png;base64,${name}`);
  }
  reads = [];
  held = null;
});

describe("the side panel's last screenshot", () => {
  test("is captioned with the number its step has after a deletion before it, read once", async () => {
    const figure = window.document.createElement("figure") as unknown as HTMLElement;
    const show = lastShotIn(figure);
    await show([a, b, c, d]);
    expect(shown(figure).caption).toStartWith("Capture de l'étape 4 :");
    await show([b, c, d]);
    expect(shown(figure)).toEqual({
      image: "data:image/png;base64,d",
      caption: expect.stringMatching(/^Capture de l'étape 3 :/u) as unknown as string,
    });
    await show([c, d]);
    expect(shown(figure).caption).toStartWith("Capture de l'étape 2 :");
    expect(reads).toEqual(["shot:d"]);
  });

  test("is read again when the last screenshot is another, and stays the last step's that has one", async () => {
    const figure = window.document.createElement("figure") as unknown as HTMLElement;
    const show = lastShotIn(figure);
    await show([a, b, c, d]);
    await show([a, b, c]);
    expect(shown(figure).image).toBe("data:image/png;base64,c");
    await show([a, b, c, opened("e", false)]);
    expect(shown(figure).caption).toStartWith("Capture de l'étape 3 :");
    expect(reads).toEqual(["shot:d", "shot:c"]);
    await show([opened("e", false)]);
    expect(figure.hidden).toBe(true);
  });

  test("shows the last render asked when an earlier one is still reading its image", async () => {
    const figure = window.document.createElement("figure") as unknown as HTMLElement;
    const show = lastShotIn(figure);
    await show([a, b]);
    const read = Promise.withResolvers<null>();
    held = read.promise;
    const reading = show([a, b, c]);
    held = null;
    await show([b]);
    read.resolve(null);
    await reading;
    expect(shown(figure)).toEqual({
      image: "data:image/png;base64,b",
      caption: expect.stringMatching(/^Capture de l'étape 1 :/u) as unknown as string,
    });
  });
});
