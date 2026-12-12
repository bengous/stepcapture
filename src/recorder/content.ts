// The recorder, injected in every frame: it turns the tester's clicks, fields and submits into steps for the service
// worker, and lets them point at an element to write an expected result or to copy its card.
import { ask } from "../ask.ts";
import { cardSavedNotice } from "../card/card-saved.ts";
import { copyCard, failed } from "../card/copy-card.ts";
import { descriptionOf } from "../element/describe.ts";
import type { ElementStepKind } from "../export/session.ts";
import {
  isPasswordField,
  maskingAlso,
  rememberPassword,
  watchShownPasswords,
} from "../mask/mask.ts";
import { rememberText } from "../mask/remember.ts";
import type { FieldsReport, Located, PageMessage } from "../messages.ts";
import { answerFields, fieldsReport, inViewTransition } from "../screenshots/fields-report.ts";
import { rememberedAround, shareRemembered } from "../screenshots/frame-memory.ts";
import { whereIs } from "../screenshots/highlight-page.ts";
import { watchScrolls } from "../screenshots/scrolled.ts";
import { showWidget, widgetCapturing } from "../widget/widget.ts";
import { locator } from "../xpath/locate.ts";
import { clickTargetOf, isField, isTyped, typedValueOf } from "./controls.ts";
import { editableText, editingHostOf, isEditingHost } from "./editable.ts";
import { askExpected, cancelCard } from "./expect-card.ts";
import { watchKeyChoices } from "./key-choice.ts";
import { listen } from "./listen.ts";
import { hideNotice, showNotice } from "./notice.ts";
import { currentPointing, pointingNow, startPointing, stopPointing } from "./pointing.ts";
import type { Pointing } from "./pointing.ts";
import { taken } from "./taken.ts";
import type { Point, Taken } from "./taken.ts";
import { watchTyping } from "./typed.ts";

const SUBMIT_AFTER_CLICK_MS = 1000;
// A press and the click that ends it, at most this far apart, are one gesture.
const PRESS_MS = 3000;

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
let pressed: { readonly element: Element; readonly at: number } | null = null;

/** Sends a step; the promise settles once the service worker has kept it, or not. */
function emit(
  kind: ElementStepKind,
  element: Element,
  note: string,
  point: Point,
  read?: Taken,
): Promise<unknown> {
  hideNotice();
  keyChoices.stepped();
  if (kind === "fill") {
    lastFill = { element, value: typedValueOf(element) };
  }
  const { mark, ...said } = read ?? taken(kind, element, point, maskValues);
  return ask({
    type: "step",
    step: { kind, ...said, note },
    mark,
    // A field is left often by what changes the page: where the top frame's fields were then is kept for its
    // screenshot (a frame's step has a `frameUrl`), and where the field was, for when its frame is gone by then.
    ...(kind === "fill" ? { located: whereIs(mark) } : {}),
    ...(kind === "fill" && said.frameUrl === null ? { fields: fieldsReport() } : {}),
  }).catch(() => {
    // The service worker says on the toolbar icon why a step was not kept (`saidIfLost`). A recorder left in the page
    // by a reloaded extension has no service worker left to tell.
  });
}

/**
 * A field's `change` fires only when it loses focus, which may come after the next step: the field being typed in is
 * written first, so the steps keep the order the tester acted in.
 */
function send(
  kind: ElementStepKind,
  element: Element,
  note = "",
  point: Point = null,
  read?: Taken,
): void {
  if (typing !== null && typing !== element) {
    void leave(typing);
  }
  if (kind === "fill" && typing === element) {
    typing = null;
  }
  void emit(kind, element, note, point, read);
}

/**
 * Writes the field being typed in, left by the tester. An editable element sends no `change`: its step comes here,
 * from the next step or the focus leaving it, unless its text is the one its last step wrote (a key that only formats
 * it, as Ctrl+B does, sends `input` too).
 */
function leave(field: Element): Promise<unknown> {
  typing = null;
  return !isEditingHost(field) ||
    lastFill.element !== field ||
    lastFill.value !== editableText(field)
    ? emit("fill", field, "", null)
    : Promise.resolve();
}

/**
 * The recording ends, starts, is resumed or cleared: the gestures under way belong to the one they began in, and none is
 * left for the next to finish (a field typed in, whose text counts as written so that the `change` the browser sends as
 * it is left writes nothing; a select a key opened). An expected result pointed at or written once the recording
 * stopped would make no step.
 */
function onState(state: { readonly recording: boolean; readonly maskValues: boolean }): void {
  ({ recording, maskValues } = state);
  if (typing !== null) {
    lastFill = { element: typing, value: typedValueOf(typing) };
  }
  typing = null;
  keyChoices.forget();
  if (!recording) {
    if (currentPointing() === "expect") {
      stopPointing();
    }
    cancelCard();
  }
}

function elementOf(node: EventTarget | null): Element | null {
  return node instanceof Element ? node : null;
}

function onInput(event: Event): void {
  // The element typed in, inside an open shadow root too, where `target` is the shadow root's host. A field in a shadow
  // root, which `passwordsShown` does not watch, is remembered as it is typed in.
  const element = elementOf(event.composedPath()[0] ?? null);
  if (element !== null && isPasswordField(element)) {
    rememberPassword(element);
  }
  if (!recording || element === null) {
    return;
  }
  // An editor sends `input` from its root; a paragraph inside it would be a field of its own.
  const field = isTyped(element) ? element : editingHostOf(element);
  if (field !== null) {
    typing = field;
    keyChoices.typedIn(field);
  }
}

