import { prettifyError } from "zod";

import { PICK_COMMAND, RequestSchema } from "./messages.ts";
import type {
  Answer,
  ExportFile,
  PageMessage,
  Replies,
  Request,
  RequestType,
  StoredShots,
} from "./messages.ts";
import { folderName, sessionMarkdown, shotFile } from "./report.ts";
import type { NavigationDraft, Session, Shot, ShotKey, StepDraft } from "./session.ts";
import { load, removeShots, save } from "./storage.ts";

const SHOT_DELAY_MS = 350;
// Chrome refuses more than two captureVisibleTab calls per second.
const SHOT_SPACING_MS = 600;

let chain: Promise<unknown> = Promise.resolve();
let lastShotAt = 0;

/** Runs tasks one after another: steps arrive faster than a screenshot and a storage write complete. */
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task);
  chain = run.catch(() => {});
  return run;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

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

/**
 * One capture of the visible tab, spaced from the previous one. A capture during a repaint can fail with "image
 * readback failed": the caller tries once more.
 */
async function capture(windowId: number): Promise<string> {
  await sleep(Math.max(0, lastShotAt + SHOT_SPACING_MS - Date.now()));
  lastShotAt = Date.now();
  return chrome.tabs.captureVisibleTab(windowId, { format: "png" });
}

async function screenshot(tabId: number): Promise<Shot> {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.active) {
      return { shot: null, shotError: "the recorded tab was not the visible one" };
    }
    const dataUrl = await capture(tab.windowId).catch(() => capture(tab.windowId));
    const shot: ShotKey = `shot:${crypto.randomUUID()}`;
    await chrome.storage.local.set<StoredShots>({ [shot]: dataUrl });
    return { shot, shotError: null };
  } catch (error) {
    return { shot: null, shotError: messageOf(error) };
  }
}

function addStep(draft: StepDraft): Promise<void> {
  return serial(async () => {
    const session = await load();
    if (session === null || !session.recording) {
      return;
    }
    const last = session.steps.at(-1);
    if (draft.kind === "navigate" && last?.kind === "navigate" && last.url === draft.url) {
      return;
    }
    await sleep(SHOT_DELAY_MS);
    const shot = await screenshot(session.tabId);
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
  await addStep(navigation(tab));
}

async function setRecording(recording: boolean): Promise<void> {
  const session = await serial(async () => {
    const current = await load();
    if (current === null) {
      throw new Error("No recording.");
    }
    const next: Session = recording
      ? { ...current, recording: true, endedAt: null }
      : { ...current, recording: false, endedAt: new Date().toISOString() };
    await save(next);
    return next;
  });
  await broadcast(session, recording);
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

function sessionJson(session: Session): string {
  const steps = session.steps.map((step, index) => ({
    ...step,
    shot: step.shot === null ? null : shotFile(index),
  }));
  return JSON.stringify({ ...session, steps }, null, 2);
}

async function build(): Promise<Replies["build"]> {
  const session = await load();
  if (session === null) {
    throw new Error("No recording to export.");
  }
  const folder = `stepcapture/${folderName(session)}`;
  const shots = await chrome.storage.local.get<StoredShots>(
    session.steps.flatMap((step) => (step.shot === null ? [] : [step.shot])),
  );
  const files: ExportFile[] = [
    {
      filename: `${folder}/steps.md`,
      url: `data:text/markdown;charset=utf-8,${encodeURIComponent(sessionMarkdown(session))}`,
    },
    {
      filename: `${folder}/steps.json`,
      url: `data:application/json;charset=utf-8,${encodeURIComponent(sessionJson(session))}`,
    },
  ];
  for (const [index, step] of session.steps.entries()) {
    const dataUrl = step.shot === null ? undefined : shots[step.shot];
    if (dataUrl !== undefined) {
      files.push({ filename: `${folder}/${shotFile(index)}`, url: dataUrl });
    }
  }
  return { folder, files };
}

async function exportSession(): Promise<Replies["export"]> {
  const { folder, files } = await build();
  for (const file of files) {
    await chrome.downloads.download({
      url: file.url,
      filename: file.filename,
      saveAs: false,
      conflictAction: "uniquify",
    });
  }
  return { folder, count: files.length };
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
  const session = await load();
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

async function handle(
  message: Request,
  sender: chrome.runtime.MessageSender,
): Promise<Answer<RequestType>> {
  switch (message.type) {
    case "status": {
      const session = await load();
      const mine = session !== null && session.recording && sender.tab?.id === session.tabId;
      return done(message.type, { recording: mine, maskValues: session?.maskValues === true });
    }
    case "step": {
      const session = await load();
      if (session !== null && sender.tab?.id === session.tabId) {
        await addStep(message.step);
      }
      return done(message.type, null);
    }
    case "start": {
      await start(message.name, message.maskValues);
      return done(message.type, null);
    }
    case "stop":
    case "resume": {
      await setRecording(message.type === "resume");
      return done(message.type, null);
    }
    case "pick": {
      await pick();
      return done(message.type, null);
    }
    case "delete": {
      await deleteStep(message.index);
      return done(message.type, null);
    }
    case "get":
      return done(message.type, await serial(load));
    case "build":
      return done(message.type, await build());
    case "export":
      return done(message.type, await exportSession());
    case "clear": {
      await clear();
      return done(message.type, null);
    }
    default: {
      const unknown: never = message;
      throw new Error(`Unknown request: ${JSON.stringify(unknown)}`);
    }
  }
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
      await addStep(navigation(tab));
    }
  });
});

chrome.commands.onCommand.addListener((command) => {
  if (command === PICK_COMMAND) {
    pick().catch((error: unknown) => {
      console.warn("stepcapture:", error);
    });
  }
});

// The CSP refuses an evaluated string without stopping the caller, which may catch the error and go on (zod does,
// unless it runs jitless): the refusal is logged, where the end-to-end check reads it.
addEventListener("securitypolicyviolation", (event) => {
  if (event instanceof SecurityPolicyViolationEvent) {
    console.error(`stepcapture: refused by the CSP (${event.violatedDirective})`);
  }
});
