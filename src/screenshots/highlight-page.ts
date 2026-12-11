// The recorder's side of a step's highlight: the element of each step it sends, kept under the step's `mark`, and
// where that element is when the service worker takes the step's screenshot and asks (`whereIs`). It only reads the
// page. A box or a radio button is framed with the labels beside it, which the tester clicks and which say what it is.
import type { Located, Rect } from "../messages.ts";
import { contentInset, intersect } from "./visible.ts";

// The steps a recorder answers for: the screenshot of a step is taken within a second or two of it.
const KEPT = 32;
// A label this close to its box or radio button, in CSS pixels, is framed with it.
const LABEL_GAP_PX = 48;
// Where an element is tried for being under another one: its centre and four points around it, in fractions of it.
const PROBES = [
  [0.5, 0.5],
  [0.25, 0.25],
  [0.75, 0.25],
  [0.25, 0.75],
  [0.75, 0.75],
] as const;
// Frames of the same origin climbed at most, to place the box in the top frame's viewport.
const MAX_DEPTH = 8;
// Ancestors of the element found at the old place tried as the step's element redrawn.
const MAX_CLIMB = 8;
// How much of the old box and of the element found there must be the same area, for the one to stand for the other.
const SAME_PLACE = 0.6;
// How long after a step the nodes the page adds are noted at most, when its capture does not ask where it is first.
const WATCH_MS = 5000;

interface Kept {
  readonly element: WeakRef<Element>;
  /** Where the click landed, in fractions of the framed box as it was then; `null` for a step no click made. */
  readonly at: { readonly fx: number; readonly fy: number } | null;
  /** The element's tag, its box and the page's scroll as the step was sent, to find it again once redrawn. */
  readonly tag: string;
  readonly rect: Rect;
  readonly scroll: { readonly x: number; readonly y: number };
  readonly root: WeakRef<Document | ShadowRoot>;
}

const kept = new Map<string, Kept>();

// The nodes the page added since a step was sent: an element found at the step's element's place stands for it only
// when the page drew it since, never when it was there already (a sibling moved into the place of one removed). They
// are noted from each step until its capture has asked where its element is (`whereIs`), and read only when a node
// stands where the step's element stood: a page that redraws thousands of nodes pays for little more than the records.
let watcher: MutationObserver | null = null;
let records: (readonly MutationRecord[])[] = [];
const awaited = new Set<string>();
let stopWatching: ReturnType<typeof setTimeout> | undefined;

function unwatch(): void {
  watcher?.disconnect();
  watcher = null;
  records = [];
  awaited.clear();
  clearTimeout(stopWatching);
}

function watch(root: Document | ShadowRoot, mark: string): void {
  if (watcher === null) {
    watcher = new MutationObserver((noted) => {
      records.push(noted);
    });
  }
  watcher.observe(root, { childList: true, subtree: true });
  awaited.add(mark);
  clearTimeout(stopWatching);
  stopWatching = setTimeout(unwatch, WATCH_MS);
}

/** The nodes the page added since the first step still awaited. */
function addedNodes(): Set<Node> {
  if (watcher !== null) {
    records.push(watcher.takeRecords());
  }
  const added = new Set<Node>();
  for (const batch of records) {
    for (const record of batch) {
      for (const node of record.addedNodes) {
        added.add(node);
      }
    }
  }
  return added;
}

/** Whether the page added `element`, or one of its ancestors, since the step. */
function isNew(element: Element, added: ReadonlySet<Node>): boolean {
  for (let node: Node | null = element; node !== null; node = node.parentNode) {
    if (added.has(node)) {
      return true;
    }
  }
  return false;
}

function isChoice(element: Element): element is HTMLInputElement {
  return (
    element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")
  );
}

function gap(one: DOMRect, other: DOMRect): number {
  const across = Math.max(0, other.left - one.right, one.left - other.right);
  const down = Math.max(0, other.top - one.bottom, one.top - other.bottom);
  return Math.max(across, down);
}

function shown(element: Element): DOMRect | null {
  if (!element.isConnected || !element.checkVisibility({ visibilityProperty: true })) {
    return null;
  }
  const rect = element.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0 ? rect : null;
}

/** What the frame surrounds: the element, and a box's or a radio button's labels beside it. */
function partsOf(element: Element): Element[] {
  if (!isChoice(element)) {
    return [element];
  }
  const own = shown(element);
  const labels = [...(element.labels ?? [])].filter((label) => {
    const rect = shown(label);
    return rect !== null && (own === null || gap(own, rect) <= LABEL_GAP_PX);
  });
  return [element, ...labels];
}

function unionOf(rects: readonly DOMRect[]): Rect | null {
  if (rects.length === 0) {
    return null;
  }
  const left = Math.min(...rects.map((rect) => rect.left));
  const top = Math.min(...rects.map((rect) => rect.top));
  const right = Math.max(...rects.map((rect) => rect.right));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));
  return { left, top, width: right - left, height: bottom - top };
}

