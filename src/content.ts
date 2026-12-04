// The recorder, injected in every frame: it turns the tester's clicks, fields and submits into steps for the service
// worker, and lets them point at an element to write an expected result or to copy its card.
import { ask } from "./ask.ts";
import { copyCard, failed, hideNotice } from "./copy-card.ts";
import { descriptionOf } from "./describe.ts";
import { targetOf } from "./element.ts";
import type { PageMessage } from "./messages.ts";
import type { ElementStepKind } from "./session.ts";

const INTERACTIVE =
  "a[href], button, summary, label, [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=radio], [role=switch], [role=treeitem], input, select, textarea";
const FIELD_TYPES: ReadonlySet<string> = new Set([
  "checkbox",
  "radio",
  "text",
  "email",
  "password",
  "search",
  "tel",
  "url",
  "number",
  "date",
  "datetime-local",
  "month",
  "time",
  "week",
  "color",
  "range",
  "file",
]);
const UNTYPED_INPUTS: ReadonlySet<string> = new Set([
  "checkbox",
  "radio",
  "file",
  "range",
  "color",
  "button",
  "submit",
  "reset",
  "image",
  "hidden",
]);
const SUBMIT_AFTER_CLICK_MS = 1000;

const PICK_SWALLOWED = ["pointerdown", "pointerup", "mousedown", "mouseup", "dblclick"] as const;

let recording = false;
let maskValues = false;
/** What a pointed element is for: an expected result in the recording, or a card on the clipboard. */
type Pointing = "expect" | "copy";
let picking: Pointing | null = null;
let lastSubmitClick = 0;
let typing: Element | null = null;
let lastFill: { readonly element: Element | null; readonly value: string } = {
  element: null,
  value: "",
};

function count(xpath: string): number {
  try {
    return document.evaluate(`count(${xpath})`, document, null, XPathResult.NUMBER_TYPE, null)
      .numberValue;
  } catch {
    return 0;
  }
}

function isTyped(element: Element): boolean {
  return (
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && !UNTYPED_INPUTS.has(element.type))
  );
}

function emit(kind: ElementStepKind, element: Element, note: string): void {
  if (
    kind === "fill" &&
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
  ) {
    lastFill = { element, value: element.value };
  }
  ask({
    type: "step",
    step: {
      kind,
      url: location.href,
      title: document.title,
      frameUrl: globalThis.window === globalThis.top ? null : location.href,
      target: targetOf(element, count, maskValues),
      note,
    },
  }).catch(() => {});
}

/**
 * A field's `change` fires only when it loses focus, which may come after the next step: the field being typed in is
 * written first, so the steps keep the order the tester acted in.
 */
function send(kind: ElementStepKind, element: Element, note = ""): void {
  if (typing !== null && typing !== element) {
    const field = typing;
    typing = null;
    emit("fill", field, "");
  }
  if (kind === "fill" && typing === element) {
    typing = null;
  }
  emit(kind, element, note);
}

function elementOf(node: EventTarget | null): Element | null {
  return node instanceof Element ? node : null;
}

function onInput(event: Event): void {
  const element = elementOf(event.target);
  if (recording && element !== null && isTyped(element)) {
    typing = element;
  }
}

function isField(element: Element): boolean {
  if (element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
    return true;
  }
  return element instanceof HTMLInputElement && FIELD_TYPES.has(element.type);
}

function onClick(event: MouseEvent): void {
  const clicked = elementOf(event.composedPath()[0] ?? event.target);
  const element = clicked?.closest(INTERACTIVE) ?? clicked;
  if (!recording || picking !== null || element === null || !event.isTrusted) {
    return;
  }
  if (isField(element)) {
    return;
  }
  if (element instanceof HTMLLabelElement && element.control !== null && isField(element.control)) {
    return;
  }
  const submits =
    (element instanceof HTMLButtonElement && element.type === "submit") ||
    (element instanceof HTMLInputElement && element.type === "submit");
  lastSubmitClick = submits ? Date.now() : 0;
  send("click", element);
}

