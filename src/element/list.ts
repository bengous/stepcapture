// Where the target sits in a list: a native list, an ARIA listbox, menu, tree or tab list, and the control that opens
// it when it pops up away from that control (an Angular Material select panel in the overlay at the end of `body`).
import { positiveInteger } from "./attribute.ts";
import { attributesOf, nameOf, roleOf } from "./describe.ts";
import { shownTextOf } from "./shown-text.ts";
import type { FieldValue } from "./shown-text.ts";

const LIST_ROLES = ["list", "listbox", "menu", "menubar", "tree", "tablist"] as const;
export type ListRole = (typeof LIST_ROLES)[number];

/**
 * Where the target sits in a list. `item.of` is `null` when the true count is unknown; `item.text` is the item's own
 * text when the target is only a part of it, else `""`. `owner` is the control that opens a popup list.
 */
export interface ListContext {
  readonly kind: "list";
  readonly role: ListRole;
  readonly name: string;
  readonly owner: { readonly role: string; readonly name: string } | null;
  readonly item: { readonly index: number; readonly of: number | null; readonly text: string };
}

export interface ListPlace {
  readonly context: ListContext;
  readonly list: Element;
  readonly owner: Element | null;
}

const ITEM_ROLES: ReadonlySet<string> = new Set([
  "listitem",
  "option",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "treeitem",
  "tab",
]);
const POPUP_ROLES: ReadonlySet<string> = new Set(["listbox", "menu", "tree"]);
// Any role: `isItem` reads its first token, whatever its case.
const ITEMS = "li, option, [role]";
// Angular Material puts a tab two levels under its tab list, an option two under its listbox through an optgroup.
const SET_DEPTH = 6;
const LIST_DEPTH = 64;

export function roleAt(element: Element): string {
  return roleOf(element.localName, attributesOf(element));
}

export function isItem(element: Element): boolean {
  return ITEM_ROLES.has(roleAt(element));
}

/** The parent element, or the host of the open shadow root that `element` is a child of. */
export function parentOf(element: Element): Element | null {
  if (element.parentElement !== null) {
    return element.parentElement;
  }
  const root = element.parentNode;
  return root instanceof ShadowRoot ? root.host : null;
}

function isListRole(role: string): role is ListRole {
  return (LIST_ROLES as readonly string[]).includes(role);
}

function isSetBoundary(element: Element): boolean {
  const role = roleAt(element);
  return isListRole(role) || role === "group";
}

interface ItemSet {
  /** The items counted together: the list, or a group in it (an optgroup, a tree level). */
  readonly set: Element;
  readonly list: Element;
  readonly role: ListRole;
}

function setOf(item: Element): ItemSet | null {
  let set: Element | null = null;
  let current = parentOf(item);
  for (let depth = 0; current !== null && depth < LIST_DEPTH; depth += 1) {
    const role = roleAt(current);
    if (isListRole(role)) {
      return { set: set ?? current, list: current, role };
    }
    if (set === null && (ITEM_ROLES.has(role) || depth >= SET_DEPTH)) {
      return null;
    }
    if (set === null && role === "group") {
      set = current;
    }
    current = parentOf(current);
  }
  return null;
}

/**
 * A virtualised list renders a few items only: their `aria-posinset` and `aria-setsize` give the true position and
 * size, and an unknown size (`-1`, or absent beside a position) is `null`.
 */
function positionOf(item: Element, set: Element): { index: number; of: number | null } | null {
  const items = [...set.querySelectorAll(ITEMS)].filter(
    (candidate) => isItem(candidate) && setOf(candidate)?.set === set,
  );
  const declared = positiveInteger(item, "aria-posinset");
  const index = declared ?? items.indexOf(item) + 1;
  if (index === 0) {
    return null;
  }
  const size = positiveInteger(item, "aria-setsize");
  const sizeGiven = item.hasAttribute("aria-setsize");
  const of = size ?? (sizeGiven || declared !== null ? null : items.length);
  return { index, of: of !== null && of >= index ? of : null };
}

function opensPopup(element: Element): boolean {
  const haspopup = element.getAttribute("aria-haspopup");
  return (
    (haspopup !== null && haspopup !== "false") ||
    element.getAttribute("aria-expanded") === "true" ||
    roleAt(element) === "combobox"
  );
}

/**
 * The control that opens a popup list: the element whose `aria-controls` or `aria-owns` names the list, or whose
 * `aria-activedescendant` names the item, and that opens a popup. At most two attribute queries in the list's shadow
 * root when it sits in one, and two in the document.
 */
function ownerOf(list: Element, item: Element): Element | null {
  const selectors = [
    list.id === ""
      ? ""
      : `[aria-controls~=${JSON.stringify(list.id)}], [aria-owns~=${JSON.stringify(list.id)}]`,
    item.id === "" ? "" : `[aria-activedescendant=${JSON.stringify(item.id)}]`,
  ].filter((selector) => selector !== "");
  const root = list.getRootNode();
  const scopes = root instanceof ShadowRoot ? [root, list.ownerDocument] : [list.ownerDocument];
  for (const scope of scopes) {
    for (const selector of selectors) {
      const found = scope.querySelector(selector);
      if (found !== null && !list.contains(found) && opensPopup(found)) {
        return found;
      }
    }
  }
  return null;
}

function itemText(item: Element, target: Element, fieldValue: FieldValue): string {
  if (item === target) {
    return "";
  }
  const text = shownTextOf(item, fieldValue, isSetBoundary);
  return text === shownTextOf(target, fieldValue) ? "" : text;
}

export function listPlaceOf(
  item: Element,
  target: Element,
  fieldValue: FieldValue,
): ListPlace | null {
  const found = setOf(item);
  if (found === null) {
    return null;
  }
  const { set, list, role } = found;
  const position = positionOf(item, set);
  if (position === null) {
    return null;
  }
  const owner = POPUP_ROLES.has(role) ? ownerOf(list, item) : null;
  const ownerRole = owner === null ? "" : roleAt(owner);
  return {
    list,
    owner,
    context: {
      kind: "list",
      role,
      name: nameOf(list, role),
      owner: owner === null ? null : { role: ownerRole, name: nameOf(owner, ownerRole) },
      item: { ...position, text: itemText(item, target, fieldValue) },
    },
  };
}
