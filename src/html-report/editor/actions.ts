// What the person's clicks, fields and keys do to the story. Each control names what it does in `data-action`, or the
// text it edits in `data-field`, and sits in the step (`data-ref`) or the part (`data-section`) it acts on: one
// listener on the document serves the controls the page draws again.
import { pathOf } from "../../export/report.ts";
import type { Step } from "../../export/session.ts";
import { isExportKind } from "../exports.ts";
import type { ExportKind } from "../exports.ts";
import { unhide } from "../hidden.ts";
import { CHANGES, EDIT } from "../labels.ts";
import { relabel, withoutMark } from "../marks.ts";
import { choosePhase } from "../phases.ts";
import {
  addSection,
  editStep,
  marksOf,
  moveItem,
  nextPartId,
  PHASES,
  removeItem,
  renameSection,
  restoreStep,
  retitle,
  splitByPage,
  summarize,
} from "../story.ts";
import type { Story, StoryItem } from "../story.ts";
import { fieldKey } from "./dom.ts";
import { notice } from "./notice.ts";

/** What the controls act through. */
export interface Editor {
  readonly story: Story;
  readonly steps: readonly Step[];
  /** The recorded name, which the scenario's name falls back to. */
  readonly recordedName: string;
  /** Takes a change; those of one `group` in a row are undone as one. */
  change: (label: string, next: Story, group?: string) => void;
  undo: () => void;
  redo: () => void;
  save: (asNew: boolean) => void;
  export: (kind: ExportKind) => void;
  setEditing: (on: boolean) => void;
  /** Picks a tool to draw on the step `ref`'s screenshot, or puts it down. */
  tool: (ref: number, kind: string) => void;
  readonly editing: boolean;
}

/** The index in the story's items of the step or the part `control` is in; -1 for none. */
export function itemAt(story: Story, control: Element): number {
  const owner = control.closest<HTMLElement>("[data-ref], [data-section]");
  const section = owner?.dataset["section"];
  if (section !== undefined) {
    return story.items.findIndex((item) => item.type === "section" && item.id === section);
  }
  const ref = Number(owner?.dataset["ref"]);
  return story.items.findIndex((item) => item.type === "step" && item.ref === ref);
}

function refOf(control: Element): number {
  return Number(control.closest<HTMLElement>("[data-ref]")?.dataset["ref"]);
}

/** The node of a step or a part's title in the list of steps. */
function nodeOf(item: StoryItem | undefined): HTMLElement | null {
  if (item === undefined) {
    return null;
  }
  return document.querySelector<HTMLElement>(
    item.type === "step"
      ? `main.steps [data-ref="${String(item.ref)}"]`
      : `main.steps [data-section="${CSS.escape(item.id)}"]`,
  );
}

/** Moves the item at `index` one place up (`-1`) or down (`1`), keeping it where it was on the screen. */
function move(editor: Editor, index: number, by: -1 | 1): void {
  const to = index + by;
  const item = editor.story.items[index];
  if (item === undefined || to < 0 || to >= editor.story.items.length) {
    return;
  }
  const top = nodeOf(item)?.getBoundingClientRect().top;
  editor.change(CHANGES.move, moveItem(editor.story, index, by < 0 ? to : to + 1));
  const moved = nodeOf(item)?.getBoundingClientRect().top;
  if (top !== undefined && moved !== undefined) {
    window.scrollBy({ top: moved - top, behavior: "instant" });
  }
}

/**
 * Takes the item at `index` out, and gives the focus to the one that takes its place: its number, or a part's title,
 * where Entrée removes nothing more.
 */
function remove(editor: Editor, index: number): void {
  const { story } = editor;
  const item = story.items[index];
  if (item === undefined) {
    return;
  }
  editor.change(CHANGES.remove, removeItem(story, index));
  notice(item.type === "section" ? EDIT.sectionRemoved : EDIT.stepRemoved);
  const { items } = editor.story;
  nodeOf(items[index] ?? items.at(-1))
    ?.querySelector<HTMLElement>(".number, .section-input")
    ?.focus();
}

/** A part's title for each page visited, when the person splits the steps by page. */
function pageTitle(step: Step): string {
  const path = pathOf(step.url);
  return step.title === "" ? EDIT.page(path) : `${step.title} · ${path}`;
}

function newSection(editor: Editor, at: number): void {
  const id = nextPartId(editor.story);
  editor.change(CHANGES.section, addSection(editor.story, at, id, EDIT.newSection));
  const input = document.querySelector<HTMLInputElement>(
    `[data-section="${CSS.escape(id)}"] .section-input`,
  );
  input?.focus();
  input?.select();
}

/** A control of the toolbar: the mode, undo and redo, splitting by page, exports, saving. */
function actOnPage(editor: Editor, control: HTMLElement, action: string): void {
  switch (action) {
    case "read":
    case "edit":
      editor.setEditing(action === "edit");
      break;
    case "undo":
      editor.undo();
      break;
    case "redo":
      editor.redo();
      break;
    case "split": {
      const replaced = editor.story.items.filter((item) => item.type === "section").length;
      editor.change(CHANGES.split, splitByPage(editor.story, editor.steps, pageTitle));
      notice(EDIT.splitDone(replaced));
      break;
    }
    case "export": {
      control.closest("details")?.removeAttribute("open");
      const kind = control.dataset["export"] ?? "";
      if (isExportKind(kind)) {
        editor.export(kind);
      }
      break;
    }
    case "save":
    case "save-as":
      editor.save(action === "save-as");
      break;
    default:
      break;
  }
}

