import { isValueText, valueTextAround } from "../mask/mask.ts";
import { cut, quoted } from "./describe.ts";

/**
 * A field's value as the step keeps it, masked or not; `null` for a field without one. An editable element, a combobox
 * and an option built from other elements are asked too: their text when masked, else `null`, and they read as the
 * text they are.
 */
export type FieldValue = (field: Element) => string | null;

export type LeftOut = (element: Element) => boolean;

export const SHOWN_TEXT_LIMIT = 200;
const DROPPED = "script, style, noscript, template";
const FIELDS = "input, select, textarea";
const LABELLED_INPUTS: ReadonlySet<string> = new Set(["button", "submit", "reset"]);

function styleOf(element: Element): CSSStyleDeclaration | null {
  return element.ownerDocument.defaultView?.getComputedStyle(element) ?? null;
}

function fieldText(field: Element, fieldValue: FieldValue | null): string {
  if (field instanceof HTMLInputElement) {
    if (field.type === "hidden") {
      return "";
    }
    if (LABELLED_INPUTS.has(field.type)) {
      return field.value;
    }
    if (field.type === "image") {
      return field.alt;
    }
  }
  if (fieldValue === null) {
    return "";
  }
  if (field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio")) {
    return field.checked ? "[x]" : "[ ]";
  }
  return fieldValue(field) ?? "";
}

/**
 * The text a tester sees in `node`: hidden content left out, a line break or a block child read as a space. A field
 * gives what `fieldValue` keeps of it, a checkbox `[x]` or `[ ]`, a button input its label; with no `fieldValue`, as
 * for a header, a field gives nothing. What `leftOut` accepts gives nothing either.
 */
function shownText(node: Node, fieldValue: FieldValue | null, leftOut: LeftOut | null): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement;
    return parent !== null && styleOf(parent)?.visibility === "hidden"
      ? ""
      : (node.textContent ?? "");
  }
  if (
    !(node instanceof Element) ||
    node.matches(DROPPED) ||
    node.hasAttribute("hidden") ||
    node.getAttribute("aria-hidden") === "true" ||
    (leftOut?.(node) ?? false)
  ) {
    return "";
  }
  const style = styleOf(node);
  if (style?.display === "none") {
    return "";
  }
  if (node.localName === "br") {
    return " ";
  }
  const typed =
    fieldValue !== null && !node.matches(FIELDS) && isValueText(node) ? fieldValue(node) : null;
  const own =
    typed ??
    (node.matches(FIELDS)
      ? fieldText(node, fieldValue)
      : [...node.childNodes].map((child) => shownText(child, fieldValue, leftOut)).join(""));
  const inline = style === null || style.display === "inline" || style.display === "contents";
  return inline ? own : ` ${own} `;
}

export function shownTextOf(
  element: Element,
  fieldValue: FieldValue | null,
  leftOut: LeftOut | null = null,
): string {
  // A part of an editable element, a paragraph or a list item of it, is typed text as the whole is; a part of a combobox
  // or of an option, its value, as well.
  const around = fieldValue === null ? null : valueTextAround(element);
  const typed = around === null || around === element ? null : fieldValue?.(around);
  return typed ?? cut(quoted(shownText(element, fieldValue, leftOut)), SHOWN_TEXT_LIMIT);
}

export function captionOf(table: Element): string {
  if (table instanceof HTMLTableElement && table.caption !== null) {
    return quoted(table.caption.textContent);
  }
  const labelledBy = (table.getAttribute("aria-labelledby") ?? "")
    .split(/\s+/u)
    .flatMap((id) => {
      // oxlint-disable-next-line unicorn/prefer-query-selector -- an id is not always a CSS identifier (`1st`).
      const one = id === "" ? null : table.ownerDocument.getElementById(id);
      const text = one === null ? "" : quoted(one.textContent);
      return text === "" ? [] : [text];
    })
    .join(" ");
  return labelledBy === "" ? quoted(table.getAttribute("aria-label") ?? "") : labelledBy;
}