function onChange(event: Event): void {
  const element = elementOf(event.target);
  if (!recording || element === null) {
    return;
  }
  if (element instanceof HTMLSelectElement) {
    send("select", element);
  } else if (
    element instanceof HTMLInputElement &&
    (element.type === "checkbox" || element.type === "radio")
  ) {
    send("check", element);
  } else if (
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
    (typing === element || lastFill.element !== element || lastFill.value !== element.value)
  ) {
    send("fill", element);
  }
}

function onSubmit(event: SubmitEvent): void {
  const form = elementOf(event.target);
  if (!recording || form === null || Date.now() - lastSubmitClick < SUBMIT_AFTER_CLICK_MS) {
    return;
  }
  send("submit", form);
}

const highlight = document.createElement("div");
highlight.style.cssText =
  "position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #d9480f;background:rgba(217,72,15,.12);display:none";

function onPickMove(event: MouseEvent): void {
  const element = elementOf(event.composedPath()[0] ?? event.target);
  if (element === null) {
    return;
  }
  const box = element.getBoundingClientRect();
  Object.assign(highlight.style, {
    display: "block",
    left: `${String(box.left)}px`,
    top: `${String(box.top)}px`,
    width: `${String(box.width)}px`,
    height: `${String(box.height)}px`,
  });
}

function swallow(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

// A frame is a page of its own, where the top frame hears no click: pointed at as one element, the frame itself.
const framesAsElements = document.createElement("style");
framesAsElements.textContent = "iframe, frame { pointer-events: none !important }";

function stopPicking(): void {
  picking = null;
  highlight.remove();
  framesAsElements.remove();
  highlight.style.display = "none";
  globalThis.removeEventListener("mousemove", onPickMove, true);
  globalThis.removeEventListener("click", onPickClick, true);
  globalThis.removeEventListener("keydown", onPickKey, true);
  for (const type of PICK_SWALLOWED) {
    globalThis.removeEventListener(type, swallow, true);
  }
}

function onPickClick(event: MouseEvent): void {
  swallow(event);
  const element = elementOf(event.composedPath()[0] ?? event.target);
  const pointing = picking;
  stopPicking();
  if (element === null) {
    return;
  }
  if (pointing === "copy") {
    copyCard(element, count, recording && maskValues).catch(failed);
    return;
  }
  const { name, text, tag } = descriptionOf(element);
  // oxlint-disable-next-line no-alert -- the page's own prompt is the one input that works on any site without injecting UI
  const note = globalThis.prompt(`Résultat attendu pour ${name || text.slice(0, 60) || tag} :`);
  if (note !== null && note.trim() !== "") {
    send("expect", element, note.trim());
  }
}

function onPickKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    swallow(event);
    stopPicking();
  }
}

function startPicking(pointing: Pointing): void {
  if (picking !== null || globalThis.window !== globalThis.top) {
    return;
  }
  picking = pointing;
  hideNotice();
  document.documentElement.append(highlight);
  if (pointing === "copy") {
    document.documentElement.append(framesAsElements);
  }
  globalThis.addEventListener("mousemove", onPickMove, true);
  globalThis.addEventListener("click", onPickClick, true);
  globalThis.addEventListener("keydown", onPickKey, true);
  for (const type of PICK_SWALLOWED) {
    globalThis.addEventListener(type, swallow, true);
  }
}

globalThis.addEventListener("click", onClick, true);
globalThis.addEventListener("change", onChange, true);
globalThis.addEventListener("input", onInput, true);
globalThis.addEventListener("submit", onSubmit, true);

chrome.runtime.onMessage.addListener((message: PageMessage) => {
  if (message.type === "state") {
    ({ recording, maskValues } = message);
    if (!recording && picking === "expect") {
      stopPicking();
    }
  } else if (message.type === "copy") {
    startPicking("copy");
  } else if (recording) {
    startPicking("expect");
  }
  return false;
});

// oxlint-disable-next-line unicorn/prefer-top-level-await -- a manifest content script is a classic script, which has none.
void ask({ type: "status" }).then(
  (status) => {
    ({ recording, maskValues } = status);
  },
  () => {},
);
