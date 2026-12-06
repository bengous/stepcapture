import { ask } from "../ask.ts";
import { COPY_COMMAND, PICK_COMMAND } from "../commands.ts";
import { DEFAULT_SETTINGS } from "../settings/defaults.ts";
import type { ImageFormat, Settings, SettingsRead } from "../settings/defaults.ts";
import { checkFolder } from "../settings/folder.ts";
import { askAtLoad, NO_ANSWER } from "./page-load.ts";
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
const retry = find("#retry", HTMLButtonElement);
const shortcuts = find("#shortcuts", HTMLDivElement);

const COMMAND_LABELS: ReadonlyMap<string, string> = new Map([
  ["_execute_action", "Ouvrir Stepcapture"],
  [PICK_COMMAND, "Pointer un résultat attendu"],
  [COPY_COMMAND, "Capturer un élément"],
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

/** What storage holds, which a folder being typed and not yet valid leaves as it was. */
let stored: Settings = DEFAULT_SETTINGS;
let typing: ReturnType<typeof setTimeout> | undefined;
const TYPING_PAUSE_MS = 300;

/** The typed folder when it is valid; otherwise its reason stays shown and the stored folder is kept. */
function folderToSave(): string {
  const checked = checkFolder(folderInput.value);
  showFolderProblem(checked.ok ? "" : checked.reason);
  return checked.ok ? checked.folder : stored.folder;
}

/** Saves each setting as it stands; a field the tester is in is not rewritten with the reply. */
async function save(): Promise<void> {
  clearTimeout(typing);
  saved.textContent = "";
  const folderKept = !checkFolder(folderInput.value).ok;
  const folder = folderToSave();
  try {
    stored = await ask({
      type: "saveSettings",
      settings: { folder, maskByDefault: maskInput.checked, imageFormat: chosenFormat() },
    });
    loadError.textContent = "";
    loadError.title = "";
    saved.textContent = folderKept
      ? `Réglages enregistrés ; le dossier reste « ${stored.folder} » tant que le nouveau est refusé.`
      : "Réglages enregistrés.";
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
  let read: SettingsRead;
  try {
    read = await askAtLoad({ type: "getSettings" });
  } catch (error) {
    form.hidden = true;
    loadError.textContent = NO_ANSWER;
    loadError.title = messageOf(error);
    retry.hidden = false;
    return;
  }
  if (read.readable) {
    stored = read.settings;
    show(stored);
    return;
  }
  show(DEFAULT_SETTINGS);
  loadError.textContent =
    "Les réglages ne se lisent plus. Les valeurs par défaut sont affichées : changez-en une pour les enregistrer.";
  loadError.title = read.detail;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void save();
});
form.addEventListener("change", () => {
  void save();
});
folderInput.addEventListener("blur", () => {
  const checked = checkFolder(folderInput.value);
  if (checked.ok) {
    folderInput.value = checked.folder;
  }
});
folderInput.addEventListener("input", () => {
  clearTimeout(typing);
  if (checkFolder(folderInput.value).ok) {
    showFolderProblem("");
    typing = setTimeout(() => {
      void save();
    }, TYPING_PAUSE_MS);
  } else {
    folderToSave();
  }
});
retry.addEventListener("click", () => {
  location.reload();
});
find("#open-shortcuts", HTMLButtonElement).addEventListener("click", () => {
  void chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});
await Promise.all([load(), showShortcuts()]);
