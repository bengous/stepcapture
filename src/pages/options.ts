import { ask } from "../ask.ts";
import { COPY_COMMAND, PICK_COMMAND } from "../commands.ts";
import { DEFAULT_SETTINGS } from "../settings/defaults.ts";
import { SURFACES } from "../settings/defaults.ts";
import type { ImageFormat, Settings, SettingsRead, Surface } from "../settings/defaults.ts";
import { chosenFolder, forgetFolder, keepFolder } from "../settings/disk-folder.ts";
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
const cleanShotsInput = find("#clean-shots", HTMLInputElement);
const loadError = find("#load-error", HTMLParagraphElement);
const saved = find("#saved", HTMLParagraphElement);
const retry = find("#retry", HTMLButtonElement);
const shortcuts = find("#shortcuts", HTMLDivElement);
const diskFolder = find("#disk-folder", HTMLParagraphElement);
const diskError = find("#disk-error", HTMLParagraphElement);
const chooseFolder = find("#choose-folder", HTMLButtonElement);
const forgetButton = find("#forget-folder", HTMLButtonElement);
const surfaceHint = find("#surface-hint", HTMLElement);

/** What each place does, under the choice: what the toolbar icon opens, and what stays on screen. */
const SURFACE_HINTS: Readonly<Record<Surface, string>> = {
  panel:
    "L'icône et son raccourci ouvrent le panneau de Chrome, qui reste ouvert pendant que vous testez ; une seconde pression le ferme. Son côté se règle dans Chrome, sa largeur en tirant son bord. Il prend sa largeur à la page, et donc aux captures : choisissez le widget pour enregistrer la page dans toute sa largeur.",
  popup: "L'icône ouvre une petite fenêtre, qui se ferme dès que vous cliquez dans la page.",
  widget:
    "L'icône ouvre la petite fenêtre pour démarrer ; pendant l'enregistrement, un widget reste sur la page, que vous déplacez à la souris et repliez en pastille. Il n'apparaît sur aucune capture.",
};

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

function surfaceInput(surface: Surface): HTMLInputElement {
  return find(`input[name="surface"][value="${surface}"]`, HTMLInputElement);
}

function chosenSurface(): Surface {
  return SURFACES.find((surface) => surfaceInput(surface).checked) ?? DEFAULT_SETTINGS.surface;
}

function showSurfaceHint(): void {
  surfaceHint.textContent = SURFACE_HINTS[chosenSurface()];
}

function show(settings: Settings): void {
  surfaceInput(settings.surface).checked = true;
  showSurfaceHint();
  folderInput.value = settings.folder;
  maskInput.checked = settings.maskByDefault;
  formatInput(settings.imageFormat).checked = true;
  cleanShotsInput.checked = settings.cleanShots;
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
      settings: {
        folder,
        maskByDefault: maskInput.checked,
        imageFormat: chosenFormat(),
        cleanShots: cleanShotsInput.checked,
        surface: chosenSurface(),
      },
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

/** The folder chosen on disk, by its name: the browser gives no path. */
async function showDiskFolder(): Promise<void> {
  if (typeof globalThis.window.showDirectoryPicker !== "function") {
    chooseFolder.disabled = true;
    diskError.textContent =
      "Ce navigateur ne propose pas de choisir un dossier. Dans Brave, activez brave://flags/#file-system-access-api puis relancez-le.";
  }
  let folder: FileSystemDirectoryHandle | null;
  try {
    folder = await chosenFolder();
  } catch (error) {
    diskFolder.textContent = "Le dossier choisi ne se lit pas.";
    diskError.textContent = messageOf(error);
    return;
  }
  diskFolder.textContent =
    folder === null
      ? "Aucun : l'export va sous Téléchargements."
      : `« ${folder.name} » : l'export y est écrit.`;
  forgetButton.hidden = folder === null;
}

/** Opens the browser's folder picker; a picker closed without a choice changes nothing. */
async function pickFolder(): Promise<void> {
  const picker = globalThis.window.showDirectoryPicker;
  if (picker === undefined) {
    return;
  }
  diskError.textContent = "";
  try {
    await keepFolder(
      await picker({ id: "stepcapture-export", mode: "readwrite", startIn: "downloads" }),
    );
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) {
      diskError.textContent = `Dossier non choisi : ${messageOf(error)}`;
    }
  }
  await showDiskFolder();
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
  showSurfaceHint();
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
chooseFolder.addEventListener("click", () => {
  void pickFolder();
});
forgetButton.addEventListener("click", () => {
  diskError.textContent = "";
  void forgetFolder().then(showDiskFolder, (error: unknown) => {
    diskError.textContent = messageOf(error);
  });
});
find("#open-shortcuts", HTMLButtonElement).addEventListener("click", () => {
  void chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});
await Promise.all([load(), showShortcuts(), showDiskFolder()]);
