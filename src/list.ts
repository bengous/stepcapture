// Where the target sits in a list: a native list, an ARIA listbox, menu, tree or tab list, and the control that opens
// it when it pops up away from that control (an Angular Material select panel in the overlay at the end of `body`).
import { positiveInteger } from "./attribute.ts";
import {
  attributesOf,
  cut,
  labelOf,
  nameOf,
  quoted,
  roleOf,
  TEXT_LIMIT,
  textOf,
} from "./describe.ts";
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
const OWNERS_NAMED_BY_CONTENT: ReadonlySet<string> = new Set(["button", "link", "menuitem", "tab"]);
const ITEMS =
  "li, option, [role=listitem], [role=option], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=treeitem], [role=tab]";
// Angular Material puts a tab two levels under its tab list, an option two under its listbox through an optgroup.
const SET_DEPTH = 6;
const LIST_DEPTH = 64;

export function roleAt(element: Element): string {
  return roleOf(element.localName, attributesOf(element));
}

export function isItem(element: Element): boolean {
  return ITEM_ROLES.has(roleAt(element));
}

function isListRole(role: string): role is ListRole {
  return (LIST_ROLES as readonly string[]).includes(role);
}

interface ItemSet {
  /** The items counted together: the list, or a group in it (an optgroup, a tree level). */
  readonly set: Element;
  readonly list: Element;
  readonly role: ListRole;
}

/**
 * The set and the list of `item`. The set is found within a few levels, the list above it; `null` when an item comes
 * before any set, or no list holds it.
 */
function setOf(item: Element): ItemSet | null {
  let set: Element | null = null;
  let current = item.parentElement;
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
    current = current.parentElement;
  }
  return null;
}

/**
 * The item's 1-based position and the size of its set. A virtualised list renders a few items only: their
 * `aria-posinset` and `aria-setsize` give the true ones, and an unknown size (`-1`, or absent beside a position) is
 * `null`.
 */
function positionOf(item: Element, set: Element): { index: number; of: number | null } {
  const items = [...set.querySelectorAll(ITEMS)].filter(
    (candidate) => isItem(candidate) && setOf(candidate)?.set === set,
  );
  const declared = positiveInteger(item, "aria-posinset");
  const index = declared ?? items.indexOf(item) + 1;
  const size = positiveInteger(item, "aria-setsize");
  const sizeGiven = item.hasAttribute("aria-setsize");
  const of = size ?? (sizeGiven || declared !== null ? null : items.length);
  return { index, of: of !== null && of >= index ? of : null };
}

/**
 * The control that opens a popup list: the element whose `aria-controls` or `aria-owns` names the list, or whose
 * `aria-activedescendant` names the item. A single attribute query, and only for a list that pops up.
 */
function ownerOf(list: Element, item: Element): Element | null {
  const selectors = [
    list.id === ""
      ? ""
      : `[aria-controls~=${JSON.stringify(list.id)}], [aria-owns~=${JSON.stringify(list.id)}]`,
    item.id === "" ? "" : `[aria-activedescendant=${JSON.stringify(item.id)}]`,
  ];
  for (const selector of selectors.filter((one) => one !== "")) {
    const found = list.ownerDocument.querySelector(selector);
    if (found !== null && !list.contains(found)) {
      return found;
    }
  }
  return null;
}

/**
 * The owner's label. What it holds is left out, since a combobox's text is its value: Angular Material's select is
 * labelled by its form field's label and by the element that shows the chosen option.
 */
function ownerName(owner: Element, role: string): string {
  const labelledBy = (owner.getAttribute("aria-labelledby") ?? "").split(/\s+/u).flatMap((id) => {
    // oxlint-disable-next-line unicorn/prefer-query-selector -- an id is not always a CSS identifier (`1st`).
    const one = id === "" ? null : owner.ownerDocument.getElementById(id);
    return one === null || owner.contains(one) ? [] : [textOf(one)];
  });
  const sources = [
    labelledBy.join(" "),
    owner.getAttribute("aria-label") ?? "",
    labelOf(owner),
    OWNERS_NAMED_BY_CONTENT.has(role) ? textOf(owner) : "",
    owner.getAttribute("title") ?? "",
  ];
  return cut(
    sources.map((source) => quoted(source)).find((source) => source !== "") ?? "",
    TEXT_LIMIT,
  );
}

/** The list around `item`, which holds `target`; `null` when `item` is in no list. */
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
  const owner = POPUP_ROLES.has(role) ? ownerOf(list, item) : null;
  const ownerRole = owner === null ? "" : roleAt(owner);
  const text = shownTextOf(item, fieldValue);
  return {
    list,
    owner,
    context: {
      kind: "list",
      role,
      name: nameOf(list, role),
      owner: owner === null ? null : { role: ownerRole, name: ownerName(owner, ownerRole) },
      item: {
        ...positionOf(item, set),
        text: item === target || text === shownTextOf(target, fieldValue) ? "" : text,
      },
    },
  };
}
