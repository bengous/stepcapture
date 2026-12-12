import { describe, expect, test } from "bun:test";

import type { Answer, Request, RequestType } from "../messages.ts";
import { DEFAULT_SETTINGS } from "../settings/defaults.ts";
import { isPageRequest } from "./senders.ts";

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
  { type: "delete", at: "2026-01-01T00:00:00.000Z", shot: null },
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
const REFUSED = (type: RequestType): Answer<RequestType> => ({
  ok: false,
  error: `Only the extension's own pages may ask for ${type}.`,
});

/** Who sends, the popup last: what it starts may still call `chrome` while the next request is heard. */
const SENDERS: Record<string, chrome.runtime.MessageSender> = {
  "a page's content script": {
    id: "dfbdjffmipjbpnkljiabijmhmclgmdjn",
    tab: { id: 7, index: 0, pinned: false } as chrome.tabs.Tab,
    frameId: 0,
    url: "https://example.com/form",
  },
  "another extension": { id: "another", url: "chrome-extension://another/popup.html" },
  "a sender with no address": { id: "dfbdjffmipjbpnkljiabijmhmclgmdjn" },
  "the popup": { id: "dfbdjffmipjbpnkljiabijmhmclgmdjn", url: `${EXTENSION}popup.html` },
};

interface Heard {
  readonly schema: readonly string[];
  readonly replies: readonly {
    readonly who: string;
    readonly type: RequestType;
    readonly reply: Answer<RequestType> | "pending";
    readonly called: readonly string[];
  }[];
}

type Listener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  respond: (reply: Answer<RequestType>) => void,
) => boolean;

/**
 * Loads the service worker on a fake `chrome` that answers every call with an empty object and writes down what was
 * called but `getURL`, then sends it each request from each sender through its `onMessage` listener. Run in a process
 * of its own (below): the fake `chrome` and the worker's modules, with the listeners they registered on it, would
 * otherwise stay for the next test file of a run without `--isolate`.
 */
async function heardByWorker(): Promise<Heard> {
  const called: string[] = [];
  const registered: { onMessage?: Listener } = {};
  const fake = (path: string): unknown => {
    const call = (...args: unknown[]): unknown => {
      // Where the extension's pages are is a read, the one a refusal needs.
      if (path === "runtime.getURL") {
        return `${EXTENSION}${String(args[0])}`;
      }
      called.push(path);
      if (path === "runtime.onMessage.addListener") {
        registered.onMessage = args[0] as Listener;
      }
      return path.endsWith(".addListener") ? undefined : Promise.resolve({});
    };
    return new Proxy(call, {
      get: (_target, key) =>
        key === "then" || typeof key === "symbol"
          ? undefined
          : fake(`${path}${path === "" ? "" : "."}${key}`),
    });
  };
  // The modules the service worker imports read `chrome` as they load.
  Reflect.set(globalThis, "chrome", fake(""));
  await import("./background.ts");
  const { RequestSchema } = await import("../messages.ts");
  const { onMessage } = registered;
  if (onMessage === undefined) {
    throw new Error("The service worker listens to no message.");
  }
  const replies: Heard["replies"][number][] = [];
  for (const [who, sender] of Object.entries(SENDERS)) {
    for (const message of FROM_EXTENSION_PAGES) {
      called.length = 0;
      const answered = new Promise<Answer<RequestType>>((resolve) => {
        onMessage(message, sender, resolve);
      });
      const reply = await Promise.race([answered, Bun.sleep(200).then(() => "pending" as const)]);
      replies.push({ who, type: message.type, reply, called: [...called] });
    }
  }
  return { schema: RequestSchema.options.map((option) => option.shape.type.value), replies };
}

const CHILD = "STEPCAPTURE_SENDERS_CHILD";

if (Bun.env[CHILD] === "1") {
  console.log(JSON.stringify(await heardByWorker()));
  process.exit(0);
}

const child = Bun.spawnSync(["bun", import.meta.path], {
  env: { ...Bun.env, [CHILD]: "1" },
  stdout: "pipe",
  stderr: "pipe",
});
if (child.exitCode !== 0) {
  throw new Error(`The service worker did not load on the fake chrome: ${child.stderr.toString()}`);
}
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- written by heardByWorker above.
const heard = JSON.parse(child.stdout.toString()) as Heard;

test("the table names every request of the schema", () => {
  const inSchema = heard.schema.toSorted();
  expect(Object.keys(MAY_SEND).toSorted()).toEqual(inSchema);
  expect(FROM_EXTENSION_PAGES.map(({ type }): string => type).toSorted()).toEqual(
    Object.entries(MAY_SEND)
      .filter(([, who]) => who === "the extension's pages")
      .map(([type]) => type)
      .toSorted(),
  );
});

test("isPageRequest lets a page send exactly what the table says", () => {
  for (const [type, who] of Object.entries(MAY_SEND)) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- isPageRequest reads the type alone.
    expect([type, isPageRequest({ type } as Request)]).toEqual([type, who === "a page"]);
  }
});

describe("the service worker refuses, and does nothing for, a request only its pages may send", () => {
  for (const { who, type, reply, called } of heard.replies.filter(
    (one) => one.who !== "the popup",
  )) {
    test(`${type} from ${who}`, () => {
      expect(reply).toEqual(REFUSED(type));
      expect(called).toEqual([]);
    });
  }
});

test("the same requests from the popup are not refused", () => {
  const fromPopup = heard.replies.filter((one) => one.who === "the popup");
  expect(fromPopup.map(({ type }) => type)).toEqual(FROM_EXTENSION_PAGES.map(({ type }) => type));
  for (const { type, reply } of fromPopup) {
    expect([type, reply]).not.toEqual([type, REFUSED(type)]);
  }
});
