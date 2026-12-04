// The element's HTML as an agent reads it, copied from the page: a step's block, the largest ancestor that fits, and
// a card's, the element inside the elements around it up to `body`. No scripts, styles, handlers or comments, a
// password's value masked, other extensions' attributes out.
import { attributesOf, descriptionOf, isInjected, isPasswordInput, MASK } from "./describe.ts";

export interface Block {
  readonly container: string;
  readonly html: string;
}

export const BLOCK_LIMIT = 2000;
export const CARD_HTML_LIMIT = 8000;
/** How much of the card's HTML the elements around the target may take, without their other children. */
const CARD_WRAPPERS_LIMIT = 2500;
/** How much the other children of one element around the target may take, so that the outer ones get some too. */
const CARD_SIBLINGS_LIMIT = 1500;
export const OUTER_LEFT_OUT = "<!-- outer elements left out -->";
const SHADOW_ROOT = " shadow root (open) ";
const HTML_VALUE_LIMIT = 200;
// Angular's emulated style encapsulation: a hash per component that changes with the build, of no use to a locator.
const ENCAPSULATION_ATTRIBUTE = /^_ng(?:content|host)-/u;
const DROPPED = "script, style, noscript, template, link, meta";

/** The node of `copy` that sits where `marked` sits in `element`, `copy` being a deep clone of `element`. */
function sameNodeIn(copy: Element, element: Element, marked: Element): Element {
  const route: number[] = [];
  for (
    let current = marked;
    current !== element && current.parentElement !== null;
    current = current.parentElement
  ) {
    route.unshift([...current.parentElement.children].indexOf(current));
  }
  let target = copy;
  for (const index of route) {
    target = target.children[index] ?? target;
  }
  return target;
}

function cleanAttributes(node: Element): void {
  for (const { name, value } of Array.from(node.attributes)) {
    if (
      name === "style" ||
      name.startsWith("on") ||
      isInjected(name) ||
      ENCAPSULATION_ATTRIBUTE.test(name)
    ) {
      node.removeAttribute(name);
    } else if (name === "value" && isPasswordInput(node.localName, attributesOf(node))) {
      node.setAttribute(name, MASK);
    } else if (name !== "class" && value.length > HTML_VALUE_LIMIT) {
      node.setAttribute(name, `${value.slice(0, HTML_VALUE_LIMIT)}…`);
    }
  }
}

function copyOf(element: Element, deep = true): Element {
  const copy = element.cloneNode(deep);
  if (!(copy instanceof Element)) {
    throw new TypeError("An element cloned to something else.");
  }
  return copy;
}

function cleanedCopy(element: Element, marked: Element | null): Element {
  const copy = copyOf(element);
  if (marked !== null) {
    sameNodeIn(copy, element, marked).setAttribute("data-stepcapture-target", "");
  }
  for (const dropped of copy.querySelectorAll(DROPPED)) {
    dropped.remove();
  }
  for (const svg of [copy, ...copy.querySelectorAll("svg")].filter(
    (node) => node.localName === "svg",
  )) {
    svg.replaceChildren();
  }
  for (const node of [copy, ...copy.querySelectorAll("*")]) {
    for (const comment of [...node.childNodes].filter(
      (child) => child.nodeType === Node.COMMENT_NODE,
    )) {
      comment.remove();
    }
    cleanAttributes(node);
  }
  return copy;
}

const serialized = (copy: Element): string =>
  copy.outerHTML.replaceAll(/>\s+</gu, "><").replaceAll(/\s{2,}/gu, " ");

/**
 * A copy of `element` an agent can read: no scripts, styles, SVG drawing, handlers or comments, long values cut,
 * passwords out. The node `marked` inside it, when given, carries `data-stepcapture-target`.
 */
export function cleanedHtml(element: Element, marked: Element | null): string {
  return serialized(cleanedCopy(element, marked));
}

function depthOf(node: Element): number {
  let deepest = 0;
  for (const child of node.children) {
    deepest = Math.max(deepest, depthOf(child) + 1);
  }
  return deepest;
}

const leftOut = (document: Document, count: number): Comment =>
  document.createComment(` ${String(count)} element${count === 1 ? "" : "s"} left out `);

/** `copy` with the content of its elements `depth` levels down replaced by a comment that counts what went. */
function prunedAt(copy: Element, depth: number): Element {
  const pruned = copyOf(copy);
  let level = [pruned];
  for (let at = 0; at < depth; at += 1) {
    level = level.flatMap((node) => [...node.children]);
  }
  for (const node of level.filter((one) => one.childElementCount > 0)) {
    node.replaceChildren(leftOut(pruned.ownerDocument, node.querySelectorAll("*").length));
  }
  return pruned;
}

/** The element's cleaned copy within `limit`: its deepest levels left out first, its own text cut last. */
function fittedCopy(element: Element, limit: number): Element {
  const copy = cleanedCopy(element, element);
  let fitted = copy;
  for (let depth = depthOf(copy) - 1; serialized(fitted).length > limit && depth >= 0; depth -= 1) {
    fitted = prunedAt(copy, depth);
  }
  const over = serialized(fitted).length - limit;
  if (over > 0) {
    const text = fitted.textContent;
    fitted.textContent = `${text.slice(0, Math.max(0, text.length - over))}…`;
  }
  return fitted;
}

/** The largest ancestor of `element` whose cleaned HTML fits the limit, with `element` marked inside it. */
export function contextBlock(element: Element): Block {
  const limit = BLOCK_LIMIT;
  let container = element;
  let html = serialized(fittedCopy(element, limit));
  for (
    let parent = element.parentElement;
    parent !== null && parent.localName !== "body" && parent.localName !== "html";
    parent = parent.parentElement
  ) {
    if (parent.outerHTML.length > limit * 10) {
      break;
    }
    const wider = cleanedHtml(parent, element);
    if (wider.length > limit) {
      break;
    }
    container = parent;
    html = wider;
  }
  return { container: descriptionOf(container).openingTag, html };
}

