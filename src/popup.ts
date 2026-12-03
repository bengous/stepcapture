import { ask } from "./ask.ts";
import type { Replies, RequestOf, RequestType } from "./messages.ts";
import type { Session, Step } from "./session.ts";

function find<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new TypeError(`Popup control ${selector} is missing.`);
  }
  return element;
}

const startForm = find("#start-form", HTMLFormElement);
const nameInput = find("#name", HTMLInputElement);
const maskInput = find("#mask", HTMLInputElement);
const sessionView = find("#session", HTMLElement);
const summary = find("#summary", HTMLParagraphElement);
const steps = find("#steps", HTMLOListElement);
const errorLine = find("#error", HTMLParagraphElement);
const buttons = {
  pick: find("#pick", HTMLButtonElement),
  stop: find("#stop", HTMLButtonElement),
  resume: find("#resume", HTMLButtonElement),
  export: find("#export", HTMLButtonElement),
  clear: find("#clear", HTMLButtonElement),
};

function stepLabel(step: Step): string {
  if (step.kind === "navigate") {
    return step.url;
  }
  const { name, text, tag } = step.target.description;
  const what = name || text.slice(0, 50) || tag;
  return step.kind === "expect" ? `${what} : ${step.note}` : what;
}

function stepItem(step: Step, index: number): HTMLLIElement {
  const item = document.createElement("li");
  const kind = document.createElement("span");
  kind.className = step.kind === "expect" ? "kind expect" : "kind";
  kind.textContent = step.kind;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "×";
  remove.title = "Supprimer cette étape";
  remove.addEventListener("click", () => {
    void run({ type: "delete", index });
  });
  item.append(kind, ` ${stepLabel(step)}`, remove);
  return item;
}

function render(session: Session | null): void {
  startForm.hidden = session !== null;
  sessionView.hidden = session === null;
  if (session === null) {
    return;
  }
  const state = session.recording ? "Enregistrement en cours" : "Enregistrement terminé";
  summary.textContent = `${session.name} · ${state} · ${String(session.steps.length)} étapes`;
  buttons.pick.hidden = !session.recording;
  buttons.stop.hidden = !session.recording;
  buttons.resume.hidden = session.recording;
  buttons.export.hidden = session.recording;
  steps.replaceChildren(...session.steps.map((step, index) => stepItem(step, index)));
  steps.lastElementChild?.scrollIntoView({ block: "end" });
}

/** A recording that does not read stays stored: the popup shows why and offers only Effacer, so starting cannot overwrite it. */
function renderUnreadable(error: unknown): void {
  startForm.hidden = true;
  sessionView.hidden = false;
  summary.textContent = "Enregistrement illisible";
  for (const button of Object.values(buttons)) {
    button.hidden = button !== buttons.clear;
  }
  steps.replaceChildren();
  errorLine.textContent = error instanceof Error ? error.message : String(error);
}

async function refresh(): Promise<void> {
  try {
    render(await ask({ type: "get" }));
  } catch (error) {
    renderUnreadable(error);
  }
}

/** Sends a request, shows its error if any, then the session as it now stands. */
async function run<K extends RequestType>(message: RequestOf<K>): Promise<Replies[K] | undefined> {
  errorLine.textContent = "";
  try {
    const result = await ask(message);
    await refresh();
    return result;
  } catch (error) {
    errorLine.textContent = error instanceof Error ? error.message : String(error);
    return undefined;
  }
}

async function exportSession(): Promise<void> {
  const result = await run({ type: "export" });
  if (result !== undefined) {
    summary.textContent = `Exporté : ${String(result.count)} fichiers dans Téléchargements/${result.folder}`;
  }
}

startForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void run({ type: "start", name: nameInput.value.trim(), maskValues: maskInput.checked });
});
buttons.pick.addEventListener("click", () => {
  void run({ type: "pick" }).then((started) => {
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
chrome.storage.onChanged.addListener((changes) => {
  if ("session" in changes) {
    void refresh();
  }
});
void refresh();
