import { afterEach, describe, expect, test } from "bun:test";

import type { Answer, Request, RequestType } from "../messages.ts";
import { DEFAULT_SETTINGS } from "../settings/defaults.ts";

// Who may send each request, written here apart from `senders.ts`: a request added to `RequestSchema` fails to
// compile until it has a line, and a line that disagrees with the code fails below.
const MAY_SEND: Record<RequestType, "a page" | "the extension's pages"> = {
  status: "a page",
  step: "a page",
  fields: "a page",
  card: "a page",
  "save-card": "a page",
  widget: "a page",
  "widget-place": "a page",
  start: "the extension's pages",
  stop: "the extension's pages",
  resume: "the extension's pages",
  pick: "the extension's pages",
  unpick: "the extension's pages",
  delete: "the extension's pages",
  get: "the extension's pages",
  "step-lost": "the extension's pages",
  export: "the extension's pages",
  "export-state": "the extension's pages",
  clear: "the extension's pages",
  copy: "the extension's pages",
  getSettings: "the extension's pages",
  saveSettings: "the extension's pages",
};

/** A request of each kind only the extension's pages may send, as the schema takes it. */
const FROM_EXTENSION_PAGES: readonly Request[] = [
  { type: "start", name: "a test", maskValues: false },
  { type: "stop" },
  { type: "resume" },
  { type: "pick" },
  { type: "unpick" },
  { type: "delete", index: 0 },
  { type: "get" },
  { type: "step-lost" },
  { type: "export" },
  { type: "export-state" },
  { type: "clear" },
  { type: "copy" },
  { type: "getSettings" },
  { type: "saveSettings", settings: { ...DEFAULT_SETTINGS, folder: "stepcapture" } },
];

const EXTENSION = "chrome-extension://dfbdjffmipjbpnkljiabijmhmclgmdjn/";

type Listener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  respond: (reply: Answer<RequestType>) => void,
) => boolean;

// A `chrome` that answers every call with an empty object and writes down what was called but `getURL`: the service worker loads on
// it, and a refused request must call nothing.
const called: string[] = [];
let listener: Listener | null = null;
function fake(path: string): unknown {
  const call = (...args: unknown[]): unknown => {
    // Where the extension's pages are is a read, the one a refusal needs.
    if (path === "runtime.getURL") {
      return `${EXTENSION}${String(args[0])}`;
    }
    called.push(path);
    if (path === "runtime.onMessage.addListener") {
      listener = args[0] as Listener;
    }
    return path.endsWith(".addListener") ? undefined : Promise.resolve({});
  };
  return new Proxy(call, {
    get: (_target, key) =>
      key === "then" || typeof key === "symbol"
        ? undefined
        : fake(`${path}${path === "" ? "" : "."}${key}`),
  });
}
// The modules the service worker imports read `chrome` as they load.
Reflect.set(globalThis, "chrome", fake(""));
await import("./background.ts");
const { isPageRequest } = await import("./senders.ts");
const { RequestSchema } = await import("../messages.ts");

/** The worker's reply to `message` from `sender`, or `"pending"` while it has none after a moment. */
function reply(
  message: Request,
  sender: chrome.runtime.MessageSender,
): Promise<Answer<RequestType> | "pending"> {
  const answered = new Promise<Answer<RequestType>>((resolve) => {
    listener?.(message, sender, resolve);
  });
  return Promise.race([answered, Bun.sleep(200).then(() => "pending" as const)]);
}

afterEach(() => {
  called.length = 0;
});

test("the table names every request of the schema", () => {
  const inSchema = RequestSchema.options.map((option) => option.shape.type.value).toSorted();
  expect(Object.keys(MAY_SEND).toSorted()).toEqual(inSchema);
  expect(FROM_EXTENSION_PAGES.map(({ type }) => type).toSorted()).toEqual(
    inSchema.filter((type) => MAY_SEND[type] === "the extension's pages"),
  );
});

test("isPageRequest lets a page send exactly what the table says", () => {
  for (const [type, who] of Object.entries(MAY_SEND)) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- isPageRequest reads the type alone.
    expect([type, isPageRequest({ type } as Request)]).toEqual([type, who === "a page"]);
  }
});

describe("the service worker refuses, and does nothing for, a request only its pages may send", () => {
  const senders: Record<string, chrome.runtime.MessageSender> = {
    "a page's content script": {
      id: "dfbdjffmipjbpnkljiabijmhmclgmdjn",
      tab: { id: 7 } as chrome.tabs.Tab,
      frameId: 0,
      url: "https://example.com/form",
    },
    "another extension": { id: "another", url: "chrome-extension://another/popup.html" },
    "a sender with no address": { id: "dfbdjffmipjbpnkljiabijmhmclgmdjn" },
  };
  for (const [who, sender] of Object.entries(senders)) {
    for (const message of FROM_EXTENSION_PAGES) {
      test(`${message.type} from ${who}`, async () => {
        expect(await reply(message, sender)).toEqual({
          ok: false,
          error: `Only the extension's own pages may ask for ${message.type}.`,
        });
        expect(called).toEqual([]);
      });
    }
  }
});

test("the same requests from the popup are not refused", async () => {
  for (const message of FROM_EXTENSION_PAGES) {
    const answer = await reply(message, { id: "x", url: `${EXTENSION}popup.html` });
    expect([message.type, answer]).not.toEqual([
      message.type,
      { ok: false, error: `Only the extension's own pages may ask for ${message.type}.` },
    ]);
  }
});
