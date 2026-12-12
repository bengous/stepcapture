// What the extension draws in a page shares, the widget and the card that asks an expected result: a closed shadow root
// under `<html>`, out of reach of the page's style, scripts and text, styled by constructed stylesheets that a page's
// style policy does not refuse as it refuses a `<style>`; a guard that stops at the window every event of it before the
// page's listeners hear it; and a wait until the page is painted, so that a screenshot shows what changed.
import { DARK, SANS } from "../theme/palette.ts";
import { listen } from "./listen.ts";
import { pageEventTypes } from "./page-events.ts";

/** The look the widget and the card share: graphite in the theme's dark scheme, whatever the page. */
const SHARED_CSS = `
:host { all: initial; }
.surface {
  box-sizing: border-box;
  pointer-events: auto;
  font: 13px/1.4 ${SANS};
  color: ${DARK.ink};
  background: ${DARK.surface};
  border: 1px solid color-mix(in srgb, ${DARK.ink} 14%, transparent);
  border-radius: 14px;
  box-shadow: 0 12px 32px -10px rgb(0 0 0 / 0.5), 0 2px 6px rgb(0 0 0 / 0.25);
}
button {
  font: inherit;
  color: ${DARK.ink};
  background: ${DARK.soft};
  border: 1px solid ${DARK.line};
  border-radius: 8px;
  padding: 6px 10px;
  margin: 0;
  cursor: pointer;
  white-space: nowrap;
}
button:hover { border-color: ${DARK.muted}; }
button:focus-visible { outline: 2px solid ${DARK.accent}; outline-offset: 2px; }
button.primary { font-weight: 600; color: ${DARK.accentInk}; background: ${DARK.accent}; border-color: ${DARK.accent}; }
button.primary:hover { filter: brightness(1.06); }
button:disabled { cursor: default; opacity: 0.45; filter: none; }
`;

let sharedSheet: CSSStyleSheet | null = null;

/** A host element named `tag` and its closed shadow root, dressed with the shared stylesheet and `css` once it shows. */
export function closedHost(
  tag: string,
  css: string,
): { readonly host: HTMLElement; readonly root: ShadowRoot; readonly dress: () => void } {
  const host = document.createElement(tag);
  const root = host.attachShadow({ mode: "closed" });
  // The recorder runs in every frame, what it draws in few: the sheets are made as it first shows.
  const dress = (): void => {
    if (root.adoptedStyleSheets.length === 0) {
      sharedSheet ??= new CSSStyleSheet();
      if (sharedSheet.cssRules.length === 0) {
        sharedSheet.replaceSync(SHARED_CSS);
      }
      const own = new CSSStyleSheet();
      own.replaceSync(css);
      root.adoptedStyleSheets = [sharedSheet, own];
    }
  };
  return { host, root, dress };
}

/** Sets the host's own style, important so that no rule of the page reaches it, the page's CSS being able to. */
export function hostStyle(host: HTMLElement, rules: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries({
    all: "initial",
    "z-index": "2147483647",
    ...rules,
  })) {
    host.style.setProperty(name, value, "important");
  }
}

/** Every open shadow root under `root`, nested ones too. */
export function openShadowRoots(root: Document | ShadowRoot): ShadowRoot[] {
  return [...root.querySelectorAll("*")].flatMap((element) =>
    element.shadowRoot === null ? [] : [element.shadowRoot, ...openShadowRoots(element.shadowRoot)],
  );
}

/** An element of the shadow root, with its class and text. */
export function made<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = "",
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/** The element a click is on inside `root`: the focused one for a click a key sent (Enter, Space), which has no place. */
export const clicked = (root: ShadowRoot, event: MouseEvent): Element | null =>
  event.detail === 0 ? root.activeElement : root.elementFromPoint(event.clientX, event.clientY);

interface Guarded {
  readonly host: HTMLElement;
  readonly handle: (event: Event) => void;
  readonly lets: (event: Event, onHost: boolean) => boolean;
}

/** Whether the document's selection is a caret at `host`, as it is while a field of the host holds the caret. */
function selectionAt(host: HTMLElement): boolean {
  const selection = document.getSelection();
  return (
    selection?.isCollapsed === true &&
    selection.anchorNode === host.parentNode &&
    selection.anchorNode?.childNodes[selection.anchorOffset] === host
  );
}

/** What the extension draws in the page, in the order each asked to be guarded. */
const guarded: Guarded[] = [];

/** The one listener of each type for every host: the first host, in that order, that the event is on stops it. */
function guard(event: Event): void {
  for (const { host, handle, lets } of guarded) {
    // Typing in a field of the host moves the selection, whose `selectionchange` the browser sends to the document,
    // later: the page may have taken the focus meanwhile, but the selection still stands at the host.
    const onHost =
      host.isConnected &&
      (event.composedPath().includes(host) ||
        (event.type === "selectionchange" &&
          (document.activeElement === host || selectionAt(host))));
    if (!lets(event, onHost) && onHost) {
      event.stopImmediatePropagation();
      if (event.isTrusted) {
        handle(event);
      }
      return;
    }
  }
}

/**
 * Stops at the window each event whose path holds `host`, before the recorder's listeners and the page's registered
 * after the content script, and hands the tester's own to `handle`: one a page's script made stops there too and does
 * nothing. `lets` lets an event of the host go on to the page (a press the page started, which goes on over it). In the
 * top frame only, where the recorder draws.
 */
export function guardEvents(
  host: HTMLElement,
  handle: (event: Event) => void,
  lets: (event: Event, onHost: boolean) => boolean = () => false,
): void {
  if (globalThis.window !== globalThis.top) {
    return;
  }
  if (guarded.length === 0) {
    for (const type of pageEventTypes([HTMLElement.prototype])) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a type the window may send, any event.
      listen(type as keyof WindowEventMap, guard, true);
    }
  }
  guarded.push({ host, handle, lets });
}
