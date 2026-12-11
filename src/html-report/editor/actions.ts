// What the person's clicks, fields and keys do to the story. Each control names what it does in `data-action`, or the
// text it edits in `data-field`, and sits in the step (`data-ref`) or the part (`data-section`) it acts on: one
// listener on the document serves the controls the page draws again.
import { pathOf } from "../../export/report.ts";
import type { Step } from "../../export/session.ts";
import { isExportKind } from "../exports.ts";
import type { ExportKind } from "../exports.ts";
import { CHANGES, EDIT } from "../labels.ts";
import {
  addSection,
  editStep,
  guessPhases,
  moveItem,
  PHASES,
  removeItem,
  renameSection,
  restoreStep,
  retitle,
  splitByPage,
  summarize,
} from "../story.ts";
import type { Story } from "../story.ts";
import { notice } from "./notice.ts";

/** What the controls act through. */
export interface Editor {
  readonly story: Story;
  readonly steps: readonly Step[];
  /** The recorded name, which the scenario's name falls back to. */
  readonly recordedName: string;
  change: (label: string, next: Story) => void;
  undo: () => void;
  redo: () => void;
  save: (asNew: boolean) => void;
  export: (kind: ExportKind) => void;
  setEditing: (on: boolean) => void;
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

/** Moves the item at `index` one place up (`-1`) or down (`1`). */
function move(editor: Editor, index: number, by: -1 | 1): void {
  const to = index + by;
  if (index >= 0 && to >= 0 && to < editor.story.items.length) {
    editor.change(CHANGES.move, moveItem(editor.story, index, by < 0 ? to : to + 1));
  }
}

/** A part's title for each page visited, when the person splits the steps by page. */
function pageTitle(step: Step): string {
  const path = pathOf(step.url);
  return step.title === "" ? EDIT.page(path) : `${step.title} · ${path}`;
}

let parts = 0;
function newSection(editor: Editor, at: number): void {
  parts += 1;
  const id = `part-${Date.now().toString(36)}-${String(parts)}`;
  editor.change(CHANGES.section, addSection(editor.story, at, id, EDIT.newSection));
  const input = document.querySelector<HTMLInputElement>(`[data-section="${id}"] .section-input`);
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
    case "split":
      editor.change(CHANGES.split, splitByPage(editor.story, editor.steps, pageTitle));
      notice(EDIT.splitDone);
      break;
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

/** Takes `phase` for the step `ref`. A phase equal to the guess is not kept: the guess follows the story's changes. */
function setPhase(editor: Editor, ref: number, phase: string | undefined): void {
  const chosen = PHASES.find((one) => one === phase);
  if (chosen !== undefined) {
    const guessed = guessPhases(editor.story, editor.steps).get(ref);
    editor.change(
      CHANGES.phase,
      editStep(editor.story, ref, { phase: chosen === guessed ? null : chosen }),
    );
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
    case "remove": {
      const index = itemAt(story, control);
      const section = story.items[index]?.type === "section";
      editor.change(CHANGES.remove, removeItem(story, index));
      notice(section ? EDIT.sectionRemoved : EDIT.stepRemoved);
      break;
    }
    case "restore":
      editor.change(CHANGES.restore, restoreStep(story, Number(control.dataset["ref"])));
      break;
    case "section":
      newSection(editor, Number(control.dataset["at"]));
      break;
    default:
      actOnPage(editor, control, action);
      break;
  }
}

function edit(editor: Editor, field: HTMLInputElement | HTMLTextAreaElement): void {
  const { story } = editor;
  const { value } = field;
  switch (field.dataset["field"]) {
    case "title":
      editor.change(CHANGES.stepTitle, editStep(story, refOf(field), { title: value }));
      break;
    case "comment":
      editor.change(CHANGES.comment, editStep(story, refOf(field), { comment: value }));
      break;
    case "scenario":
      editor.change(CHANGES.title, retitle(story, value === editor.recordedName ? "" : value));
      break;
    case "summary":
      editor.change(CHANGES.summary, summarize(story, value));
      break;
    case "section": {
      const id = field.closest<HTMLElement>("[data-section]")?.dataset["section"] ?? "";
      editor.change(CHANGES.sectionTitle, renameSection(story, id, value));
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
    const control =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-action]") : null;
    const action = control?.dataset["action"];
    if (control instanceof HTMLElement && action !== undefined) {
      actOnItem(editor, control, action);
    }
  });
  document.addEventListener("change", (event) => {
    if (isField(event.target)) {
      edit(editor, event.target);
    }
  });
  document.addEventListener("keydown", (event) => {
    press(editor, event);
  });
}
