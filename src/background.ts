import { prettifyError } from "zod";

import { renderCard, saveCard } from "./element-card.ts";
import { build, exportSession } from "./export.ts";
import { RequestSchema } from "./messages.ts";
import type { Answer, PageMessage, Replies, Request, RequestOf, RequestType } from "./messages.ts";
import { activeTabId, pointToCopy, runShortcut } from "./run-command.ts";
import type { NavigationDraft, Session, StepDraft } from "./session.ts";
import { loadSettings, readSettings, saveSettings } from "./settings.ts";
import { captureFor, stored } from "./shots.ts";
import { load, removeShots, save } from "./storage.ts";

let chain: Promise<unknown> = Promise.resolve();

/** Runs tasks one after another: steps arrive faster than a screenshot and a storage write complete. */
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task);
  chain = run.catch(() => {});
  return run;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

async function tellPage(tabId: number, message: PageMessage, frameId?: number): Promise<void> {
  await (frameId === undefined
    ? chrome.tabs.sendMessage<PageMessage>(tabId, message)
    : chrome.tabs.sendMessage<PageMessage>(tabId, message, { frameId }));
}

async function broadcast(session: Session, recording: boolean): Promise<void> {
  await tellPage(session.tabId, {
    type: "state",
    recording,
    maskValues: session.maskValues,
  }).catch(() => {});
}

/** Adds a step to the recording, with the capture started for it when it arrived. */
function addStep(draft: StepDraft, capturing: Promise<string>): Promise<void> {
  return serial(async () => {
    const session = await load();
    if (session === null || !session.recording) {
      return;
    }
    const last = session.steps.at(-1);
    if (draft.kind === "navigate" && last?.kind === "navigate" && last.url === draft.url) {
      return;
    }
    const shot = await stored(capturing);
    const current = (await load()) ?? session;
    await save({
      ...current,
      steps: [...current.steps, { ...draft, at: new Date().toISOString(), ...shot }],
    });
  });
}

function navigation(tab: Pick<chrome.tabs.Tab, "url" | "title">): NavigationDraft {
  return {
    kind: "navigate",
    url: tab.url ?? "",
    title: tab.title ?? "",
    frameUrl: null,
    target: null,
    note: "",
  };
}

async function start(name: string, maskValues: boolean): Promise<void> {
  // Every screenshot and the export read the settings: a recording that could keep neither does not start.
  await loadSettings();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
    throw new Error("No tab to record.");
  }
  const session: Session = {
    name,
    startedAt: new Date().toISOString(),
    endedAt: null,
    maskValues,
    tabId: tab.id,
    recording: true,
    steps: [],
  };
  await serial(async () => {
    await removeShots();
    await save(session);
  });
  await broadcast(session, true);
  await addStep(navigation(tab), captureFor("navigate", tab.id, tab));
}

function tabExists(tabId: number): Promise<boolean> {
  return chrome.tabs.get(tabId).then(
    () => true,
    () => false,
  );
}

/** The recording, ended first when its tab is gone: nothing reaches it then, and a tab id does not outlive the browser. */
function endIfTabGone(): Promise<Session | null> {
  return serial(async () => {
    const session = await load();
    if (session === null || !session.recording || (await tabExists(session.tabId))) {
      return session;
    }
    const ended: Session = { ...session, recording: false, endedAt: new Date().toISOString() };
    await save(ended);
    return ended;
  });
}

async function stop(): Promise<void> {
  const session = await serial(async () => {
    const current = await load();
    if (current === null) {
      throw new Error("No recording.");
    }
    const next: Session = { ...current, recording: false, endedAt: new Date().toISOString() };
    await save(next);
    return next;
  });
  await broadcast(session, false);
}

/** Records again, on the tab the recording had; on the active tab when that one is gone. */
async function resume(): Promise<void> {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { session, moved } = await serial(async () => {
    const current = await load();
    if (current === null) {
      throw new Error("No recording.");
    }
    const kept = await tabExists(current.tabId);
    if (!kept && active?.id === undefined) {
      throw new Error("No tab to record.");
    }
    const next: Session = {
      ...current,
      recording: true,
      endedAt: null,
      tabId: kept ? current.tabId : (active?.id ?? current.tabId),
    };
    await save(next);
    return { session: next, moved: !kept };
  });
  await broadcast(session, true);
  if (moved && active !== undefined) {
    await addStep(navigation(active), captureFor("navigate", session.tabId, active));
  }
}

function deleteStep(index: number): Promise<void> {
  return serial(async () => {
    const session = await load();
    const removed = session?.steps[index];
    if (session === null || removed === undefined) {
      throw new Error(`No step ${String(index + 1)}.`);
    }
    if (removed.shot !== null) {
      await chrome.storage.local.remove(removed.shot);
    }
    await save({ ...session, steps: session.steps.toSpliced(index, 1) });
  });
}

async function clear(): Promise<void> {
  await serial(async () => {
    // A recording that no longer reads must still be cleared; only its page then misses the news.
    const session = await load().catch(() => null);
    await chrome.storage.local.remove("session");
    await removeShots();
    if (session !== null) {
      await broadcast(session, false);
    }
  });
}

