// The card where the tester writes the expected result of the element they pointed at, drawn by the recorder in the
// top frame: the element framed, a field, Enter to add, Esc or a click outside to cancel. It lives in a closed shadow
// root under `<html>`, styled by a constructed stylesheet that a page's style policy does not refuse, graphite in the
// theme's dark scheme as the widget is. Every event it receives stops at the window before the recorder's listeners
// and the page's: nothing typed in it reaches the page or becomes a step. It is gone, and the page drawn without it,
// before the step is sent: no screenshot shows it.
import { DARK, PAGE, SANS } from "../theme/palette.ts";
import { listen } from "./listen.ts";

const CSS = `
:host { all: initial; }
.backdrop { position: fixed; inset: 0; pointer-events: auto; }
.frame {
  position: fixed;
  box-sizing: border-box;
  border: 2px solid ${PAGE.pointBorder};
  background: ${PAGE.pointFill};
  pointer-events: none;
}
.expect-card {
  position: fixed;
  box-sizing: border-box;
  width: min(360px, calc(100vw - 16px));
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  font: 13px/1.4 ${SANS};
  color: ${DARK.ink};
  background: ${DARK.surface};
  border: 1px solid ${DARK.line};
  border-radius: 12px;
  box-shadow: 0 12px 32px -10px rgb(0 0 0 / 0.5), 0 2px 6px rgb(0 0 0 / 0.25);
  pointer-events: auto;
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
button {
  font: inherit;
  padding: 6px 10px;
  color: ${DARK.ink};
  background: ${DARK.soft};
  border: 1px solid ${DARK.line};
  border-radius: 8px;
  cursor: pointer;
}
button:focus-visible { outline: 2px solid ${DARK.accent}; outline-offset: 2px; }
button.primary { font-weight: 600; color: ${DARK.accentInk}; background: ${DARK.accent}; border-color: ${DARK.accent}; }
button:disabled { cursor: default; opacity: 0.45; }
`;

/** The room kept between the element and the card, and between the card and the viewport's edges. */
const GAP_PX = 8;
/** A click outside the card this soon after it opened is the rest of a double click on the element, not a cancel. */
const OPENING_MS = 600;
let openedAt = 0;

const host = document.createElement("stepcapture-expect");
const root = host.attachShadow({ mode: "closed" });
const backdrop = document.createElement("div");
backdrop.className = "backdrop";
const frame = document.createElement("div");
frame.className = "frame";
const card = document.createElement("form");
card.className = "expect-card";
card.setAttribute("role", "dialog");
card.setAttribute("aria-label", "Résultat attendu");
const title = document.createElement("p");
title.className = "title";
title.textContent = "Résultat attendu";
const of = document.createElement("p");
of.className = "of";
const field = document.createElement("input");
field.setAttribute("aria-label", "Résultat attendu");
field.placeholder = "Ce que vous devez voir ici";
field.autocomplete = "off";
const hint = document.createElement("span");
hint.className = "hint";
hint.textContent = "Entrée pour ajouter, Échap pour annuler";
const cancel = document.createElement("button");
cancel.type = "button";
cancel.textContent = "Annuler";
const add = document.createElement("button");
add.type = "button";
add.className = "primary";
add.textContent = "Ajouter";
const row = document.createElement("div");
row.className = "row";
row.append(hint, cancel, add);
card.append(title, of, field, row);
root.append(backdrop, frame, card);
host.style.setProperty("all", "initial", "important");
host.style.setProperty("position", "fixed", "important");
host.style.setProperty("inset", "0", "important");
host.style.setProperty("z-index", "2147483647", "important");

let answer: ((note: string | null) => void) | null = null;

function drawn(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

/** Closes the card with `note`, or `null` when cancelled; the answer comes once the page is drawn without it. */
function close(note: string | null): void {
  const answered = answer;
  if (answered === null) {
    return;
  }
  answer = null;
  host.remove();
  navigation.removeEventListener("navigate", cancelCard);
  void drawn().then(() => {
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

/** Places the frame on the element and the card under it, or above it when there is no room below. */
function place(element: Element): void {
  const box = element.getBoundingClientRect();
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

/**
 * Asks the expected result of `element`, named `name` for the tester: the note typed, or `null` once cancelled. A
 * card already open is cancelled first.
 */
export function askExpected(element: Element, name: string): Promise<string | null> {
  cancelCard();
  if (root.adoptedStyleSheets.length === 0) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
  }
  of.textContent = `Pour : ${name}`;
  of.title = name;
  field.value = "";
  add.disabled = true;
  document.documentElement.append(host);
  place(element);
  field.focus();
  openedAt = performance.now();
  navigation.addEventListener("navigate", cancelCard);
  return new Promise((resolve) => {
    answer = resolve;
  });
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    cancelCard();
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
  const under =
    event.detail === 0 ? root.activeElement : root.elementFromPoint(event.clientX, event.clientY);
  if (under === add) {
    confirm();
  } else if (
    under === cancel ||
    (under === backdrop && performance.now() - openedAt > OPENING_MS)
  ) {
    cancelCard();
  }
}

// Every event the tester's gestures and keys send in the card: they stop at the window, before the recorder's
// listeners and the page's registered after them, and the card handles them there, the tester's own only.
const GUARDED = [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "pointerover",
  "pointerout",
  "mousedown",
  "mousemove",
  "mouseup",
  "mouseover",
  "mouseout",
  "click",
  "dblclick",
  "auxclick",
  "contextmenu",
  "wheel",
  "touchstart",
  "touchmove",
  "touchend",
  "touchcancel",
  "keydown",
  "keyup",
  "keypress",
  "focusin",
  "focusout",
  "beforeinput",
  "input",
  "compositionstart",
  "compositionupdate",
  "compositionend",
  "paste",
  "copy",
  "cut",
  "selectstart",
  "dragstart",
] as const;

function guard(event: Event): void {
  if (answer === null || !event.composedPath().includes(host)) {
    return;
  }
  event.stopImmediatePropagation();
  // An event a page's script made: it stops here too, and does nothing in the card.
  if (!event.isTrusted) {
    return;
  }
  if (event instanceof KeyboardEvent && event.type === "keydown") {
    onKey(event);
  } else if (event instanceof MouseEvent && event.type === "click") {
    onClick(event);
  } else if (event instanceof MouseEvent && event.type === "mousedown") {
    keepTyping(event);
  } else if (event.type === "input") {
    add.disabled = field.value.trim() === "";
  }
}

if (globalThis.window === globalThis.top) {
  for (const type of GUARDED) {
    listen(type, guard, true);
  }
}
