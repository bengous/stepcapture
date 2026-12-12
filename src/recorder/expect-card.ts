// The card where the tester writes the expected result of the element they pointed at, drawn by the recorder in the
// top frame: the element framed, a field, Enter to add, Esc or a click outside to cancel. It is built as the widget is
// (`in-page.ts`), and it opens as a modal dialog of its own: the browser's top layer puts it above the page's own modal
// dialog, and makes the rest of the page inert, so that no script of the page takes the focus away from its field. Every
// event it receives stops at the window: nothing typed in it reaches the page. It is gone, and the page drawn without
// it, before the step is sent: no screenshot shows it.
import { DARK, PAGE } from "../theme/palette.ts";
import { clicked, closedHost, guardEvents, hostStyle, made, openShadowRoots } from "./in-page.ts";
import { listen } from "./listen.ts";
import { showNotice } from "./notice.ts";
import { afterPaint } from "./page-events.ts";

const CSS = `
.layer {
  position: fixed;
  inset: 0;
  width: auto;
  height: auto;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  overflow: visible;
  background: transparent;
}
.layer::backdrop { background: transparent; }
.backdrop { position: fixed; inset: 0; }
.frame {
  position: fixed;
  box-sizing: border-box;
  border: 2px solid ${PAGE.pointBorder};
  background: ${PAGE.pointFill};
  pointer-events: none;
}
.expect-card {
  position: fixed;
  width: min(360px, calc(100vw - 16px));
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
}
.title { margin: 0; font-weight: 600; }
.of { margin: 0; color: ${DARK.muted}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
input {
  box-sizing: border-box;
  width: 100%;
  padding: 7px 9px;
  font: inherit;
  color: ${DARK.ink};
  background: ${DARK.soft};
  border: 1px solid ${DARK.line};
  border-radius: 6px;
}
input:focus { outline: 2px solid ${DARK.accent}; outline-offset: 1px; }
.row { display: flex; align-items: center; gap: 6px; }
.hint { flex: 1; font-size: 11.5px; color: ${DARK.muted}; }
`;

/** The room kept between the element and the card, and between the card and the viewport's edges. */
const GAP_PX = 8;
/** A click outside the card this soon after it opened is the rest of a double click on the element, not a cancel. */
const OPENING_MS = 600;

const { host, root, dress } = closedHost("stepcapture-expect", CSS);
hostStyle(host, { position: "fixed", left: "0", top: "0", width: "0", height: "0" });
const layer = made("dialog", "layer");
const backdrop = made("div", "backdrop");
const frame = made("div", "frame");
const card = made("div", "expect-card surface");
card.setAttribute("role", "group");
card.setAttribute("aria-label", "Résultat attendu");
const of = made("p", "of");
const field = made("input", "");
field.setAttribute("aria-label", "Résultat attendu");
field.placeholder = "Ce que vous devez voir ici";
field.autocomplete = "off";
const cancel = made("button", "", "Annuler");
const add = made("button", "primary", "Ajouter");
for (const button of [cancel, add]) {
  button.type = "button";
}
const row = made("div", "row");
row.append(made("span", "hint", "Entrée pour ajouter, Échap pour annuler"), cancel, add);
card.append(made("p", "title", "Résultat attendu"), of, field, row);
layer.append(backdrop, frame, card);
root.append(layer);
// The dialog's own Esc: the card handles the key first (`onKey`), this is in case the browser closes it otherwise.
layer.addEventListener("cancel", (event) => {
  event.preventDefault();
  cancelCard();
});

let answer: ((note: string | null) => void) | null = null;
let chosen: Element | null = null;
let openedAt = 0;

/** Places the frame on the element and the card under it, or above it when there is no room below. */
function place(): void {
  if (chosen === null || !chosen.isConnected) {
    return;
  }
  const box = chosen.getBoundingClientRect();
  Object.assign(frame.style, {
    left: `${String(box.left)}px`,
    top: `${String(box.top)}px`,
    width: `${String(box.width)}px`,
    height: `${String(box.height)}px`,
  });
  const size = card.getBoundingClientRect();
  const below = box.bottom + GAP_PX;
  const above = box.top - GAP_PX - size.height;
  const top =
    below + size.height <= innerHeight - GAP_PX
      ? below
      : above >= GAP_PX
        ? above
        : innerHeight - GAP_PX - size.height;
  const left = Math.min(Math.max(GAP_PX, box.left), innerWidth - GAP_PX - size.width);
  card.style.left = `${String(Math.max(GAP_PX, left))}px`;
  card.style.top = `${String(Math.max(GAP_PX, top))}px`;
}

// While the card is open, it follows the element as the page scrolls or the window changes size.
const FOLLOWED = ["scroll", "resize"] as const;

/** Closes the card with `note`, or `null` when cancelled; the answer comes once the page is drawn without it. */
function close(note: string | null): void {
  const answered = answer;
  if (answered === null) {
    return;
  }
  answer = null;
  chosen = null;
  if (layer.open) {
    layer.close();
  }
  host.remove();
  for (const type of FOLLOWED) {
    removeEventListener(type, place, true);
  }
  navigation.removeEventListener("navigate", cancelCard);
  void afterPaint().then(() => {
    answered(note);
  });
}