function framedBox(element: Element): Rect | null {
  return unionOf(partsOf(element).flatMap((part) => shown(part) ?? []));
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Keeps `element` as the element of a step about to be sent, with where its click landed in this frame's viewport,
 * and gives the step's mark.
 */
export function markStep(element: Element, point: { x: number; y: number } | null): string {
  // `crypto.randomUUID` exists only in a secure context, which a `data:` or sandboxed frame is not.
  const mark = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const box = point === null ? null : framedBox(element);
  const at =
    point === null || box === null || box.width === 0 || box.height === 0
      ? null
      : {
          fx: clamp((point.x - box.left) / box.width),
          fy: clamp((point.y - box.top) / box.height),
        };
  const { left, top, width, height } = element.getBoundingClientRect();
  const root = element.getRootNode();
  watch(root instanceof ShadowRoot ? root : document, mark);
  kept.set(mark, {
    element: new WeakRef(element),
    at,
    tag: element.tagName,
    rect: { left, top, width, height },
    scroll: { x: scrollX, y: scrollY },
    root: new WeakRef(root instanceof ShadowRoot ? root : document),
  });
  for (const old of kept.keys()) {
    if (kept.size <= KEPT) {
      break;
    }
    kept.delete(old);
  }
  return mark;
}

/** Whether another element than the step's own parts is drawn over most of `rect`. */
function covered(parts: readonly Element[], rect: Rect): boolean {
  const root = parts[0]?.getRootNode();
  const finder = root instanceof ShadowRoot || root instanceof Document ? root : document;
  const labels = parts.flatMap((part) => (isChoice(part) ? [...(part.labels ?? [])] : []));
  const ours = [...parts, ...labels];
  const hidden = PROBES.filter(([fx, fy]) => {
    const hit = finder.elementFromPoint(rect.left + rect.width * fx, rect.top + rect.height * fy);
    return (
      hit !== null && !ours.some((part) => part === hit || part.contains(hit) || hit.contains(part))
    );
  });
  return hidden.length > PROBES.length / 2;
}

/**
 * Where this frame's viewport sits in the outermost frame of its origin around it, and that frame's viewport: the top
 * frame's when every frame up to it is of this origin (`placed`).
 */
function outermost(): { x: number; y: number; viewport: Located["viewport"]; placed: boolean } {
  let x = 0;
  let y = 0;
  let view: Window = globalThis.window;
  for (let depth = 0; view !== view.top && depth < MAX_DEPTH; depth += 1) {
    let host: Element | null;
    try {
      host = view.frameElement;
    } catch {
      host = null;
    }
    const parent = host?.ownerDocument.defaultView ?? null;
    if (host === null || parent === null) {
      break;
    }
    const rect = host.getBoundingClientRect();
    const inset = contentInset(host, parent);
    x += rect.left + inset.x;
    y += rect.top + inset.y;
    view = parent;
  }
  return {
    x,
    y,
    viewport: { width: view.innerWidth, height: view.innerHeight },
    placed: view === view.top,
  };
}

/** How much of `one` and `other` is common, from 0 to 1: their intersection over their union. */
function overlap(one: Rect, other: Rect): number {
  const common = intersect(one, other);
  if (common === null) {
    return 0;
  }
  const shared = common.width * common.height;
  return shared / (one.width * one.height + other.width * other.height - shared);
}

/**
 * The element that stands where the step's element stood, when the page replaced it: a framework redraws a button
 * as a new node after its click (React's "Add to cart" becomes "Remove"). It must be a node the page added since the
 * step, of the same tag and about the same box, moved by the page's scroll since; an element the page closed or
 * moved away has none, nor one removed whose place a sibling took.
 */
function standIn(step: Kept): Element | null {
  const was: Rect = {
    ...step.rect,
    left: step.rect.left - (scrollX - step.scroll.x),
    top: step.rect.top - (scrollY - step.scroll.y),
  };
  const [x, y] = [was.left + was.width / 2, was.top + was.height / 2];
  if (was.width <= 0 || was.height <= 0 || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) {
    return null;
  }
  const root = step.root.deref();
  const finder = root instanceof ShadowRoot && root.host.isConnected ? root : document;
  let added: Set<Node> | null = null;
  let found = finder.elementFromPoint(x, y);
  for (let depth = 0; found !== null && depth < MAX_CLIMB; depth += 1) {
    if (
      found.tagName === step.tag &&
      overlap(found.getBoundingClientRect(), was) >= SAME_PLACE &&
      isNew(found, (added ??= addedNodes()))
    ) {
      return found;
    }
    found = found.parentElement;
  }
  return null;
}

/** Where the element of the step `mark` names is now, as the screenshot is taken. */
export function whereIs(mark: string): Located {
  const { x, y, viewport, placed } = outermost();
  const gone: Located = { seen: "gone", box: null, point: null, viewport, placed };
  const step = kept.get(mark);
  if (step === undefined) {
    return gone;
  }
  const own = step.element.deref();
  const element = own?.isConnected === true ? own : standIn(step);
  awaited.delete(mark);
  if (awaited.size === 0) {
    unwatch();
  }
  if (element === null) {
    return gone;
  }
  const box = framedBox(element);
  const screen: Rect = { left: 0, top: 0, width: innerWidth, height: innerHeight };
  const visible = box === null ? null : intersect(box, screen);
  if (box === null || visible === null) {
    return gone;
  }
  const drawn = shown(element);
  const probed = drawn === null ? null : intersect(drawn, screen);
  const seen = covered(partsOf(element), probed ?? visible) ? "covered" : "visible";
  return {
    seen,
    box: { ...box, left: box.left + x, top: box.top + y },
    point:
      step.at === null
        ? null
        : { x: box.left + box.width * step.at.fx + x, y: box.top + box.height * step.at.fy + y },
    viewport,
    placed,
  };
}
