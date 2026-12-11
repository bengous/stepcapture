// The widget the recorder draws in the top frame of the recorded page when the settings choose it: the recording's
// state, its last steps and its buttons, in a card the tester drags anywhere with the mouse or a finger, or sends to an
// edge with the arrow keys, which settles against the nearest edge or corner and folds into a pill.
//
// It is in the page without being part of it (`dom.ts`): none of its gestures reaches the page or the recorder
// (`guard`), a press never moves the page's focus, and it is off the screen during each capture (`widgetCapturing`,
// asked by the service worker in `out-of-shot.ts`) and while the tester points at an element.
import { ask } from "../ask.ts";
import type { WidgetPlace, WidgetView } from "../messages.ts";
import { listen } from "../recorder/listen.ts";
import { WIDGET_ACTIONS } from "./actions.ts";
import { drawnParts } from "./card.ts";
import type { Act } from "./card.ts";
import { box, dress, host, hostStyle, onScreen, root } from "./dom.ts";
import { Drag } from "./drag.ts";
import { nudged, pointOf, snapped } from "./snap.ts";
import type { Point, Size } from "./snap.ts";

/**
 * The widget comes back by itself if the service worker never says the capture is over: later than the service worker
 * waits for the page to answer (`WIDGET_OFF_WAIT_MS` in `out-of-shot.ts`), so that it never comes back before a capture.
 */
const CAPTURE_SAFETY_MS = 5000;
/** How long the widget takes to appear; it is not animated into place meanwhile. */
const ENTER_MS = 300;

// Every event a gesture on the widget sends that the page could hear: they stop at the window, before the recorder's
// listeners and the page's registered after them, and the widget handles them there, the tester's only.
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
  "selectstart",
  "dragstart",
] as const;
// A press neither selects the page's text nor moves the focus: the field the tester was in stays focused.
const NO_DEFAULT: ReadonlySet<string> = new Set([
  "pointerdown",
  "mousedown",
  "selectstart",
  "dragstart",
]);

let view: WidgetView | null = null;
let place: WidgetPlace | null = null;
let capturing = 0;
let pointing = false;
let safety: ReturnType<typeof setTimeout> | undefined;
/** The number of the last step drawn: the ones after it come in. */
let seen = 0;

const shows = (): boolean => view !== null && capturing === 0 && !pointing;

const viewport = (): Size => ({
  width: document.documentElement.clientWidth || innerWidth,
  height: innerHeight,
});

/** What undoes the tab's zoom (`hostStyle`): the widget's own lengths are its, the page's are this much larger. */
const scale = (): number => 1 / (view?.zoom ?? 1);

const size = (): Size => ({
  width: box.offsetWidth * scale(),
  height: box.offsetHeight * scale(),
});

function moveTo(point: Point): void {
  box.style.setProperty("--left", `${String(Math.round(point.left / scale()))}px`);
  box.style.setProperty("--top", `${String(Math.round(point.top / scale()))}px`);
}

const at = (): Point => ({
  left: (Number.parseFloat(box.style.getPropertyValue("--left")) || 0) * scale(),
  top: (Number.parseFloat(box.style.getPropertyValue("--top")) || 0) * scale(),
});

function keepPlace(next: WidgetPlace): void {
  place = next;
  // Refused once the widget is no longer chosen: the place it had matters no more.
  ask({ type: "widget-place", place: next }).catch(() => {});
}

const drag = new Drag(host, {
  at,
  moveTo,
  size,
  viewport,
  lifted: (on) => {
    box.classList.toggle("lifted", on);
  },
  dropped: (point, velocity) => {
    if (place !== null) {
      keepPlace({ ...snapped(point, velocity, size(), viewport()), open: place.open });
      settle();
    }
  },
});

/** Moves the widget to its place, unless the tester is dragging it. */
function settle(): void {
  if (place !== null && !drag.dragging) {
    moveTo(pointOf(place, size(), viewport()));
  }
}

/** How many times the widget goes back into a page that takes it off, until the service worker sends it again. */
const PUT_BACK_TRIES = 3;
/** The wait before it goes back the first time; each next wait is twice the last. */
const PUT_BACK_FIRST_MS = 100;
let putBack = 0;
let putting: ReturnType<typeof setTimeout> | undefined;

// A page that empties `<html>` or writes its document again takes the widget off: it goes back, from a timer and a few
// times at most. Put back at once, it would meet a page that removes it at once again, both forever, and the tab freezes.
const keeper = new MutationObserver(() => {
  if (view === null || host.isConnected || putting !== undefined || putBack >= PUT_BACK_TRIES) {
    return;
  }
  putting = setTimeout(
    () => {
      putting = undefined;
      putBack += 1;
      render();
    },
    PUT_BACK_FIRST_MS * 2 ** putBack,
  );
});

/** Places the widget without its move animation for the next `frames` frames. */
function stillFor(frames: number): void {
  box.classList.add("still");
  const next = (left: number): void => {
    requestAnimationFrame(() => {
      if (left <= 1) {
        box.classList.remove("still");
      } else {
        next(left - 1);
      }
    });
  };
  next(frames);
}

function enter(): void {
  dress();
  document.documentElement.append(host);
  keeper.observe(document.documentElement, { childList: true });
  // It appears where it stands, then moves with an animation.
  box.classList.add("enter");
  stillFor(2);
  setTimeout(() => {
    box.classList.remove("enter");
  }, ENTER_MS);
}

