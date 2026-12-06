// The recorder, injected in every frame: it turns the tester's clicks, fields and submits into steps for the service
// worker, and lets them point at an element to write an expected result or to copy its card.
import { ask } from "./ask.ts";
import { cardSavedNotice } from "./card-saved.ts";
import { copyCard, failed } from "./copy-card.ts";
import { descriptionOf } from "./describe.ts";
import { targetOf } from "./element.ts";
import { fieldsReport, reportsForItself } from "./fields-report.ts";
import { isPasswordField, rememberPassword } from "./mask.ts";
import type { FieldsReport, PageMessage } from "./messages.ts";
import { hideNotice, showNotice } from "./notice.ts";
import { currentPointing, pointingNow, startPointing, stopPointing } from "./pointing.ts";
import type { Pointing } from "./pointing.ts";
import { watchScrolls } from "./scrolled.ts";
import type { ElementStepKind } from "./session.ts";

const INTERACTIVE =
  "a[href], button, summary, label, [role=button], [role=link], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=checkbox], [role=radio], [role=switch], [role=treeitem], [role=combobox], [role=slider], [role=spinbutton], input, select, textarea";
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

let recording = false;
let maskValues = false;
// A card masks typed values as the recording does, whichever tab it comes from: `status` answers it for any tab.
// Masked until that answer arrives.
let copyMasks: boolean | null = null;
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
  hideNotice();
  if (
    kind === "fill" &&
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
  ) {
    lastFill = { element, value: element.value };
  }
  const top = globalThis.window === globalThis.top;
  ask({
    type: "step",
    step: {
      kind,
      url: location.href,
      title: document.title,
      frameUrl: top ? null : location.href,
      target: targetOf(element, count, maskValues),
      note,
    },
    // A field is left often by what changes the page: where the fields were then is kept for its screenshot.
    ...(kind === "fill" && top ? { fields: fieldsReport() } : {}),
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
  // A field in a shadow root, which `passwordsShown` does not watch, is remembered as it is typed in.
  const typed = elementOf(event.composedPath()[0] ?? null);
  if (typed !== null && isPasswordField(typed)) {
    rememberPassword(typed);
  }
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
  if (!recording || pointingNow(event) || element === null || !event.isTrusted) {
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

function onChosen(pointing: Pointing, element: Element): void {
  if (pointing === "copy") {
    copyCard(element, count, copyMasks ?? true).catch(failed);
    return;
  }
  const { name, text, tag } = descriptionOf(element, maskValues);
  // oxlint-disable-next-line no-alert -- the page's own prompt is the one input that works on any site without injecting UI
  const note = globalThis.prompt(`Résultat attendu pour ${name || text.slice(0, 60) || tag} :`);
  if (note !== null && note.trim() !== "") {
    send("expect", element, note.trim());
  }
}

// A "show password" button turns the field into one of type `text`: what was a password field stays one, in a step
// or a card, recording or not.
const passwordsShown = new MutationObserver((changes) => {
  for (const { target, oldValue } of changes) {
    if (target instanceof HTMLInputElement && oldValue?.toLowerCase() === "password") {
      rememberPassword(target);
    }
  }
});
passwordsShown.observe(document, {
  subtree: true,
  attributeFilter: ["type"],
  attributeOldValue: true,
});

watchScrolls();
globalThis.addEventListener("click", onClick, true);
globalThis.addEventListener("change", onChange, true);
globalThis.addEventListener("input", onInput, true);
globalThis.addEventListener("submit", onSubmit, true);

chrome.runtime.onMessage.addListener(
  (message: PageMessage, _sender, respond: (report: FieldsReport) => void) => {
    if (message.type === "fields") {
      // The top frame answers; a frame its parent cannot read sends its own report. Recording or not: a card needs it.
      if (globalThis.window === globalThis.top) {
        respond(fieldsReport());
      } else if (reportsForItself()) {
        ask({
          type: "fields",
          round: message.round,
          report: fieldsReport(),
        }).catch(() => {});
      }
    } else if (message.type === "state") {
      ({ recording, maskValues } = message);
      if (!recording && currentPointing() === "expect") {
        stopPointing();
      }
    } else if (message.type === "copy") {
      copyMasks = null;
      ask({ type: "status" }).then(
        (status) => {
          copyMasks = status.maskValues;
        },
        () => {},
      );
      startPointing("copy", onChosen);
    } else if (message.type === "card-saved") {
      // A save dialog may hold the files past the next pointing, whose prompt must stay until it ends.
      if (currentPointing() === null) {
        showNotice(cardSavedNotice(message.files));
      }
    } else if (recording) {
      startPointing("expect", onChosen);
    }
    return false;
  },
);

// oxlint-disable-next-line unicorn/prefer-top-level-await -- a manifest content script is a classic script, which has none.
void ask({ type: "status" }).then(
  (status) => {
    ({ recording, maskValues } = status);
  },
  () => {},
);
