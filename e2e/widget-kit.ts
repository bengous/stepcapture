// What the checks of the widget share: the recording and the widget's place as stored, the widget's parts found through
// DevTools (it lives in a closed shadow root, which Playwright's locators do not enter), the surface chosen.
import type { CDPSession, Page, Worker } from "playwright";
import { z } from "zod";

import { SessionSchema } from "../src/export/session.ts";
import type { Surface } from "../src/settings/defaults.ts";
import type { Box } from "./pixels.ts";

const PlaceSchema = z.object({ x: z.number(), y: z.number(), open: z.boolean() });

/** Prints one `ok` or `FAIL` line per check, and keeps the names of the failed ones. */
export function checker(): {
  check: (name: string, passed: boolean, detail?: string) => void;
  failures: string[];
} {
  const failures: string[] = [];
  const check = (name: string, passed: boolean, detail = ""): void => {
    console.log(
      `${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`,
    );
    if (!passed) {
      failures.push(name);
    }
  };
  return { check, failures };
}

/** Whether `test` holds within `tries` times `everyMs`. */
export async function until(
  what: string,
  test: () => Promise<boolean>,
  tries = 50,
  everyMs = 100,
): Promise<boolean> {
  for (let tried = 0; tried < tries; tried += 1) {
    if (await test()) {
      return true;
    }
    await Bun.sleep(everyMs);
  }
  console.log(`(waited for ${what} in vain)`);
  return false;
}

/** The recording, the widget's place and the settings, as the service worker stores them. */
export function storeOf(worker: Worker): {
  session: () => Promise<z.infer<typeof SessionSchema> | null>;
  stepCount: () => Promise<number>;
  place: () => Promise<z.infer<typeof PlaceSchema> | null>;
  chooseSurface: (surface: Surface) => Promise<void>;
} {
  const read = (key: string): Promise<unknown> =>
    worker.evaluate(async (named) => (await chrome.storage.local.get(named))[named] ?? null, key);
  const session = async (): Promise<z.infer<typeof SessionSchema> | null> =>
    SessionSchema.nullable().parse(await read("session"));
  return {
    session,
    stepCount: async () => (await session())?.steps.length ?? 0,
    place: async () => PlaceSchema.nullable().parse(await read("widgetPlace")),
    // As the settings page saves it.
    chooseSurface: async (surface) => {
      await worker.evaluate(async (chosen) => {
        await chrome.storage.local.set({
          settings: {
            folder: "stepcapture",
            maskByDefault: false,
            imageFormat: "png",
            surface: chosen,
          },
        });
      }, surface);
    },
  };
}

interface Node {
  readonly nodeId: number;
  readonly attributes?: readonly string[];
  readonly children?: readonly Node[];
  readonly shadowRoots?: readonly Node[];
}

/** The node of the page's tree, closed shadow roots included, whose attribute `name` holds the word `word`. */
function findNode(node: Node, name: string, word: string): Node | null {
  const attributes = node.attributes ?? [];
  for (let at = 0; at < attributes.length; at += 2) {
    if (attributes[at] === name && (attributes[at + 1] ?? "").split(" ").includes(word)) {
      return node;
    }
  }
  for (const child of [...(node.shadowRoots ?? []), ...(node.children ?? [])]) {
    const found = findNode(child, name, word);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

/**
 * Where a part of the widget is drawn, read through DevTools, which sees into its closed shadow root. The widget draws
 * its card again as steps come: a part found may be gone by the time it is measured, and is then looked for again.
 */
export async function partOf(
  cdp: CDPSession,
  name: string,
  word: string,
): Promise<(Box & { readonly nodeId: number }) | null> {
  for (let tried = 1; ; tried += 1) {
    const { root } = (await cdp.send("DOM.getDocument", { depth: -1, pierce: true })) as {
      root: Node;
    };
    const node = findNode(root, name, word);
    if (node === null) {
      return null;
    }
    try {
      const { model } = await cdp.send("DOM.getBoxModel", { nodeId: node.nodeId });
      const [x = 0, y = 0, right = 0, , , bottom = 0] = model.border;
      return { x, y, width: right - x, height: bottom - y, nodeId: node.nodeId };
    } catch (error) {
      if (tried >= 5) {
        const card = findNode(root, "class", "w");
        const drawn =
          card === null
            ? "no card"
            : (await cdp.send("DOM.getOuterHTML", { nodeId: card.nodeId })).outerHTML;
        throw new Error(`The widget's ${name}=${word} has no box. The card: ${drawn}`, {
          cause: error,
        });
      }
      await Bun.sleep(100);
    }
  }
}

/** The text of a part of the widget, read through DevTools; `null` when it shows no such part. */
export async function partText(
  cdp: CDPSession,
  name: string,
  word: string,
): Promise<string | null> {
  const { root } = (await cdp.send("DOM.getDocument", { depth: -1, pierce: true })) as {
    root: Node;
  };
  const node = findNode(root, name, word);
  if (node === null) {
    return null;
  }
  const { outerHTML } = await cdp.send("DOM.getOuterHTML", { nodeId: node.nodeId });
  return outerHTML.replaceAll(/<[^>]*>/gu, "");
}

/** Clicks a part of the widget with the mouse, as the tester would. */
export async function clickPart(
  app: Page,
  cdp: CDPSession,
  name: string,
  word: string,
): Promise<void> {
  const part = await partOf(cdp, name, word);
  if (part === null) {
    throw new Error(`The widget shows no ${name}=${word}.`);
  }
  await app.mouse.click(part.x + part.width / 2, part.y + part.height / 2);
}

export const widgetShown = (app: Page): Promise<boolean> =>
  app.evaluate(() => {
    const host = document.querySelector("stepcapture-widget");
    return host !== null && getComputedStyle(host).visibility === "visible";
  });
