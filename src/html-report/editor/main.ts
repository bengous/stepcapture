// The page's script, bundled into `steps.html` by `../page-script.js`: it turns the report into a page the person
// edits and saves again. It reads the recording and the story from the page (`page-data.ts`), changes the story
// through `../story.ts`, draws again what changed with the templates the export used (`view.ts`), and writes the page
// whole, this script inside, as a new file (`files.ts`). Without it, the page reads as it was exported.
//
// The page's policy allows this script alone, by its hash, and no load: it reaches no network.
import { EDIT, WORDS } from "../labels.ts";
import { listen } from "./actions.ts";
import type { Editor } from "./actions.ts";
import { painter } from "./burn.ts";
import { listenDrag } from "./drag.ts";
import { listenDrawing } from "./draw.ts";
import { files } from "./files.ts";
import { history } from "./history.ts";
import { listenMarks } from "./move-marks.ts";
import { notice } from "./notice.ts";
import { readPage } from "./page-data.ts";
import { drawStatus, pageParts, view } from "./view.ts";

const data = readPage();
const parts = pageParts();
const changes = history(data.story);
const draw = view(data, parts);
const painting = painter(data);
const written = files(data, painting);
let savedAt: Date | null = null;

const redraw = (): void => {
  draw(changes.story);
  painting.show(changes.story);
  drawing.show();
  drawStatus(parts.toolbar, changes, savedAt);
};

const travel = (went: string | null, said: (label: string) => string): void => {
  if (went !== null) {
    redraw();
    notice(said(went));
  }
};

const editor: Editor = {
  get story() {
    return changes.story;
  },
  steps: data.session.steps,
  recordedName: data.session.name === "" ? WORDS.unnamed : data.session.name,
  get editing() {
    return document.body.classList.contains("editing");
  },
  change: (label, next, group) => {
    if (changes.apply(label, next, group)) {
      redraw();
    }
  },
  undo: () => {
    travel(changes.undo(), EDIT.undone);
  },
  redo: () => {
    travel(changes.redo(), EDIT.redone);
  },
  save: (asNew) => {
    const { story } = changes;
    void written.save(story, asNew).then((saved) => {
      if (saved) {
        savedAt = new Date();
        changes.saved(story);
        drawStatus(parts.toolbar, changes, savedAt);
      }
    });
  },
  export: (kind) => {
    written.export(changes.story, kind);
  },
  tool: (ref, kind) => {
    drawing.pick(ref, kind);
  },
  setEditing: (on) => {
    document.body.classList.toggle("editing", on);
    if (!on) {
      drawing.drop();
    }
    for (const button of parts.toolbar.querySelectorAll("[data-action=read], [data-action=edit]")) {
      const pressed = (button.getAttribute("data-action") === "edit") === on;
      button.setAttribute("aria-pressed", String(pressed));
    }
  },
};

const drawing = listenDrawing(parts.steps, editor, data.twins);
listenMarks(parts.steps, editor);
listen(editor);
listenDrag(parts.index, parts.steps, editor);
// On paper, the page as it reads, whatever the mode: the PDF export and the browser's own printing alike.
let editingBeforePrint = false;
window.addEventListener("beforeprint", () => {
  editingBeforePrint = editor.editing;
  editor.setEditing(false);
});
window.addEventListener("afterprint", () => {
  editor.setEditing(editingBeforePrint);
});
window.addEventListener("beforeunload", (event) => {
  if (changes.dirty) {
    event.preventDefault();
  }
});
parts.toolbar.hidden = false;
drawStatus(parts.toolbar, changes, savedAt);
