// The structures around the target, outermost first, as a reader who does not see the page needs them to find it: the
// dialogs, forms and groups it sits in, its list item and its table cell. Found by walking up from the target; a list
// that pops up away from its control (an overlay panel) continues the walk from that control.
import { cut, nameOf, quoted, TEXT_LIMIT, textOf } from "./describe.ts";
import { isItem, listPlaceOf, roleAt } from "./list.ts";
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
 * A form's accessible name; `heading`, when it has none, is the heading or legend that opens the form, else the heading
 * just before it.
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
const OPENING_DEPTH = 4;
const BEFORE_LEVELS = 3;
const BEFORE_SIBLINGS = 3;

const named = (text: string): string => cut(quoted(text), TEXT_LIMIT);

function dialogOf(element: Element, role: string): DialogContext | null {
  const modal = element.getAttribute("aria-modal") === "true";
  if (role !== "dialog" && role !== "alertdialog" && !modal) {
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

/** A heading or legend that opens `element`: its first child, or that child's first child, a few levels down. */
function openingOf(element: Element): Element | null {
  let current = element.firstElementChild;
  for (let depth = 0; current !== null && depth < OPENING_DEPTH; depth += 1) {
    if (current.matches(OPENING)) {
      return current;
    }
    current = current.firstElementChild;
  }
  return null;
}

/** The nearest heading among the few elements before `element` or before one of its first ancestors. */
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
    current = current.parentElement;
  }
  return null;
}

function formOf(element: Element, role: string): FormContext | null {
  if (element.localName !== "form" && role !== "form") {
    return null;
  }
  const name = nameOf(element, "form");
  const heading = name === "" ? (openingOf(element) ?? headingBefore(element)) : null;
  const context: FormContext = {
    kind: "form",
    name,
    heading: heading === null ? "" : named(textOf(heading)),
  };
  return name === "" && context.heading === "" ? null : context;
}

function groupOf(element: Element, role: string): GroupContext | null {
  if (role !== "group" && role !== "radiogroup") {
    return null;
  }
  const name = nameOf(element, role);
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

/**
 * The structures around `element`, outermost first: dialogs, named forms and groups, its innermost list item and its
 * table cell. `element` itself counts as a list item or a cell, never as a dialog, form or group. `fieldValue` keeps
 * a field's value as the step does, masked or not. The walk jumps once, from a popup list to its owner.
 */
export function contextOf(element: Element, fieldValue: FieldValue): readonly Context[] {
  const table = tableAround(element);
  const tableContext = table === null ? null : tableContextOf(element, fieldValue);
  const found: Context[] = [];
  let listed = false;
  let jumped = false;
  let current: Element | null = element;
  for (let depth = 0; current !== null && depth < WALK_DEPTH; depth += 1) {
    if (current === table && tableContext !== null) {
      found.push(tableContext);
    }
    const list: ListPlace | null =
      !listed && isItem(current) ? listPlaceOf(current, element, fieldValue) : null;
    if (list !== null) {
      found.push(list.context);
      listed = true;
      const jump: boolean = !jumped && list.owner !== null && !list.owner.contains(list.list);
      jumped ||= jump;
      current = jump ? list.owner : list.list.parentElement;
      continue;
    }
    if (current !== element) {
      const role = roleAt(current);
      const structure = dialogOf(current, role) ?? formOf(current, role) ?? groupOf(current, role);
      if (structure !== null) {
        found.push(structure);
      }
    }
    current = current.parentElement;
  }
  return withoutRepeats(found.toReversed());
}
