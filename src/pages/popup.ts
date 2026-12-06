import { ask, NoAnswerError } from "../ask.ts";
import { COPY_COMMAND, PICK_COMMAND } from "../commands.ts";
import type { Session, Step } from "../export/session.ts";
import type { Replies, RequestOf, RequestType } from "../messages.ts";
import { askAtLoad, NO_ANSWER } from "./page-load.ts";
import { assignedKeys, keyElements } from "./shortcuts.ts";
import { stepLine } from "./step-line.ts";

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
const empty = find("#empty", HTMLParagraphElement);
const notice = find("#notice", HTMLParagraphElement);
const exported = find("#exported", HTMLParagraphElement);
const errorLine = find("#error", HTMLParagraphElement);
const tools = find("#tools", HTMLDivElement);
const startButton = find("#start", HTMLButtonElement);
const settingsProblem = find("#settings-problem", HTMLDivElement);
const copyButton = find("#copy", HTMLButtonElement);
const noAnswer = find("#no-answer", HTMLDivElement);
const noAnswerText = find("#no-answer-text", HTMLParagraphElement);
const buttons = {
  pick: find("#pick", HTMLButtonElement),
  export: find("#export", HTMLButtonElement),
  stop: find("#stop", HTMLButtonElement),
  resume: find("#resume", HTMLButtonElement),
  clear: find("#clear", HTMLButtonElement),
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function stepItem(step: Step, index: number): HTMLLIElement {
  const item = document.createElement("li");
  const kind = document.createElement("span");
  kind.className = step.kind === "expect" ? "kind expect" : "kind";
  kind.textContent = step.kind;
  const { what, detail } = stepLine(step);
  const text = document.createElement("span");
  text.className = "what";
  text.textContent = what;
  if (detail !== "") {
    const sub = document.createElement("span");
    sub.className = "detail";
    sub.textContent = detail;
    text.append(sub);
  }
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "×";
  remove.title = `Supprimer l'étape ${String(index + 1)}`;
  remove.addEventListener("click", () => {
    void run({ type: "delete", index });
  });
  item.append(kind, text, remove);
  return item;
}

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
    summary.hidden = true;
    return;
  }
  title.textContent = session.name === "" ? "Scénario sans nom" : session.name;
  const count = session.steps.length;
  const counted = `${String(count)} ${count <= 1 ? "étape" : "étapes"}`;
  showPill(
    session.recording ? `Enregistre · ${counted}` : `Terminé · ${counted}`,
    session.recording ? "recording" : "ended",
  );
  buttons.pick.hidden = !session.recording;
  buttons.stop.hidden = !session.recording;
  buttons.resume.hidden = session.recording;
  buttons.export.hidden = session.recording;
  buttons.clear.hidden = false;
  empty.hidden = count > 0;
  steps.replaceChildren(...session.steps.map((step, index) => stepItem(step, index)));
  steps.lastElementChild?.scrollIntoView({ block: "end" });
}

/** A recording that does not read stays stored: the popup shows why and offers only Effacer, so starting cannot overwrite it. */
function renderUnreadable(error: unknown): void {
  showsRecording = false;
  exported.hidden = true;
  startForm.hidden = true;
  sessionView.hidden = false;
  title.textContent = "Stepcapture";
  showPill("Enregistrement illisible", "unreadable");
  for (const button of Object.values(buttons)) {
    button.hidden = button !== buttons.clear;
  }
  empty.hidden = true;
  steps.replaceChildren();
  errorLine.textContent = `Cet enregistrement vient d'une version précédente de Stepcapture, ou il est abîmé : vous ne pouvez que l'effacer (Effacer). ${messageOf(error)}`;
}

async function refresh(): Promise<void> {
  try {
    render(await ask({ type: "get" }));
  } catch (error) {
    renderUnreadable(error);
  }
}

/** The popup as it opens: the settings, then the recording, each asked again while the worker does not answer. */
async function open(): Promise<void> {
  try {
    await applySettings();
    render(await askAtLoad({ type: "get" }));
    await showExportState();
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

const AGAIN = "L'enregistrement est conservé : « Valider et exporter » le relance.";
const PREPARING = "Préparation de l'export…";

/** Whether the popup shows a recording, which the export line is about: not on the unreadable or no-answer screen. */
let showsRecording = true;

function showExport(text: string, failed: boolean): void {
  exported.hidden = text === "" || !showsRecording;
  exported.className = failed ? "error" : "notice";
  exported.textContent = text;
}

/** What became of the last export, as the browser says: a dialog may hold it, and the tester may cancel it. */
function exportLine(followed: Replies["export-state"]): string {
  if (followed === null) {
    return "";
  }
  if (followed === "preparing") {
    return PREPARING;
  }
  const { file, arrival } = followed;
  switch (arrival.state) {
    case "saving":
      return `Export en cours vers Téléchargements/${file} : le navigateur peut demander où l'enregistrer.`;
    case "complete":
      return `Exporté : ${arrival.path}`;
    case "interrupted":
      return arrival.error === "USER_CANCELED"
        ? `Export annulé : le fichier n'a pas été enregistré. ${AGAIN}`
        : `L'export a échoué (${arrival.error}) : le fichier n'a pas été enregistré. ${AGAIN}`;
    default: {
      const unknown: never = arrival;
      throw new Error(`Unknown download state: ${JSON.stringify(unknown)}`);
    }
  }
}

let exportAsked = 0;

/** Shows the last export's state; of answers that cross, only the one to the latest question. */
async function showExportState(): Promise<void> {
  exportAsked += 1;
  const asked = exportAsked;
  try {
    const followed = await ask({ type: "export-state" });
    if (asked === exportAsked) {
      showExport(
        exportLine(followed),
        followed !== null && followed !== "preparing" && followed.arrival.state === "interrupted",
      );
    }
  } catch (error) {
    if (asked === exportAsked) {
      showExport(`L'état de l'export ne se lit pas : ${messageOf(error)}`, true);
    }
  }
}

async function exportSession(): Promise<void> {
  showExport(PREPARING, false);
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
buttons.pick.addEventListener("click", () => {
  void run({ type: "pick" }).then((started) => {
    if (started !== undefined) {
      globalThis.close();
    }
  });
});
copyButton.addEventListener("click", () => {
  void run({ type: "copy" }).then((started) => {
    if (started !== undefined) {
      globalThis.close();
    }
  });
});
buttons.stop.addEventListener("click", () => void run({ type: "stop" }));
buttons.resume.addEventListener("click", () => void run({ type: "resume" }));
buttons.export.addEventListener("click", () => {
  void exportSession();
});
buttons.clear.addEventListener("click", () => void run({ type: "clear" }));
for (const opener of [
  find("#settings", HTMLButtonElement),
  find("#fix-settings", HTMLButtonElement),
]) {
  opener.addEventListener("click", () => {
    void chrome.runtime.openOptionsPage().then(() => globalThis.close());
  });
}
chrome.storage.onChanged.addListener((changes) => {
  if ("session" in changes) {
    void refresh();
  }
  if ("export" in changes) {
    void showExportState();
  }
});
find("#retry", HTMLButtonElement).addEventListener("click", () => {
  location.reload();
});
await Promise.all([open(), showShortcuts()]);
