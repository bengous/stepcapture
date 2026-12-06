// An element the page makes editable, as a rich text editor does (Lexical, ProseMirror, Quill): the tester types in
// it, and its text is the value a `fill` step keeps, as a text field's is.
import { isEditable } from "../mask/mask.ts";

/**
 * The editable element `element` is or sits in, the outermost: an editor's root, which receives the focus and the
 * `input` events, and not a paragraph inside it; `null` outside one.
 */
export function editingHostOf(element: Element): Element | null {
  let host: Element | null = null;
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    if (isEditable(current)) {
      host = current;
    }
  }
  return host;
}

/** Whether `element` is the root of an editable element: the one a `fill` step targets. */
export function isEditingHost(element: Element): boolean {
  return isEditable(element) && editingHostOf(element) === element;
}

// What an editor writes in its text to hold the caret and that draws nothing: a zero-width space (Lexical, Quill),
// a word joiner (CKEditor 5), a byte order mark.
const FILLERS = /[\u200B\u2060\uFEFF]/gu;

/**
 * The text of an editable element as the tester reads it, one line per paragraph or line break, without the blank
 * lines a paragraph's margins add, an editor's fillers (`FILLERS`), and with a non-breaking space read as a space, as
 * editors write a space at a line's end: what typing it again gives. `scripts/replay-step.ts` reads it the same way.
 */
export function editableText(element: Element): string {
  const text = element instanceof HTMLElement ? element.innerText : element.textContent;
  return text
    .replaceAll(FILLERS, "")
    .replaceAll("\u00A0", " ")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== "")
    .join("\n");
}
