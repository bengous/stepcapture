import { ask } from "./ask.ts";
import { PICK_COMMAND } from "./commands.ts";
import { DEFAULT_SETTINGS } from "./defaults.ts";
import type { ImageFormat, Settings } from "./defaults.ts";
import { checkFolder } from "./folder.ts";
import { keyElements } from "./shortcuts.ts";

function find<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new TypeError(`Settings control ${selector} is missing.`);
  }
  return element;
}

const form = find("#settings-form", HTMLFormElement);
const folderInput = find("#folder", HTMLInputElement);
const folderError = find("#folder-error", HTMLParagraphElement);
const maskInput = find("#mask", HTMLInputElement);
const loadError = find("#load-error", HTMLParagraphElement);
const saved = find("#saved", HTMLParagraphElement);
const shortcuts = find("#shortcuts", HTMLDivElement);

const COMMAND_LABELS: ReadonlyMap<string, string> = new Map([
  ["_execute_action", "Ouvrir Stepcapture"],
  [PICK_COMMAND, "Pointer un résultat attendu"],
]);

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function formatInput(format: ImageFormat): HTMLInputElement {
  return find(`input[name="format"][value="${format}"]`, HTMLInputElement);
}

function chosenFormat(): ImageFormat {
  return formatInput("jpeg").checked ? "jpeg" : "png";
}

function show(settings: Settings): void {
  folderInput.value = settings.folder;
  maskInput.checked = settings.maskByDefault;
  formatInput(settings.imageFormat).checked = true;
}

function showFolderProblem(reason: string): void {
  folderError.textContent = reason;
  folderInput.setAttribute("aria-invalid", reason === "" ? "false" : "true");
}

async function save(): Promise<void> {
  saved.textContent = "";
  const checked = checkFolder(folderInput.value);
  showFolderProblem(checked.ok ? "" : checked.reason);
  if (!checked.ok) {
    saved.textContent = "";
    return;
  }
  try {
    const stored = await ask({
      type: "saveSettings",
      settings: {
        folder: folderInput.value,
        maskByDefault: maskInput.checked,
        imageFormat: chosenFormat(),
      },
    });
    show(stored);
    loadError.textContent = "";
    saved.textContent = "Réglages enregistrés.";
  } catch (error) {
    loadError.textContent = `Réglages non enregistrés : ${messageOf(error)}`;
  }
}

async function showShortcuts(): Promise<void> {
  const commands = await chrome.commands.getAll();
  shortcuts.replaceChildren(
    ...commands.map(({ name = "", description = "", shortcut = "" }) => {
      const row = document.createElement("div");
      row.className = "row";
      row.dataset["command"] = name;
      const label = document.createElement("span");
      label.textContent = COMMAND_LABELS.get(name) ?? (description || name);
      const value = document.createElement("span");
      if (shortcut === "") {
        value.className = "unassigned";
        value.textContent = "Aucun raccourci attribué";
      } else {
        value.className = "keys";
        value.append(...keyElements(shortcut));
      }
      row.append(label, value);
      return row;
    }),
  );
}

async function load(): Promise<void> {
  try {
    show(await ask({ type: "getSettings" }));
  } catch (error) {
    show(DEFAULT_SETTINGS);
    loadError.textContent = `Réglages illisibles, les valeurs par défaut sont affichées et un changement les enregistre : ${messageOf(error)}`;
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void save();
});
form.addEventListener("change", () => {
  void save();
});
folderInput.addEventListener("input", () => {
  const checked = checkFolder(folderInput.value);
  showFolderProblem(checked.ok ? "" : checked.reason);
});
find("#open-shortcuts", HTMLButtonElement).addEventListener("click", () => {
  void chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});
await Promise.all([load(), showShortcuts()]);