function setPhase(editor: Editor, ref: number, phase: string | undefined): void {
  const chosen = PHASES.find((one) => one === phase);
  if (chosen !== undefined) {
    editor.change(CHANGES.phase, choosePhase(editor.story, editor.steps, ref, chosen));
  }
}

/** A control of a step or of a part, or one that puts a part's title or a step back. */
function actOnItem(editor: Editor, control: HTMLElement, action: string): void {
  const { story } = editor;
  switch (action) {
    case "up":
    case "down":
      move(editor, itemAt(story, control), action === "up" ? -1 : 1);
      break;
    case "phase":
      setPhase(editor, refOf(control), control.dataset["phase"]);
      break;
    case "remove":
      remove(editor, itemAt(story, control));
      break;
    case "restore":
      editor.change(CHANGES.restore, restoreStep(story, refOf(control)));
      break;
    case "section":
      newSection(editor, Number(control.dataset["at"]));
      break;
    case "tool":
      editor.tool(refOf(control), control.dataset["tool"] ?? "");
      break;
    case "unmark": {
      const ref = refOf(control);
      const marks = withoutMark(marksOf(story, ref), Number(control.dataset["index"]));
      editor.change(CHANGES.unmark, editStep(story, ref, { marks }));
      break;
    }
    case "unhide":
      editor.change(CHANGES.unhide, unhide(story, Number(control.dataset["index"])));
      break;
    default:
      actOnPage(editor, control, action);
      break;
  }
}

/** The text of a field, taken at each letter typed, so that a save or the page's closing finds it there. */
function edit(editor: Editor, field: HTMLInputElement | HTMLTextAreaElement): void {
  const { story } = editor;
  const { value } = field;
  const group = fieldKey(field) ?? undefined;
  switch (field.dataset["field"]) {
    case "title":
      editor.change(CHANGES.stepTitle, editStep(story, refOf(field), { title: value }), group);
      break;
    case "comment":
      editor.change(CHANGES.comment, editStep(story, refOf(field), { comment: value }), group);
      break;
    case "scenario":
      editor.change(
        CHANGES.title,
        retitle(story, value === editor.recordedName ? "" : value),
        group,
      );
      break;
    case "summary":
      editor.change(CHANGES.summary, summarize(story, value), group);
      break;
    case "label": {
      const ref = refOf(field);
      const marks = relabel(marksOf(story, ref), Number(field.dataset["mark"]), value);
      editor.change(CHANGES.markText, editStep(story, ref, { marks }), group);
      break;
    }
    case "section": {
      const id = field.closest<HTMLElement>("[data-section]")?.dataset["section"] ?? "";
      editor.change(CHANGES.sectionTitle, renameSection(story, id, value), group);
      break;
    }
    default:
      break;
  }
}

const isField = (target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

/**
 * The keys: Ctrl+S saves and Ctrl+Maj+S asks where; while editing, Ctrl+Z and Ctrl+Maj+Z (or Ctrl+Y) undo and redo
 * outside a field, whose own undo they stay, and Alt+↑ and Alt+↓ move the step or the part the focus is in.
 */
function press(editor: Editor, event: KeyboardEvent): void {
  const command = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (command && key === "s") {
    event.preventDefault();
    editor.save(event.shiftKey);
    return;
  }
  if (event.key === "Enter" && event.target instanceof HTMLTextAreaElement) {
    if (event.target.classList.contains("one-line")) {
      event.preventDefault();
    }
    return;
  }
  if (!editor.editing) {
    return;
  }
  if (command && (key === "z" || key === "y") && !isField(event.target)) {
    event.preventDefault();
    if (key === "y" || event.shiftKey) {
      editor.redo();
    } else {
      editor.undo();
    }
  } else if (
    event.altKey &&
    (event.key === "ArrowUp" || event.key === "ArrowDown") &&
    event.target instanceof Element &&
    event.target.closest("main.steps") !== null
  ) {
    event.preventDefault();
    move(editor, itemAt(editor.story, event.target), event.key === "ArrowUp" ? -1 : 1);
  }
}

export function listen(editor: Editor): void {
  document.addEventListener("click", (event) => {
    // A menu open closes at a click outside it, as Échap closes it.
    for (const menu of document.querySelectorAll("details.menu[open]")) {
      if (!(event.target instanceof Node && menu.contains(event.target))) {
        menu.removeAttribute("open");
      }
    }
    const control =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-action]") : null;
    const action = control?.dataset["action"];
    if (control instanceof HTMLElement && action !== undefined) {
      actOnItem(editor, control, action);
    }
  });
  document.addEventListener("input", (event) => {
    if (isField(event.target)) {
      edit(editor, event.target);
    }
  });
  document.addEventListener("keydown", (event) => {
    press(editor, event);
  });
}