/** Cancels the card: the recording stops, another pointing starts, the page moves to another address. */
export function cancelCard(): void {
  close(null);
}

function confirm(): void {
  const note = field.value.trim();
  if (note !== "") {
    close(note);
  }
}

const isOpenMenu = (node: Node): boolean =>
  node instanceof HTMLElement && node.popover === "auto" && node.matches(":popover-open");

/**
 * Opens the layer: a modal dialog, unless the page shows a popover that closes itself on another modal (a menu): the
 * card then is a popover of its own, which leaves the page's open, the element pointed at in it too.
 */
function open(): void {
  // In the open shadow roots too, where the document's query does not reach.
  const menuOpen = [document, ...openShadowRoots(document)].some((scope) =>
    [...scope.querySelectorAll(":popover-open")].some((shown) => isOpenMenu(shown)),
  );
  if (menuOpen && document.querySelector(":modal") === null) {
    layer.popover = "manual";
    layer.showPopover();
  } else {
    layer.removeAttribute("popover");
    layer.showModal();
  }
}

/**
 * Asks the expected result of `element`, named `name` for the tester: the note typed, or `null` once cancelled. A
 * card already open is cancelled first.
 */
export function askExpected(element: Element, name: string): Promise<string | null> {
  cancelCard();
  dress();
  chosen = element;
  of.textContent = `Pour : ${name}`;
  of.title = name;
  field.value = "";
  add.disabled = true;
  document.documentElement.append(host);
  open();
  place();
  field.focus();
  openedAt = performance.now();
  for (const type of FOLLOWED) {
    addEventListener(type, place, { capture: true, passive: true });
  }
  navigation.addEventListener("navigate", cancelCard);
  return new Promise((resolve) => {
    answer = resolve;
  });
}

/** Tab and Shift+Tab go round the card's field and buttons, never to the page. */
function turn(backwards: boolean): void {
  const stops = [field, cancel, add].filter((stop) => !stop.disabled);
  const at = stops.findIndex((stop) => stop === root.activeElement);
  stops.at((at + (backwards ? -1 : 1)) % stops.length)?.focus();
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    cancelCard();
  } else if (event.key === "Tab") {
    event.preventDefault();
    turn(event.shiftKey);
  } else if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    confirm();
  }
}

/** A press anywhere but in the field leaves the keyboard in it: the second press of a double click on the element too. */
function keepTyping(event: MouseEvent): void {
  if (root.elementFromPoint(event.clientX, event.clientY) !== field) {
    event.preventDefault();
  }
}

function onClick(event: MouseEvent): void {
  const under = clicked(root, event);
  if (under === add) {
    confirm();
  } else if (
    under === cancel ||
    (under === backdrop && performance.now() - openedAt > OPENING_MS)
  ) {
    cancelCard();
  }
}

/** Said when the page keeps the keyboard from the card, which then closes rather than look alive while the page types. */
const LOST_KEYBOARD =
  "La page a repris le clavier : le résultat attendu n'est pas ajouté. Pointez l'élément à nouveau.";

/** Whether the card has the keyboard: the focus is in its host, on its field or a button. */
const hasKeyboard = (): boolean => document.activeElement === host && root.activeElement !== null;

/**
 * Puts the card back on top of the top layer: a modal the page opened since goes under it, inert. Shown again, the
 * dialog gives its field the keyboard, as a popover too.
 */
function raise(): void {
  if (layer.matches(":popover-open")) {
    layer.hidePopover();
    layer.showPopover();
  } else if (layer.open) {
    layer.close();
    layer.showModal();
  }
}

/**
 * The page took the focus while the card is open (a modal of its own, a script's `focus()`) or took the card out: the
 * card goes back on top and takes the keyboard back, or, when it cannot, closes and says why.
 */
let takingBack = false;
function takeBack(): void {
  if (answer === null || takingBack || hasKeyboard()) {
    return;
  }
  // Closing the dialog to raise it gives the focus back to the page for a moment: that `focusin` is this one's own.
  takingBack = true;
  if (host.isConnected) {
    raise();
  }
  takingBack = false;
  if (!hasKeyboard()) {
    cancelCard();
    showNotice(LOST_KEYBOARD);
  }
}

/**
 * A key that reaches the page while the card is open is the card's: the page does not hear it, and the card takes the
 * keyboard back. Its character follows the focus into the field.
 */
function keyOutside(event: KeyboardEvent): void {
  if (answer === null || !event.isTrusted || event.composedPath().includes(host)) {
    return;
  }
  event.stopImmediatePropagation();
  takeBack();
}

if (globalThis.window === globalThis.top) {
  listen("focusin", takeBack, true);
  for (const type of ["keydown", "keypress", "keyup"] as const) {
    listen(type, keyOutside, true);
  }
}

guardEvents(host, (event) => {
  if (answer === null) {
    return;
  }
  if (event instanceof KeyboardEvent && event.type === "keydown") {
    onKey(event);
  } else if (event instanceof MouseEvent && event.type === "mousedown") {
    keepTyping(event);
  } else if (event instanceof MouseEvent && event.type === "click") {
    onClick(event);
  } else if (event.type === "input") {
    add.disabled = field.value.trim() === "";
  }
});
