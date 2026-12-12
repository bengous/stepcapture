import { ask, NoAnswerError } from "../ask.ts";
import { COPY_COMMAND, PICK_COMMAND } from "../commands.ts";
import type { Session, Step } from "../export/session.ts";
import type { Replies, RequestOf, RequestType } from "../messages.ts";
import { askAccess, chosenFolder } from "../settings/disk-folder.ts";
import { exportFailed, exportLine, PREPARING } from "./export-line.ts";
import { heldList } from "./held-press.ts";
import { askAtLoad, NO_ANSWER } from "./page-load.ts";
import { clearConfirmed } from "./panel.ts";
import { assignedKeys, keyElements } from "./shortcuts.ts";
import { stateLine } from "./step-line.ts";
import { lastShotIn, phasedItems, stepItems } from "./step-list.ts";

function find<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new TypeError(`Popup control ${selector} is missing.`);
  }
  return element;
}

const title = find("#title", HTMLHeadingElement);
const startForm = find("#start-form", HTMLFormElement);
const nameInput = find("#name", HTMLInputElement);
const maskInput = find("#mask", HTMLInputElement);
const sessionView = find("#session", HTMLElement);
const summary = find("#summary", HTMLSpanElement);
const steps = find("#steps", HTMLOListElement);
const stepsHold = heldList(steps);
const empty = find("#empty", HTMLParagraphElement);
const notice = find("#notice", HTMLParagraphElement);
const exported = find("#exported", HTMLParagraphElement);
const lostLine = find("#lost", HTMLParagraphElement);
const errorLine = find("#error", HTMLParagraphElement);
const tools = find("#tools", HTMLDivElement);
const startButton = find("#start", HTMLButtonElement);
const settingsProblem = find("#settings-problem", HTMLDivElement);
const copyButton = find("#copy", HTMLButtonElement);
const noAnswer = find("#no-answer", HTMLDivElement);
const noAnswerText = find("#no-answer-text", HTMLParagraphElement);
// The same page serves Chrome's side panel (`popup.html?surface=panel`), which stays open while the tester works: it
// does not close after starting a pointing, it groups the steps by phase and shows the last screenshot.
const inPanel = new URLSearchParams(location.search).get("surface") === "panel";
if (inPanel) {
  document.body.dataset["surface"] = "panel";
}
const showLastShot = inPanel ? lastShotIn(find("#last-shot", HTMLElement)) : null;
const buttons = {
  pick: find("#pick", HTMLButtonElement),
  export: find("#export", HTMLButtonElement),
  stop: find("#stop", HTMLButtonElement),
  resume: find("#resume", HTMLButtonElement),
  clear: find("#clear", HTMLButtonElement),
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const removeStep = (step: Step): void => {
  void run({ type: "delete", at: step.at, shot: step.shot }).then((shotLeft) => {
    // The step is deleted, its screenshot left in storage: the tester is told so, in red, as a refusal would be.
    if (typeof shotLeft === "string") {
      errorLine.textContent = shotLeft;
    }
  });
};

function showPill(text: string, state: "recording" | "ended" | "unreadable"): void {
  summary.hidden = false;
  summary.className = `pill ${state}`;
  summary.textContent = text;
}

function render(session: Session | null): void {
  showsRecording = true;
  startForm.hidden = session !== null;
  sessionView.hidden = session === null;
  if (session === null) {
    title.textContent = "Stepcapture";
    title.title = "";
    summary.hidden = true;
    stepsHold.draw(() => {
      steps.replaceChildren();
    });
    void showLastShot?.([]);
    return;
  }
  title.textContent = session.name === "" ? "Scénario sans nom" : session.name;
  // A long name is cut to the popup's width: it reads whole under the pointer.
  title.title = title.textContent;
  const count = session.steps.length;
  showPill(stateLine(session.recording, count), session.recording ? "recording" : "ended");
  buttons.pick.hidden = !session.recording;
  buttons.stop.hidden = !session.recording;
  buttons.resume.hidden = session.recording;
  buttons.export.hidden = session.recording;
  buttons.clear.hidden = false;
  empty.hidden = count > 0;
  stepsHold.draw(() => {
    steps.replaceChildren(...(inPanel ? phasedItems : stepItems)(session.steps, removeStep));
    steps.lastElementChild?.scrollIntoView({ block: "end" });
  });
  void showLastShot?.(session.steps);
}

/** A recording that does not read stays stored: the popup shows why and offers only Effacer, so starting cannot overwrite it. */
function renderUnreadable(error: unknown): void {
  showsRecording = false;
  exported.hidden = true;
  startForm.hidden = true;
  sessionView.hidden = false;
  title.textContent = "Stepcapture";
  title.title = "";
  showPill("Enregistrement illisible", "unreadable");
  for (const button of Object.values(buttons)) {
    button.hidden = button !== buttons.clear;
  }
  empty.hidden = true;
  stepsHold.draw(() => {
    steps.replaceChildren();
  });
  errorLine.textContent = `Cet enregistrement vient d'une version précédente de Stepcapture, ou il est abîmé : vous ne pouvez que l'effacer (Effacer). ${messageOf(error)}`;
}

async function refresh(): Promise<void> {
  try {
    render(await ask({ type: "get" }));
  } catch (error) {
    renderUnreadable(error);
  }
}

/** Says that a step of the recording was lost, for as long as the toolbar icon does. */
async function showLost(): Promise<void> {
  const lost = await ask({ type: "step-lost" }).catch((error: unknown) => {
    // The icon still says it: the popup only adds to it.
    console.warn("stepcapture: whether a step was lost does not read:", error);
    return null;
  });
  lostLine.hidden = lost === null;
  lostLine.textContent = lost ?? "";
}

/** The popup as it opens: the settings, then the recording, each asked again while the worker does not answer. */
async function open(): Promise<void> {
  try {
    await applySettings();
    render(await askAtLoad({ type: "get" }));
    await Promise.all([showExportState(), showLost()]);
  } catch (error) {
    if (error instanceof NoAnswerError) {
      renderNoAnswer(error);
    } else {
      renderUnreadable(error);
    }
  }
}

/** Sends a request, shows its error if any (after `failure`, what failed), then the session as it now stands. */
async function run<K extends RequestType>(
  message: RequestOf<K>,
  failure = "",
): Promise<Replies[K] | undefined> {
  errorLine.textContent = "";
  notice.textContent = "";
  try {
    const result = await ask(message);
    await refresh();
    return result;
  } catch (error) {
    errorLine.textContent = `${failure}${messageOf(error)}`;
    return undefined;
  }
}

/** Whether the popup shows a recording, which the export line is about: not on the unreadable or no-answer screen. */
let showsRecording = true;

function showExport(text: string, failed: boolean): void {
  const appears = exported.hidden !== false;
  exported.hidden = text === "" || !showsRecording;
  // The export's line takes room from the panel's steps: the last one stays in view.
  if (inPanel && appears && exported.hidden === false) {
    steps.scrollTop = steps.scrollHeight;
  }
  exported.className = failed ? "error" : "notice";
  exported.textContent = text;
}

let exportAsked = 0;

/** Shows the last export's state; of answers that cross, only the one to the latest question. */
async function showExportState(): Promise<void> {
  exportAsked += 1;
  const asked = exportAsked;
  try {
    const followed = await ask({ type: "export-state" });
    if (asked === exportAsked) {
      showExport(exportLine(followed), exportFailed(followed));
    }
  } catch (error) {
    if (asked === exportAsked) {
      showExport(`L'état de l'export ne se lit pas : ${messageOf(error)}`, true);
    }
  }
}

/**
 * Asks the browser for the folder chosen on disk again, which it forgets once no tab of the extension is open: it
 * asks only on a click, which the service worker never has. Whatever it answers, the export goes on, under Downloads
 * when the folder stays closed.
 */
async function openChosenFolder(): Promise<void> {
  try {
    const folder = await chosenFolder();
    if (folder !== null) {
      await askAccess(folder);
    }
  } catch (error) {
    console.warn("stepcapture: the chosen folder could not be asked for:", error);
  }
}

async function exportSession(): Promise<void> {
  showExport(PREPARING, false);
  await openChosenFolder();
  const started = await run({ type: "export" }, "L'export a échoué : ");
  if (started === undefined) {
    showExport("", false);
    return;
  }
  await showExportState();
}

/**
 * The mask checkbox starts as the settings say. Settings that do not read block starting, since every screenshot
 * and the export need them: the popup says so in one sentence and leads to the settings page, which rewrites them.
 */
async function applySettings(): Promise<void> {
  const read = await askAtLoad({ type: "getSettings" });
  if (read.readable) {
    maskInput.checked = read.settings.maskByDefault;
    return;
  }
  startButton.disabled = true;
  settingsProblem.hidden = false;
  settingsProblem.title = read.detail;
}

/** The worker did not answer as the popup opened: nothing works until it does, so only a retry is offered. */
function renderNoAnswer(error: unknown): void {
  showsRecording = false;
  exported.hidden = true;
  startForm.hidden = true;
  sessionView.hidden = true;
  noAnswer.hidden = false;
  tools.hidden = true;
  noAnswerText.textContent = NO_ANSWER;
  noAnswer.title = messageOf(error);
}

function showKey(button: HTMLButtonElement, keys: HTMLSpanElement, key: string): void {
  keys.replaceChildren(...(key === "" ? [] : keyElements(key)));
  button.title = key === "" ? "Aucun raccourci attribué" : key;
}

async function showShortcuts(): Promise<void> {
  const keys = await assignedKeys();
  showKey(buttons.pick, find("#pick-key", HTMLSpanElement), keys.get(PICK_COMMAND) ?? "");
  showKey(copyButton, find("#copy-key", HTMLSpanElement), keys.get(COPY_COMMAND) ?? "");
}

startForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (startButton.disabled) {
    return;
  }
  void run({ type: "start", name: nameInput.value.trim(), maskValues: maskInput.checked });
});
/** Closes the popup once the tester turns to the page or to the settings; the side panel stays open. */
function closePopup(): void {
  if (!inPanel) {
    globalThis.close();
  }
}