/** One element around the target: what holds it, and the empty copy that wraps the target's copy in the card. */
interface Wrapper {
  /** The element, or the open shadow root at whose top the path to the target goes on. */
  readonly holder: Element | ShadowRoot;
  /** The child of `holder` on the path to the target. */
  readonly onPath: Element;
  readonly shell: Element;
  readonly size: number;
}

/** The element or the open shadow root whose children hold `element`, `null` at `body`. */
function holderOf(element: Element): Element | ShadowRoot | null {
  const root = element.getRootNode();
  const holder = element.parentElement ?? (root instanceof ShadowRoot ? root : null);
  return holder instanceof Element && (holder.localName === "body" || holder.localName === "html")
    ? null
    : holder;
}

const elementOf = (holder: Element | ShadowRoot): Element =>
  holder instanceof ShadowRoot ? holder.host : holder;

/** The elements around `element` up to `body`, nearest first, as many as `limit` holds; whether some were left. */
function wrappersOf(
  element: Element,
  limit: number,
): { readonly wrappers: readonly Wrapper[]; readonly cut: boolean } {
  const wrappers: Wrapper[] = [];
  let used = 0;
  let onPath = element;
  for (let holder = holderOf(onPath); holder !== null; holder = holderOf(onPath)) {
    const host = elementOf(holder);
    const shell = cleanedCopy(copyOf(host, false), null);
    if (holder instanceof ShadowRoot) {
      shell.append(shell.ownerDocument.createComment(SHADOW_ROOT));
    }
    const size = serialized(shell).length;
    if (used + size > limit) {
      return { wrappers, cut: true };
    }
    used += size;
    wrappers.push({ holder, onPath, shell, size });
    onPath = host;
  }
  return { wrappers, cut: false };
}

/** A sibling as the card writes it: an element cleaned, a text as is; nothing for what a copy drops. */
function siblingCopy(node: ChildNode, room: number): { node: Node; size: number } | null {
  if (node instanceof Element) {
    if (node.outerHTML.length > room * 10) {
      return { node, size: Number.POSITIVE_INFINITY };
    }
    const copy = cleanedCopy(node, null);
    return { node: copy, size: serialized(copy).length };
  }
  const text = node.nodeType === Node.TEXT_NODE ? (node.textContent ?? "") : "";
  return text.trim() === "" ? null : { node: node.cloneNode(), size: text.length };
}

/**
 * The children of `holder` around `onPath`, nearest first while `room` lasts, in page order, `onPath` given as
 * `copy`; a comment counts the elements left out on each side.
 */
function siblingsAround(
  { holder, onPath }: Wrapper,
  copy: Element,
  room: number,
): { readonly nodes: readonly Node[]; readonly size: number } {
  const children = [...holder.childNodes].filter(
    (child) => !(child instanceof Element && child.matches(DROPPED)),
  );
  const at = children.indexOf(onPath);
  const taken = new Map<number, Node>([[at, copy]]);
  const open = { before: at - 1, after: at + 1 };
  let left = room;
  for (let side: "before" | "after" = "before"; open.before >= 0 || open.after < children.length;) {
    const index = open[side];
    const child = children[index];
    if (child !== undefined) {
      const sibling = siblingCopy(child, left);
      if (sibling !== null && sibling.size > left) {
        open[side] = side === "before" ? -1 : children.length;
      } else {
        if (sibling !== null) {
          taken.set(index, sibling.node);
          left -= sibling.size;
        }
        open[side] += side === "before" ? -1 : 1;
      }
    }
    side = side === "before" ? "after" : "before";
  }
  const elements = (from: number, to: number): number =>
    children.slice(from, to).filter((child) => child instanceof Element).length;
  const before = elements(0, Math.min(...taken.keys()));
  const after = elements(Math.max(...taken.keys()) + 1, children.length);
  const nodes = [
    ...(before > 0 ? [leftOut(copy.ownerDocument, before)] : []),
    ...[...taken.entries()].toSorted(([one], [other]) => one - other).map(([, node]) => node),
    ...(after > 0 ? [leftOut(copy.ownerDocument, after)] : []),
  ];
  const comments = nodes.filter((node) => node.nodeType === Node.COMMENT_NODE);
  return {
    nodes,
    size:
      room -
      left +
      comments.reduce((sum, comment) => sum + (comment.textContent ?? "").length + 7, 0),
  };
}

/**
 * The element's HTML as a card gives it: the element whole, or its deepest levels left out, inside the elements around
 * it up to `body`, each with its nearest siblings while the limit lasts. Comments say what was left out.
 */
export function cardBlock(element: Element): Block {
  const { wrappers, cut } = wrappersOf(element, CARD_WRAPPERS_LIMIT);
  const wrapping = wrappers.reduce((sum, { size }) => sum + size, 0);
  let copy = fittedCopy(element, CARD_HTML_LIMIT - wrapping);
  let used = wrapping + serialized(copy).length;
  for (const wrapper of wrappers) {
    const { nodes, size } = siblingsAround(
      wrapper,
      copy,
      Math.min(CARD_HTML_LIMIT - used, CARD_SIBLINGS_LIMIT),
    );
    wrapper.shell.append(...nodes);
    copy = wrapper.shell;
    used += size;
  }
  const outermost = wrappers.at(-1);
  const container = outermost === undefined ? element : elementOf(outermost.holder);
  return {
    container: descriptionOf(container).openingTag,
    html: `${cut ? OUTER_LEFT_OUT : ""}${serialized(copy)}`,
  };
}