/** Draws `shown`, the key the tester is on kept focused, since the widget is drawn again with each step. */
function draw(shown: WidgetView, open: boolean): void {
  const focused =
    root.activeElement instanceof HTMLElement ? root.activeElement.dataset["key"] : undefined;
  const turned = box.dataset["open"] !== undefined && box.dataset["open"] !== String(open);
  box.classList.toggle("unfolding", turned && open);
  if (turned) {
    // Opened or folded, it keeps its edge at once rather than slide there; its card fades in.
    stillFor(1);
  }
  box.dataset["open"] = String(open);
  box.toggleAttribute("data-recording", shown.recording);
  box.replaceChildren(...drawnParts(shown, seen));
  seen = shown.count;
  if (focused !== undefined) {
    root.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus({ preventScroll: true });
  }
}

/** Puts the widget in the page as `view` says, where the tester last left it, or takes it off. */
function render(): void {
  if (view === null) {
    host.remove();
    return;
  }
  if (!host.isConnected) {
    enter();
  }
  place ??= view.place;
  draw(view, place.open);
  settle();
  hostStyle(shows(), scale());
}

/** Shows the widget as the service worker sends it, or takes it off with `null`. */
export function showWidget(next: WidgetView | null): void {
  putBack = 0;
  if (view === null) {
    place = null;
    seen = next?.count ?? 0;
  }
  view = next;
  render();
}

/** Resolves once the page has been drawn: the next frame draws what changed before it, the one after has been shown. */
function drawn(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

/**
 * Takes the widget off the screen for a capture, answered once the page is drawn without it: whether it is still off
 * then, which it is not if it came back by itself meanwhile. `false` brings it back.
 */
export function widgetCapturing(on: boolean): Promise<boolean> {
  const wasShown = onScreen();
  clearTimeout(safety);
  capturing = on ? capturing + 1 : Math.max(0, capturing - 1);
  if (capturing > 0) {
    safety = setTimeout(() => {
      capturing = 0;
      hostStyle(shows(), scale());
    }, CAPTURE_SAFETY_MS);
  }
  hostStyle(shows(), scale());
  return on && wasShown ? drawn().then(() => !onScreen()) : Promise.resolve(true);
}

/** Takes the widget off while the tester points at an element, which it must neither hide nor be. */
export function widgetPointing(on: boolean): void {
  pointing = on;
  hostStyle(shows(), scale());
}

function act(asked: Act): void {
  if (place === null) {
    return;
  }
  if (asked === "fold" || asked === "unfold") {
    keepPlace({ ...place, open: asked === "unfold" });
    render();
    return;
  }
  ask({ type: "widget", action: asked }).catch((error: unknown) => {
    console.warn("stepcapture:", error);
  });
}

const isAct = (name: string | undefined): name is Act =>
  name === "fold" || name === "unfold" || WIDGET_ACTIONS.some((one) => one === name);

/** A click on a button, by the pointer or by the key that pressed the focused one. */
function onClick(event: MouseEvent): void {
  if (drag.wasDrag()) {
    return;
  }
  const under =
    event.detail === 0 ? root.activeElement : root.elementFromPoint(event.clientX, event.clientY);
  const name = under?.closest<HTMLElement>("[data-act]")?.dataset["act"];
  if (isAct(name)) {
    act(name);
  }
}

/** Esc folds the widget; an arrow sends it against that edge. */
function onKey(event: KeyboardEvent): void {
  if (place === null) {
    return;
  }
  if (event.key === "Escape" && place.open) {
    act("fold");
    return;
  }
  const next = nudged(place, event.key);
  if (next !== null) {
    event.preventDefault();
    keepPlace({ ...place, ...next });
    settle();
  }
}

/** Whether an event comes from the widget: a listener outside a closed shadow root sees its host only. */
const fromWidget = (event: Event): boolean =>
  host.isConnected && event.composedPath().includes(host);

// A press that began on the page goes on over the widget: its moves and its release are the page's (a slider, a column
// resized, a map panned), until the mouse button is up.
const PAGE_PRESS_GOES_ON: ReadonlySet<string> = new Set([
  "pointermove",
  "pointerup",
  "pointerover",
  "pointerout",
  "mousemove",
  "mouseup",
  "mouseover",
  "mouseout",
]);
let pagePress = false;

/** Whether `event`, on the widget, belongs to a press the page started. */
function ofPagePress(event: Event, onWidget: boolean): boolean {
  if (event.type === "pointerdown") {
    pagePress = !onWidget;
  }
  const goesOn = pagePress && PAGE_PRESS_GOES_ON.has(event.type);
  // A mouse's press ends with the `mouseup` after its `pointerup`; a finger's or a pen's with its `pointerup`.
  const touchUp =
    event instanceof PointerEvent && event.type === "pointerup" && event.pointerType !== "mouse";
  if (touchUp || event.type === "mouseup" || event.type === "pointercancel") {
    pagePress = false;
  }
  return goesOn;
}

function guard(event: Event): void {
  const onWidget = fromWidget(event);
  if (ofPagePress(event, onWidget) || !onWidget) {
    return;
  }
  event.stopImmediatePropagation();
  if (NO_DEFAULT.has(event.type)) {
    event.preventDefault();
  }
  // An event a page's script made: it stops here too, and asks nothing of the recorder.
  if (!event.isTrusted) {
    return;
  }
  if (event instanceof PointerEvent && event.type === "pointerdown") {
    drag.down(event);
  } else if (event instanceof PointerEvent && event.type === "pointermove") {
    drag.move(event);
  } else if (event instanceof PointerEvent && ["pointerup", "pointercancel"].includes(event.type)) {
    drag.up(event);
  } else if (event instanceof MouseEvent && event.type === "click") {
    onClick(event);
  } else if (event instanceof KeyboardEvent && event.type === "keydown") {
    onKey(event);
  }
}

if (globalThis.window === globalThis.top) {
  for (const type of GUARDED) {
    listen(type, guard, true);
  }
  listen("resize", settle, false);
  keeper.observe(document, { childList: true });
}
