// Mutations of who may ask the service worker what, each with the unit test that must see it:
// `bun run bench mutate bench/mutations/senders.ts`.
import type { Mutation } from "../mutation.ts";

const SENDERS = "unit:src/worker/senders.test.ts";

export const mutations: readonly Mutation[] = [
  {
    name: "the service worker answers any sender",
    file: "src/worker/background.ts",
    from: "if (!fromExtensionPage(sender)) {",
    to: "if (false) {",
    checks: [SENDERS],
  },
  {
    name: "a page's content script taken for one of the extension's pages",
    file: "src/worker/senders.ts",
    from: 'return sender.url?.startsWith(chrome.runtime.getURL("")) === true;',
    to: "return sender.id !== undefined;",
    checks: [SENDERS],
  },
  {
    name: "the extension's own pages refused",
    file: "src/worker/senders.ts",
    from: 'return sender.url?.startsWith(chrome.runtime.getURL("")) === true;',
    to: "return false;",
    checks: [SENDERS],
  },
  {
    name: "a page may ask for the recording",
    file: "src/worker/senders.ts",
    from: '  "widget-place",\n]);',
    to: '  "widget-place",\n  "get",\n]);',
    checks: [SENDERS],
  },
  {
    name: "a page may ask whether a step was lost",
    file: "src/worker/senders.ts",
    from: '  "widget-place",\n]);',
    to: '  "widget-place",\n  "step-lost",\n]);',
    checks: [SENDERS],
  },
  {
    name: "a page may ask how the export goes",
    file: "src/worker/senders.ts",
    from: '  "widget-place",\n]);',
    to: '  "widget-place",\n  "export-state",\n]);',
    checks: [SENDERS],
  },
];
