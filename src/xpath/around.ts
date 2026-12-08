// The list item or table row and the dialog around an element, by which `src/xpath/locators.ts` scopes a candidate: three
// identical "Supprimer" buttons are told apart by the text of their list item or row, a "Confirmer" by its dialog's title.
import { quoted, textOf } from "../element/describe.ts";
import { isItem, roleAt } from "../element/list.ts";
import { isInChoice } from "../mask/choice.ts";
import { typedTextAround } from "../mask/mask.ts";
import type { Around } from "./locators.ts";

const AROUND_DEPTH = 64;
const TEXT_LIMIT = 80;
const TEXT_NODES = 200;
const HEADINGS = "h1, h2, h3, h4, h5, h6, [role=heading]";
// What a field shows is a value, and a nested list holds other items: neither scopes an item.
const NOT_ITEM_TEXT =
  "script, style, noscript, template, textarea, select, [contenteditable], [role=combobox], [role=textbox], [role=searchbox], [role=spinbutton], [role=slider], ul, ol, [role=list], [role=listbox], [role=menu], [role=tree], [role=group]";

function explicitRole(element: Element): string | null {
  const role = element.getAttribute("role");
  return role === null || role.trim() === "" ? null : role;
}

const fits = (text: string): boolean => text !== "" && Array.from(text).length <= TEXT_LIMIT;

/**
 * The longest text of the item outside `element`, in one text node, so that it is a part of the item's own text. With
 * the mask, never a text of an option, nor of a group of options in a `listbox` (`isInChoice`): each part of an option,
 * a dial code beside a country, says the choice, and a group's heading, its first letter or its category.
 */
function itemAround(item: Element, element: Element, maskValues: boolean): Around | null {
  // An item of an editable element, a bullet in a rich text editor, is typed text as a field's value is.
  if (typedTextAround(item) !== null) {
    return null;
  }
  const walker = item.ownerDocument.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  let best = "";
  for (let seen = 0; walker.nextNode() !== null && seen < TEXT_NODES; seen += 1) {
    const node = walker.currentNode;
    const blocked = node.parentElement?.closest(NOT_ITEM_TEXT) ?? null;
    const text = quoted(node.textContent ?? "");
    const chosen = maskValues && node.parentElement !== null && isInChoice(node.parentElement);
    if (
      !element.contains(node) &&
      !chosen &&
      (blocked === null || !item.contains(blocked)) &&
      fits(text) &&
      text.length > best.length
    ) {
      best = text;
    }
  }
  return best === ""
    ? null
    : { tag: item.localName, role: explicitRole(item), by: "contains", text: best };
}

function dialogAround(dialog: Element): Around | null {
  const role = explicitRole(dialog);
  const label = quoted(dialog.getAttribute("aria-label") ?? "");
  if (fits(label)) {
    return { tag: dialog.localName, role, by: "aria-label", text: label };
  }
  const [firstId = ""] = (dialog.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/u);
  // oxlint-disable-next-line unicorn/prefer-query-selector -- an id is not always a CSS identifier (`1st`).
  const labelling = firstId === "" ? null : dialog.ownerDocument.getElementById(firstId);
  const title = labelling ?? dialog.querySelector(HEADINGS);
  const text = title === null || !dialog.contains(title) ? "" : textOf(title);
  return fits(text) ? { tag: dialog.localName, role, by: "holds", text } : null;
}

/** The nearest list item or table row holding `element`, then the nearest dialog, each when a text can name it. */
export function aroundOf(element: Element, maskValues: boolean): readonly Around[] {
  let item: Around | null = null;
  let itemSeen = false;
  let current = element.parentElement;
  for (let depth = 0; current !== null && depth < AROUND_DEPTH; depth += 1) {
    const role = roleAt(current);
    if (!itemSeen && (isItem(current) || role === "row")) {
      itemSeen = true;
      item = itemAround(current, element, maskValues);
    }
    if (role === "dialog" || role === "alertdialog") {
      return [item, dialogAround(current)].filter((one): one is Around => one !== null);
    }
    current = current.parentElement;
  }
  return item === null ? [] : [item];
}
