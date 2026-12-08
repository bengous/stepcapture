// The structures around the target, outermost first, as a reader who does not see the page needs them to find it: the
// dialogs, forms and groups it sits in, its list item and its table cell. Found by walking up from the target; a list
// that pops up away from its control (an overlay panel) continues the walk from that control.
import { MASK } from "../mask/mask.ts";
import { listAround } from "../mask/option-list.ts";
import { cut, nameOf, quoted, TEXT_LIMIT, textOf } from "./describe.ts";
import { isItem, listPlaceOf, parentOf, roleAt } from "./list.ts";
import type { ListContext, ListPlace } from "./list.ts";
import type { FieldValue } from "./shown-text.ts";
import { tableAround, tableContextOf } from "./table.ts";
import type { TableContext } from "./table.ts";

export type { ListContext } from "./list.ts";

/** A dialog's accessible name; `heading`, when it has none, is the first heading in it. */
export interface DialogContext {
  readonly kind: "dialog";
  readonly role: "dialog" | "alertdialog";
  readonly name: string;
  readonly heading: string;
}

/**
 * A form's accessible name; `heading`, when it has none, is a heading or legend among the form's own children, else a
 * heading just before the form, inside its dialog.
 */
export interface FormContext {
  readonly kind: "form";
  readonly name: string;
  readonly heading: string;
}

/** A named group of fields: a fieldset by its legend, an ARIA `group` or `radiogroup` by its label. */
export interface GroupContext {
  readonly kind: "group";
  readonly role: "group" | "radiogroup";
  readonly name: string;
}

export type Context = DialogContext | FormContext | GroupContext | ListContext | TableContext;

const HEADINGS = "h1, h2, h3, h4, h5, h6, [role=heading]";
const OPENING = `${HEADINGS}, legend`;
// A bound well past any real page's nesting, so that a pathological one cannot slow a click.
const WALK_DEPTH = 256;
const BEFORE_LEVELS = 3;
const BEFORE_SIBLINGS = 3;

const named = (text: string): string => cut(quoted(text), TEXT_LIMIT);

function isDialog(element: Element, role: string): boolean {
  return (
    role === "dialog" || role === "alertdialog" || element.getAttribute("aria-modal") === "true"
  );
}

function dialogOf(element: Element, role: string): DialogContext | null {
  if (!isDialog(element, role)) {
    return null;
  }
  const name = nameOf(element, role);
  const heading = name === "" ? element.querySelector(HEADINGS) : null;
  return {
    kind: "dialog",
    role: role === "alertdialog" ? "alertdialog" : "dialog",
    name,
    heading: heading === null ? "" : named(textOf(heading)),
  };
}

function headingBefore(element: Element): Element | null {
  let current: Element | null = element;
  for (let level = 0; current !== null && level < BEFORE_LEVELS; level += 1) {
    let sibling = current.previousElementSibling;
    for (let step = 0; sibling !== null && step < BEFORE_SIBLINGS; step += 1) {
      if (sibling.matches(HEADINGS)) {
        return sibling;
      }
      sibling = sibling.previousElementSibling;
    }
    current = parentOf(current);
    if (current !== null && isDialog(current, roleAt(current))) {
      return null;
    }
  }
  return null;
}

function formOf(element: Element, role: string): FormContext | null {
  if (element.localName !== "form" && role !== "form") {
    return null;
  }
  const name = nameOf(element, "form");
  const heading =
    name === ""
      ? ([...element.children].find((child) => child.matches(OPENING)) ?? headingBefore(element))
      : null;
  const context: FormContext = {
    kind: "form",
    name,
    heading: heading === null ? "" : named(textOf(heading)),
  };
  return name === "" && context.heading === "" ? null : context;
}

/**
 * The name of a group or a list `element` is, masked with `maskValues` when it sits in a `listbox`: a group of options
 * named by its first letter, its country or its category names a part of the option chosen in it.
 */
function shownNameOf(element: Element, role: string, maskValues: boolean): string {
  const name = nameOf(element, role);
  return maskValues && name !== "" && listAround(element) !== null ? MASK : name;
}

function groupOf(element: Element, role: string, maskValues: boolean): GroupContext | null {
  if (role !== "group" && role !== "radiogroup") {
    return null;
  }
  const name = shownNameOf(element, role, maskValues);
  return name === "" ? null : { kind: "group", role, name };
}

function titleOf(context: Context): string {
  switch (context.kind) {
    case "dialog":
    case "form":
      return context.name || context.heading;
    case "group":
    case "list":
      return context.name;
    case "table":
      return context.caption;
    default: {
      const unknown: never = context;
      throw new Error(`Unknown context: ${JSON.stringify(unknown)}`);
    }
  }
}

/** A form or group titled as the structure just outside it says nothing more: a fieldset that names its form. */
function withoutRepeats(outermostFirst: readonly Context[]): readonly Context[] {
  return outermostFirst.filter((context, index) => {
    const outer = outermostFirst[index - 1];
    return (
      outer === undefined ||
      (context.kind !== "form" && context.kind !== "group") ||
      titleOf(context) !== titleOf(outer)
    );
  });
}

/** A list's place with its name masked when the list is a group in a `listbox` (`shownNameOf`). */
function namedAsShown(place: ListPlace, maskValues: boolean): ListPlace {
  const name = shownNameOf(place.list, place.context.role, maskValues);
  return name === place.context.name ? place : { ...place, context: { ...place.context, name } };
}

/**
 * The structures around `element`, outermost first: dialogs, named forms and groups, its innermost list item and its
 * table cell. `element` itself counts as a list item or a cell, never as a dialog, form or group. `fieldValue` keeps
 * a field's value as the step does, masked or not, and `maskValues` the name of a group of options (`shownNameOf`). The walk crosses open shadow roots, and jumps once, from a popup
 * list to its owner: from there on the owner stands for `element`, its table cell included.
 */
export function contextOf(
  element: Element,
  fieldValue: FieldValue,
  maskValues: boolean,
): readonly Context[] {
  const found: Context[] = [];
  let origin = element;
  let table = tableAround(origin);
  let tableContext = table === null ? null : tableContextOf(origin, fieldValue);
  let listed = false;
  // Between an item and its list, a `group` is the item's set (an optgroup, a tree level), not a group of fields; the
  // list's entry waits for the list itself, outside what the walk meets on the way.
  let pending: ListPlace | null = null;
  let current: Element | null = element;
  for (let depth = 0; current !== null && depth < WALK_DEPTH; depth += 1) {
    if (current === table && tableContext !== null) {
      found.push(tableContext);
    }
    const placed = !listed && isItem(current) ? listPlaceOf(current, element, fieldValue) : null;
    const list = placed === null ? null : namedAsShown(placed, maskValues);
    if (list !== null) {
      listed = true;
      if (list.owner !== null && !list.owner.contains(list.list)) {
        found.push(list.context);
        origin = list.owner;
        table = tableAround(origin);
        tableContext = table === null ? null : tableContextOf(origin, fieldValue);
        current = origin;
        continue;
      }
      pending = list;
    }
    if (pending !== null && current === pending.list) {
      found.push(pending.context);
      pending = null;
    } else if (pending === null && current !== origin) {
      const role = roleAt(current);
      const structure =
        dialogOf(current, role) ?? formOf(current, role) ?? groupOf(current, role, maskValues);
      if (structure !== null) {
        found.push(structure);
      }
    }
    current = parentOf(current);
  }
  return withoutRepeats(found.toReversed());
}