async function pick(): Promise<void> {
  const session = await endIfTabGone();
  if (session === null || !session.recording) {
    throw new Error("Start a recording first.");
  }
  await chrome.tabs.update(session.tabId, { active: true });
  await tellPage(session.tabId, { type: "pick" }, 0);
}

/** Ties a reply to the request it answers: `result` is checked against what that request type promises. */
function done<K extends RequestType>(_type: K, result: Replies[K]): Answer<K> {
  return { ok: true, result };
}

type PageRequest = RequestOf<"status" | "step" | "card" | "save-card">;

function isPageRequest(message: Request): message is PageRequest {
  return ["status", "step", "card", "save-card"].includes(message.type);
}

/** A card masks typed values as the recording does, in any tab; with no recording, as the settings say. */
async function masks(session: Session | null): Promise<boolean> {
  if (session !== null) {
    return session.maskValues;
  }
  return loadSettings().then(
    (settings) => settings.maskByDefault,
    () => true,
  );
}

/** What the recorder of a page asks: only the frames of the recorded tab are heard; a card, only a top frame. */
async function handlePage(
  message: PageRequest,
  sender: chrome.runtime.MessageSender,
): Promise<Answer<RequestType>> {
  const { tab } = sender;
  const capturing =
    message.type === "step" && tab?.id !== undefined
      ? captureFor(message.step.kind, tab.id, tab)
      : null;
  const session = await load();
  const heard = session !== null && tab?.id === session.tabId;
  switch (message.type) {
    case "status": {
      const recording = heard && session.recording;
      return done(message.type, { recording, maskValues: await masks(session) });
    }
    case "card":
      return done(message.type, await renderCard(message.card, message.box, sender));
    case "save-card":
      return done(message.type, await saveCard(message, sender));
    case "step": {
      if (heard && session.recording && capturing !== null) {
        await addStep(message.step, capturing);
      }
      return done(message.type, null);
    }
    default: {
      const unknown: never = message;
      throw new Error(`Unknown request: ${JSON.stringify(unknown)}`);
    }
  }
}

/** The popup or the settings page: a content script shares the extension's id but sends from the page's URL. */
function fromExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  return sender.url?.startsWith(chrome.runtime.getURL("")) === true;
}

/** What the popup and the settings page ask. */
async function handleExtensionPage(
  message: Exclude<Request, PageRequest>,
): Promise<Answer<RequestType>> {
  switch (message.type) {
    case "start": {
      await start(message.name, message.maskValues);
      return done(message.type, null);
    }
    case "stop": {
      await stop();
      return done(message.type, null);
    }
    case "resume": {
      await resume();
      return done(message.type, null);
    }
    case "pick": {
      await pick();
      return done(message.type, null);
    }
    case "copy": {
      await pointToCopy(await activeTabId(), tellPage);
      return done(message.type, null);
    }
    case "delete": {
      await deleteStep(message.index);
      return done(message.type, null);
    }
    case "get":
      return done(message.type, await endIfTabGone());
    case "build":
      return done(message.type, await build());
    case "export":
      return done(message.type, await exportSession());
    case "clear": {
      await clear();
      return done(message.type, null);
    }
    case "getSettings":
      return done(message.type, await readSettings());
    case "saveSettings":
      return done(message.type, await saveSettings(message.settings));
    default: {
      const unknown: never = message;
      throw new Error(`Unknown request: ${JSON.stringify(unknown)}`);
    }
  }
}

async function handle(
  message: Request,
  sender: chrome.runtime.MessageSender,
): Promise<Answer<RequestType>> {
  if (isPageRequest(message)) {
    return handlePage(message, sender);
  }
  if (!fromExtensionPage(sender)) {
    throw new Error(`Only the extension's own pages may ask for ${message.type}.`);
  }
  return await handleExtensionPage(message);
}

chrome.runtime.onMessage.addListener(
  (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    respond: (reply: Answer<RequestType>) => void,
  ) => {
    const request = RequestSchema.safeParse(message);
    if (!request.success) {
      respond({ ok: false, error: `Not a request: ${prettifyError(request.error)}` });
      return false;
    }
    handle(request.data, sender).then(respond, (error: unknown) => {
      respond({ ok: false, error: messageOf(error) });
    });
    return true;
  },
);

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status !== "complete" && (change.url === undefined || tab.status !== "complete")) {
    return;
  }
  void load().then(async (session) => {
    if (session !== null && session.recording && session.tabId === tabId) {
      await addStep(navigation(tab), captureFor("navigate", tabId, tab));
    }
  });
});

function endWhenTabGone(): void {
  endIfTabGone().catch((error: unknown) => {
    console.warn("stepcapture:", error);
  });
}

chrome.tabs.onRemoved.addListener(endWhenTabGone);
chrome.runtime.onStartup.addListener(endWhenTabGone);

chrome.commands.onCommand.addListener((command) => {
  runShortcut(command, { recording: endIfTabGone, pick, tellPage }).catch((error: unknown) => {
    console.warn("stepcapture:", error);
  });
});

// The CSP refuses an evaluated string without stopping the caller, which may catch the error and go on (zod does,
// unless it runs jitless): the refusal is logged, where the end-to-end check reads it.
addEventListener("securitypolicyviolation", (event) => {
  if (event instanceof SecurityPolicyViolationEvent) {
    console.error(`stepcapture: refused by the CSP (${event.violatedDirective})`);
  }
});