/** An editable element sends no `change` when it is left: its step is written as the focus leaves it. */
function onFocusOut(event: FocusEvent): void {
  const field = typing;
  if (!recording || field === null || !isEditingHost(field)) {
    return;
  }
  const left = elementOf(event.composedPath()[0] ?? event.target);
  const next = event.relatedTarget;
  if (left !== null && field.contains(left) && !(next instanceof Node && field.contains(next))) {
    void leave(field);
  }
}

function onPointerDown(event: PointerEvent): void {
  const element = elementOf(event.composedPath()[0] ?? event.target);
  pressed = element === null ? null : { element, at: Date.now() };
}

/**
 * The element the tester clicked: the one they pressed, when the click went to an element around it. A browser sends
 * the click to the nearest element holding both the press and the release, and a select that opens on the press (MUI's)
 * puts a backdrop under the pointer before the release: the click would go to `body`, which says nothing.
 */
function clickedOf(event: MouseEvent): Element | null {
  const clicked = elementOf(event.composedPath()[0] ?? event.target);
  const press = pressed;
  pressed = null;
  if (
    clicked === null ||
    press === null ||
    event.detail === 0 ||
    Date.now() - press.at > PRESS_MS ||
    press.element === clicked ||
    !press.element.isConnected ||
    !clicked.contains(press.element)
  ) {
    return clicked;
  }
  return press.element;
}

function onClick(event: MouseEvent): void {
  const clicked = clickedOf(event);
  const element = clicked === null ? null : clickTargetOf(clicked);
  if (!recording || pointingNow(event) || element === null || !event.isTrusted) {
    return;
  }
  if (keyChoices.isKeyClick(event, element)) {
    // The click a native button sends for the key that chose it: the choice is a step already.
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
  send("click", element, "", event.detail === 0 ? null : { x: event.clientX, y: event.clientY });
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
    copyCard(element, locator(element), copyMasks ?? true).catch(failed);
    return;
  }
  // Read as it is pointed at: the page goes on while the tester types, and may redraw or remove the element.
  const read = taken("expect", element, null, maskValues);
  const { name, text, tag } = descriptionOf(element, maskValues);
  void askExpected(element, name || text.slice(0, 60) || tag).then((note) => {
    if (note !== null && recording) {
      send("expect", element, note, null, read);
    }
  });
}

watchShownPasswords();
watchScrolls();
shareRemembered();
maskingAlso(() => rememberedAround());
const keyChoices = watchKeyChoices({
  active: (event) => recording && !pointingNow(event),
  types: (element) => isTyped(element) || editingHostOf(element) !== null,
  chosen: (opener, option) => {
    if (opener !== null) {
      send("click", opener);
    }
    send("click", option);
  },
});
watchTyping(
  (field, value) => {
    const password = isPasswordField(field);
    if (recording && (maskValues || password)) {
      rememberText(value, password);
    }
  },
  () => recording,
);
listen("pointerdown", onPointerDown, true);
listen("click", onClick, true);
listen("change", onChange, true);
listen("input", onInput, true);
listen("focusout", onFocusOut, true);
listen("submit", onSubmit, true);

/**
 * The recording ends: the field still being typed in is its last step, written under its rules before it ends. The
 * frame that has one answers once that step is kept; the others stay silent.
 */
function settle(respond: (reply: true) => void): boolean {
  const left = recording && typing !== null ? leave(typing) : null;
  void left?.then(() => {
    respond(true);
  });
  return left !== null;
}

/** What the recorder answers the service worker: a capture's answer is the document's own token (`widgetCapturing`). */
type Reply = FieldsReport | Located | string | true;

chrome.runtime.onMessage.addListener(
  (message: PageMessage, _sender, respond: (reply: Reply) => void) => {
    // Sent to the top frame alone, as `widget` is (`src/worker/widget.ts`).
    if (message.type === "capturing") {
      void widgetCapturing(message.on).then(respond);
      return true;
    }
    if (message.type === "settle") {
      return settle(respond);
    }
    if (message.type === "widget") {
      showWidget(message.view);
    } else if (message.type === "fields") {
      answerFields(message.round, respond);
    } else if (message.type === "whereIs") {
      respond(whereIs(message.mark));
    } else if (message.type === "transition") {
      // Asked often while a transition runs: a frame outside one stays silent rather than answer for the others.
      if (inViewTransition()) {
        respond(true);
      }
    } else if (message.type === "state") {
      onState(message);
    } else if (message.type === "copy") {
      copyMasks = null;
      ask({ type: "status" }).then(
        (status) => {
          copyMasks = status.maskValues;
        },
        () => {
          // Unanswered, the card masks values (`copyMasks ?? true`).
        },
      );
      startPointing("copy", onChosen);
    } else if (message.type === "card-saved") {
      // A save dialog may hold the files past the next pointing, whose prompt must stay until it ends.
      if (currentPointing() === null) {
        showNotice(cardSavedNotice(message.files));
      }
    } else if (message.type === "unpick") {
      stopPointing();
      cancelCard();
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
    // `null` but in the top frame of the tab the widget shows in.
    showWidget(status.widget);
  },
  () => {
    // Unanswered, the recorder stays idle until the service worker sends its state (`state`), as a recording starts.
  },
);