/** Starts pointing at an element of the page, for an expected result or for an element card. */
function pointInPage(type: "pick" | "copy"): void {
  void run({ type }).then((started) => {
    if (started !== undefined) {
      closePopup();
    }
  });
}

buttons.pick.addEventListener("click", () => {
  pointInPage("pick");
});
copyButton.addEventListener("click", () => {
  pointInPage("copy");
});
buttons.stop.addEventListener("click", () => void run({ type: "stop" }));
buttons.resume.addEventListener("click", () => void run({ type: "resume" }));
buttons.export.addEventListener("click", () => {
  void exportSession();
});
buttons.clear.addEventListener("click", () => {
  if (!inPanel || clearConfirmed(buttons.clear)) {
    void run({ type: "clear" });
  }
});
// The side panel stays open the whole test: Effacer goes to its foot, away from the buttons pressed during the test.
// It keeps the keyboard after "Pointer un résultat attendu": Esc there cancels the pointing in the page.
if (inPanel) {
  tools.append(buttons.clear);
  document.addEventListener("keydown", (event) => {
    // Only while a recording shows, during which it can point: the name field's Esc before a start asks nothing.
    if (event.key === "Escape" && showsRecording && buttons.pick.hidden !== true) {
      void ask({ type: "unpick" }).catch((error: unknown) => {
        console.warn("stepcapture: the pointing could not be cancelled:", error);
      });
    }
  });
}
for (const opener of [
  find("#settings", HTMLButtonElement),
  find("#fix-settings", HTMLButtonElement),
]) {
  opener.addEventListener("click", () => {
    void chrome.runtime.openOptionsPage().then(closePopup);
  });
}
chrome.storage.onChanged.addListener((changes) => {
  if ("session" in changes) {
    void refresh();
  }
  if ("export" in changes) {
    void showExportState();
  }
  if ("stepLost" in changes) {
    void showLost();
  }
});
find("#retry", HTMLButtonElement).addEventListener("click", () => {
  location.reload();
});
await Promise.all([open(), showShortcuts()]);
