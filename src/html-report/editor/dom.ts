// Putting what the templates draw into the page without taking the person's place from them: the field being typed in
// never leaves the page, since a field that leaves it loses its focus, its caret and the browser's own undo (Ctrl+Z
// inside it); a node already in place is not moved.
import { htmlText } from "../html.ts";
import type { Html } from "../html.ts";

/** The templates' markup, as nodes. */
function nodes(markup: Html): DocumentFragment {
  const template = document.createElement("template");
  template.innerHTML = htmlText(markup);
  return template.content;
}

export function element(markup: Html): Element {
  const made = nodes(markup).firstElementChild;
  if (made === null) {
    throw new Error("A template made no element.");
  }
  return made;
}

/** What a field or a button is, in its step, its part or the heading: the same after its node is drawn again. */
export function fieldKey(field: Element | null): string | null {
  if (!(field instanceof HTMLElement) || field === document.body) {
    return null;
  }
  const owner = field.closest<HTMLElement>("[data-ref], [data-section], .heading");
  if (owner === null) {
    return null;
  }
  const what = [
    field.dataset["field"],
    field.dataset["action"],
    field.dataset["phase"],
    field.dataset["tool"],
    field.dataset["mark"],
  ].join(":");
  return `${owner.dataset["ref"] ?? owner.dataset["section"] ?? "heading"}|${what}`;
}

/** The step a control or a node of the page is in, by its index in `steps.json`; `NaN` for none. */
export const refOf = (node: Element): number =>
  Number(node.closest<HTMLElement>("[data-ref]")?.dataset["ref"]);

export const isField = (
  target: EventTarget | null,
): target is HTMLInputElement | HTMLTextAreaElement =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

/** The text field the focus is in, inside `within`; `null` for none. */
export function typingIn(within: Element): HTMLInputElement | HTMLTextAreaElement | null {
  const focused = document.activeElement;
  return isField(focused) && within.contains(focused) ? focused : null;
}

/** Gives `old` the attributes of `fresh`. */
export function takeAttributes(old: Element, fresh: Element): void {
  for (const name of old.getAttributeNames()) {
    if (!fresh.hasAttribute(name)) {
      old.removeAttribute(name);
    }
  }
  for (const name of fresh.getAttributeNames()) {
    const value = fresh.getAttribute(name) ?? "";
    if (old.getAttribute(name) !== value) {
      old.setAttribute(name, value);
    }
  }
}

/**
 * Makes `old` show what `fresh` shows, `kept` inside it staying where it is: each node on the way to `kept` is kept
 * and given its new copy's attributes and siblings, its copy being the node of its kind at the same place, which
 * leave `fresh`. `false`, and nothing changed, when the new copy has no node of the same kind on that way.
 */
export function graft(old: Element, fresh: Element, kept: Element): boolean {
  const through = [...old.children].find((child) => child.contains(kept));
  if (through === undefined) {
    return false;
  }
  // Its new copy: the node of the same kind at the same place among those of its kind, as a list's item.
  const like = (child: Element): boolean =>
    child.tagName === through.tagName && child.className === through.className;
  const twin = [...fresh.children].filter((child) => like(child))[
    [...old.children].filter((child) => like(child)).indexOf(through)
  ];
  if (twin === undefined) {
    return false;
  }
  if (through !== kept && !graft(through, twin, kept)) {
    return false;
  }
  if (through !== kept) {
    takeAttributes(through, twin);
  }
  const before: Node[] = [];
  const after: Node[] = [];
  let seen = false;
  for (const node of fresh.childNodes) {
    if (node === twin) {
      seen = true;
    } else {
      (seen ? after : before).push(node);
    }
  }
  // A copy: removing from a live list would skip its next node.
  for (const node of Array.from(old.childNodes)) {
    if (node !== through) {
      node.remove();
    }
  }
  through.before(...before);
  through.after(...after);
  return true;
}

/** Makes `parent` hold `list`, in that order, moving none of the nodes already there in that order. */
export function place(parent: Element, list: readonly Element[]): void {
  const wanted = new Set<Node>(list);
  for (const node of Array.from(parent.childNodes)) {
    if (!wanted.has(node)) {
      node.remove();
    }
  }
  let at = parent.firstChild;
  for (const node of list) {
    if (node === at) {
      at = at.nextSibling;
    } else {
      parent.insertBefore(node, at);
    }
  }
}

/**
 * Draws `markup` into `within` in place of what it holds, unless it holds it already: the field being typed in stays
 * in the page. `drawn` is the markup it holds, given back for the next call.
 */
export function redraw(within: Element, markup: Html, drawn: string | null): string {
  const text = htmlText(markup);
  if (text === drawn) {
    return text;
  }
  const fresh = document.createElement("div");
  fresh.append(nodes(markup));
  const typing = typingIn(within);
  if (typing === null || !graft(within, fresh, typing)) {
    within.replaceChildren(...fresh.childNodes);
  }
  return text;
}

/**
 * Draws `within` again with `draw`, then gives the focus back to the field or the button it was in, when its node left
 * the page (a step moved, a button drawn again), with the field's caret.
 */
export function keepingFocus(within: HTMLElement, draw: () => void): void {
  const focused = document.activeElement;
  const key = within.contains(focused) ? fieldKey(focused) : null;
  const caret = typingIn(within);
  const range = caret === null ? null : [caret.selectionStart, caret.selectionEnd];
  draw();
  if (key === null || document.activeElement === focused) {
    return;
  }
  const again = [...within.querySelectorAll<HTMLElement>("[data-field], [data-action]")].find(
    (control) => fieldKey(control) === key,
  );
  again?.focus();
  if (again === caret && caret !== null && range !== null) {
    caret.setSelectionRange(range[0] ?? null, range[1] ?? null);
  }
}
