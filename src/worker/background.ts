import { prettifyError } from "zod";

import { saveCard } from "../card/card-files.ts";
import { cardMasks, renderCard } from "../card/element-card.ts";
import { exportSession, exportState, forgetExport } from "../export/export.ts";
import type { Session, StepDraft } from "../export/session.ts";
import { done, RequestSchema } from "../messages.ts";
import type { Answer, Request, RequestType } from "../messages.ts";
import { heardFields } from "../screenshots/measure.ts";
import { captureFor, captureOfStep, stored } from "../screenshots/shots.ts";
import type { Capture } from "../screenshots/shots.ts";
import { loadSettings, readSettings, saveSettings } from "../settings/settings.ts";
import { deleteStep } from "./delete-step.ts";
import { endIfTabGone, navigation, tabExists } from "./recorded-tab.ts";
import "../export/settle-downloads.ts";
import {
  copyInActiveTab,
  pick,
  runShortcut,
  settleTyping,
  tellPage,
  unpick,
} from "./run-command.ts";
import { fromExtensionPage, isPageRequest } from "./senders.ts";
import type { PageRequest } from "./senders.ts";
import { forgetStepLost, lostWarning, saidIfLost, warnAgain } from "./step-lost.ts";
import { load, loadRun, messageOf, removeShots, save, saveNewRun, serial } from "./storage.ts";
import "./surface.ts";
import { widgetAction, widgetFor, widgetPlace } from "./widget.ts";

async function broadcast(session: Session, recording: boolean): Promise<void> {
  await tellPage(session.tabId, {
    type: "state",
    recording,
    maskValues: session.maskValues,
  }).catch(() => {
    // A tab closed, or a page without the recorder yet: a recorder asks its state as it starts (`status`).
  });
}

/** Adds a step to the recording, with the capture started for it when it arrived, if its period of recording lasts. */
function addStep(draft: StepDraft, capturing: Promise<Capture>, run: string | null): Promise<void> {
  return serial(async () => {
    const { session, run: now } = await loadRun();
    if (session === null || !session.recording || now !== run) {
      return;
    }
    const last = session.steps.at(-1);
    if (draft.kind === "navigate" && last?.kind === "navigate" && last.url === draft.url) {
      return;
    }
    const shot = await stored(capturing, session.maskValues);
    try {
      const current = (await load()) ?? session;
      await save({
        ...current,
        steps: [...current.steps, { ...draft, at: new Date().toISOString(), ...shot }],
      });
    } catch (error) {
      // A step that is not kept takes its screenshot with it; one storage refuses to remove goes when the recording is
      // cleared or another one starts (`removeShots`).
      if (shot.shot !== null) {
        await chrome.storage.local.remove(shot.shot).catch(() => null);
      }
      throw error;
    }
  });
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
  const run = await serial(async () => {
    await removeShots();
    await forgetExport();
    await forgetStepLost();
    return saveNewRun(session);
  });
  await broadcast(session, true);
  await addStep(navigation(tab), captureFor("navigate", tab.id), run);
}

async function stop(): Promise<void> {
  const asked = await loadRun();
  await settleTyping(asked.session);
  const session = await serial(async () => {
    const { session: current, run } = await loadRun();
    if (current === null) {
      throw new Error("No recording.");
    }
    // Asked in a period ended since (an earlier stop, or a clear and a start while the page was waited for).
    if (!current.recording || run !== asked.run) {
      return null;
    }
    const next: Session = { ...current, recording: false, endedAt: new Date().toISOString() };
    await save(next);
    return next;
  });
  if (session !== null) {
    await broadcast(session, false);
  }
}

/** Records again, on the tab the recording had; on the active tab when that one is gone. */
async function resume(): Promise<void> {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { session, moved, run } = await serial(async () => {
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
    await forgetExport();
    return { session: next, moved: !kept, run: await saveNewRun(next) };
  });
  await broadcast(session, true);
  if (moved && active !== undefined) {
    await addStep(navigation(active), captureFor("navigate", session.tabId), run);
  }
}

async function clear(): Promise<void> {
  await serial(async () => {
    // A recording that no longer reads must still be cleared; only its page then misses the news.
    const session = await load().catch(() => null);
    // `run` goes as hygiene: nothing reads it without a recording, and a start writes a new one with it.
    await chrome.storage.local.remove(["session", "run"]);
    await removeShots();
    await forgetExport();
    await forgetStepLost();
    if (session !== null) {
      await broadcast(session, false);
    }
  });
}

/** What the recorder of a page asks: only the frames of the recorded tab are heard; a card, only a top frame. */
async function handlePage(
  message: PageRequest,
  sender: chrome.runtime.MessageSender,
): Promise<Answer<RequestType>> {
  const capturing = message.type === "step" ? captureOfStep(message, sender) : null;
  const { session, run } = await loadRun();
  const heard = session !== null && sender.tab?.id === session.tabId;
  switch (message.type) {
    case "status": {
      const recording = heard && session.recording;
      return done(message.type, {
        recording,
        maskValues: await cardMasks(session),
        widget: heard ? await widgetFor(sender) : null,
      });
    }
    case "fields":
      return done(message.type, heardFields(message.round, message.report, sender));
    case "card":
      return done(message.type, await renderCard(message.card, message.box, sender, session));
    case "save-card":
      return done(message.type, await saveCard(message, sender));
    case "step": {
      if (heard && session.recording && capturing !== null) {
        await saidIfLost(session, addStep(message.step, capturing, run));
      }
      return done(message.type, null);
    }
    case "widget":
      return done(
        message.type,
        await widgetAction(message, sender, {
          pick,
          stop,
          resume,
          export: () => serial(exportSession),
        }),
      );
    case "widget-place":
      return done(message.type, await widgetPlace(message.place, sender));
    default: {
      const unknown: never = message;
      throw new Error(`Unknown request: ${JSON.stringify(unknown)}`);
    }
  }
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
    case "pick":
    case "unpick": {
      await (message.type === "pick" ? pick() : unpick());
      return done(message.type, null);
    }
    case "copy":
      return done(message.type, await copyInActiveTab());
    case "delete":
      return done(message.type, await deleteStep(message));
    case "get":
      return done(message.type, await endIfTabGone());
    case "step-lost":
      return done(message.type, await lostWarning());
    case "export":
      return done(message.type, await serial(exportSession));
    case "export-state":
      return done(message.type, await exportState());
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
  warnAgain(tabId);
  void loadRun().then(async ({ session, run }) => {
    if (session !== null && session.recording && session.tabId === tabId) {
      await saidIfLost(session, addStep(navigation(tab), captureFor("navigate", tabId), run));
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
  runShortcut(command, { recording: endIfTabGone, pick }).catch((error: unknown) => {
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
