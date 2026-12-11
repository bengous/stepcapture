// Pointing at an element in the top frame, for an expected result or for an element card: a highlight follows the
// pointer, the page receives none of the gesture that chooses the element, and Esc cancels.
import { PAGE } from "../theme/palette.ts";
import { hideNotice, showNotice } from "./notice.ts";

export type Pointing = "expect" | "copy";

const SWALLOWED = [
  "pointerdown",
  "pointerup",
  "mousedown",
  "mouseup",
  "click",
  "dblclick",
] as const;
// The rest of a double click arrives within this delay and distance of its first click, which already chose the
// element: it is swallowed too, and a click elsewhere goes to the page.
const GESTURE_MS = 600;
const GESTURE_PX = 8;
// A frame is a document of its own, whose clicks the top frame never hears: while pointing, the pointer goes through
// it to the top document, which then names the frame itself.
const FRAMES = "iframe, frame, object, embed";
const PROMPTS: Readonly<Record<Pointing, string>> = {
  expect:
    "Stepcapture : cliquez sur l'élément qui prouve le résultat attendu (Échap pour annuler).",
  copy: "Stepcapture : cliquez sur l'élément à copier (Échap pour annuler).",
};

let pointing: Pointing | null = null;
let chosen: (pointing: Pointing, element: Element) => void = () => {};
let ended: () => void = () => {};
let gesture: { readonly x: number; readonly y: number; readonly endsAt: number } | null = null;

const highlight = document.createElement("div");
highlight.style.cssText = `position:fixed;pointer-events:none;z-index:2147483647;border:2px solid ${PAGE.pointBorder};background:${PAGE.pointFill};display:none`;
const SHIELD = `${FRAMES} { pointer-events: none !important }`;
const shield = document.createElement("style");
shield.textContent = SHIELD;
// A page's style does not reach into a shadow root: each open one gets the shield too. A closed one stays out of reach.
let shadowShields: HTMLStyleElement[] = [];

function openShadowRoots(root: Document | ShadowRoot): ShadowRoot[] {
  return [...root.querySelectorAll("*")].flatMap((element) =>
    element.shadowRoot === null ? [] : [element.shadowRoot, ...openShadowRoots(element.shadowRoot)],
  );
}

function shieldShadowRoots(): void {
  shadowShields = openShadowRoots(document)
    .filter((root) => root.querySelector(FRAMES) !== null)
    .map((root) => {
      const style = document.createElement("style");
      style.textContent = SHIELD;
      root.append(style);
      return style;
    });
}

function inGesture(event: Event): boolean {
  return (
    gesture !== null &&
    event instanceof MouseEvent &&
    performance.now() < gesture.endsAt &&
    Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) <= GESTURE_PX
  );
}

/** Whether this click belongs to a pointing rather than to the application. */
export function pointingNow(event: Event): boolean {
  return pointing !== null || inGesture(event);
}

function swallow(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function pointedAt(event: MouseEvent): Element | null {
  const first = event.composedPath()[0] ?? event.target;
  const hit = first instanceof Element ? first : null;
  if (hit === null) {
    return null;
  }
  const under = [
    ...hit.querySelectorAll(FRAMES),
    ...(hit.shadowRoot?.querySelectorAll(FRAMES) ?? []),
  ];
  const frame = under.findLast((candidate) => {
    const box = candidate.getBoundingClientRect();
    return (
      event.clientX >= box.left &&
      event.clientX < box.right &&
      event.clientY >= box.top &&
      event.clientY < box.bottom
    );
  });
  return frame ?? hit;
}

function onMove(event: MouseEvent): void {
  const element = pointedAt(event);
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

function swallowGesture(event: Event): void {
  if (inGesture(event)) {
    swallow(event);
  }
}

function release(): void {
  for (const type of SWALLOWED) {
    globalThis.removeEventListener(type, swallow, true);
  }
}

function releaseGesture(): void {
  gesture = null;
  for (const type of SWALLOWED) {
    globalThis.removeEventListener(type, swallowGesture, true);
  }
}

export function stopPointing(): void {
  pointing = null;
  const end = ended;
  ended = () => {};
  end();
  hideNotice();
  highlight.remove();
  highlight.style.display = "none";
  shield.remove();
  for (const style of shadowShields) {
    style.remove();
  }
  shadowShields = [];
  globalThis.removeEventListener("mousemove", onMove, true);
  globalThis.removeEventListener("click", onClick, true);
  globalThis.removeEventListener("keydown", onKey, true);
  release();
}

function onClick(event: MouseEvent): void {
  swallow(event);
  const element = pointedAt(event);
  const done = pointing;
  stopPointing();
  releaseGesture();
  gesture = { x: event.clientX, y: event.clientY, endsAt: performance.now() + GESTURE_MS };
  for (const type of SWALLOWED) {
    globalThis.addEventListener(type, swallowGesture, true);
  }
  const current = gesture;
  setTimeout(() => {
    if (gesture === current) {
      releaseGesture();
    }
  }, GESTURE_MS);
  if (element !== null && done !== null) {
    chosen(done, element);
  }
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    swallow(event);
    stopPointing();
  }
}

export function currentPointing(): Pointing | null {
  return pointing;
}

/** Starts pointing in the top frame; a pointing of the other kind gives way to it. `onEnd` runs as it ends. */
export function startPointing(
  next: Pointing,
  onChosen: (pointing: Pointing, element: Element) => void,
  onEnd: () => void = () => {},
): void {
  if (globalThis.window !== globalThis.top) {
    onEnd();
    return;
  }
  if (pointing === next) {
    // The pointing under way goes on: its own `onEnd` runs as it ends.
    return;
  }
  stopPointing();
  pointing = next;
  chosen = onChosen;
  ended = onEnd;
  showNotice(PROMPTS[next], true);
  document.documentElement.append(highlight, shield);
  shieldShadowRoots();
  globalThis.addEventListener("mousemove", onMove, true);
  globalThis.addEventListener("click", onClick, true);
  globalThis.addEventListener("keydown", onKey, true);
  for (const type of SWALLOWED) {
    globalThis.addEventListener(type, swallow, true);
  }
}
