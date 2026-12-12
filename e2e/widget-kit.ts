// What the checks of the widget share: the widget's place and the settings as stored, the widget's parts found through
// DevTools (it lives in a closed shadow root, which Playwright's locators do not enter), the surface chosen.
import type { CDPSession, Page, Worker } from "playwright";
import { z } from "zod";

import type { Surface } from "../src/settings/defaults.ts";
import type { Box } from "./pixels.ts";

const PlaceSchema = z.object({ x: z.number(), y: z.number(), open: z.boolean() });

/** The widget's place and the settings, as the service worker stores them. */
export function storeOf(worker: Worker): {
  place: () => Promise<z.infer<typeof PlaceSchema> | null>;
  chooseSurface: (surface: Surface) => Promise<void>;
} {
  return {
    place: async () =>
      PlaceSchema.nullable().parse(
        await worker.evaluate(
          async () => (await chrome.storage.local.get("widgetPlace"))["widgetPlace"] ?? null,
        ),
      ),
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
 * Reads a part of the widget through DevTools, which sees into its closed shadow root; `null` when it shows no such
 * part. The widget draws its card again as steps come: a part found may be gone by the time it is read, and is then
 * looked for again.
 */
async function readPart<T>(
  cdp: CDPSession,
  name: string,
  word: string,
  read: (nodeId: number) => Promise<T>,
): Promise<T | null> {
  for (let tried = 1; ; tried += 1) {
    const { root } = (await cdp.send("DOM.getDocument", { depth: -1, pierce: true })) as {
      root: Node;
    };
    const node = findNode(root, name, word);
    if (node === null) {
      return null;
    }
    try {
      return await read(node.nodeId);
    } catch (error) {
      if (tried >= 5) {
        const card = findNode(root, "class", "w");
        const drawn =
          card === null
            ? "no card"
            : (await cdp.send("DOM.getOuterHTML", { nodeId: card.nodeId })).outerHTML;
        throw new Error(`The widget's ${name}=${word} cannot be read. The card: ${drawn}`, {
          cause: error,
        });
      }
      await Bun.sleep(100);
    }
  }
}

/** Where a part of the widget is drawn; `null` when it shows no such part. */
export const partOf = (
  cdp: CDPSession,
  name: string,
  word: string,
): Promise<(Box & { readonly nodeId: number }) | null> =>
  readPart(cdp, name, word, async (nodeId) => {
    const { model } = await cdp.send("DOM.getBoxModel", { nodeId });
    const [x = 0, y = 0, right = 0, , , bottom = 0] = model.border;
    return { x, y, width: right - x, height: bottom - y, nodeId };
  });

/** The text of a part of the widget; `null` when it shows no such part. */
export const partText = (cdp: CDPSession, name: string, word: string): Promise<string | null> =>
  readPart(cdp, name, word, async (nodeId) => {
    const { outerHTML } = await cdp.send("DOM.getOuterHTML", { nodeId });
    return outerHTML.replaceAll(/<[^>]*>/gu, "");
  });

/** Where a part of the widget stands once it stops moving: the widget slides to its edge as its size changes. */
export async function stillPartOf(
  cdp: CDPSession,
  name: string,
  word: string,
): Promise<(Box & { readonly nodeId: number }) | null> {
  let last = await partOf(cdp, name, word);
  for (let tried = 0; tried < 20; tried += 1) {
    await Bun.sleep(100);
    const now = await partOf(cdp, name, word);
    if (now === null || last === null || (now.x === last.x && now.y === last.y)) {
      return now;
    }
    last = now;
  }
  return last;
}

/** Clicks a part of the widget with the mouse, as the tester would, once it stands still. */
export async function clickPart(
  app: Page,
  cdp: CDPSession,
  name: string,
  word: string,
): Promise<void> {
  const part = await stillPartOf(cdp, name, word);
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
