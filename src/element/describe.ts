// What an element is, for a reader who does not see the page: its role, accessible name and label, the heading it
// sits under, its opening tag. Ported from pinpoint's overlay/describe.ts; the accessible name is a subset of the W3C
// computation, its sources taken in the order `nameFrom` lists.
import { isInChoice, shownEchoes } from "../mask/choice.ts";
import { MASK, withoutRepeats } from "../mask/mask.ts";
import { drawnContentOf } from "./drawn-text.ts";
import { precedingAcrossRoots } from "./trees.ts";

export type Attribute = readonly [name: string, value: string];

export interface NameSources {
  readonly ariaLabelledBy: string;
  readonly ariaLabel: string;
  readonly native: string;
  readonly content: string;
  readonly title: string;
  readonly placeholder: string;
}

export interface Description {
  readonly tag: string;
  readonly role: string;
  readonly name: string;
  readonly label: string;
  readonly text: string;
  readonly heading: string;
  readonly openingTag: string;
}

export const TEXT_LIMIT = 120;
const VALUE_LIMIT = 80;
const TAG_LIMIT = 300;

const TAG_ROLES: ReadonlyMap<string, string> = new Map([
  ["article", "article"],
  ["aside", "complementary"],
  ["button", "button"],
  ["dialog", "dialog"],
  ["fieldset", "group"],
  ["figure", "figure"],
  ["h1", "heading"],
  ["h2", "heading"],
  ["h3", "heading"],
  ["h4", "heading"],
  ["h5", "heading"],
  ["h6", "heading"],
  ["hr", "separator"],
  ["img", "img"],
  ["li", "listitem"],
  ["main", "main"],
  ["nav", "navigation"],
  ["ol", "list"],
  ["option", "option"],
  ["progress", "progressbar"],
  ["table", "table"],
  ["td", "cell"],
  ["textarea", "textbox"],
  ["th", "columnheader"],
  ["tr", "row"],
  ["ul", "list"],
]);

const INPUT_ROLES: ReadonlyMap<string, string> = new Map([
  ["button", "button"],
  ["checkbox", "checkbox"],
  ["email", "textbox"],
  ["image", "button"],
  ["number", "spinbutton"],
  ["radio", "radio"],
  ["range", "slider"],
  ["reset", "button"],
  ["search", "searchbox"],
  ["submit", "button"],
  ["tel", "textbox"],
  ["text", "textbox"],
  ["url", "textbox"],
]);

const INPUT_TYPES_WITHOUT_ROLE: ReadonlySet<string> = new Set([
  "color",
  "date",
  "datetime-local",
  "file",
  "hidden",
  "month",
  "password",
  "time",
  "week",
]);

const NAMED_BY_CONTENT: ReadonlySet<string> = new Set([
  "button",
  "cell",
  "checkbox",
  "columnheader",
  "gridcell",
  "heading",
  "link",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "row",
  "rowheader",
  "switch",
  "tab",
  "tooltip",
  "treeitem",
]);

// The text inside these is their value, never their name, even when they name themselves by it: Angular Material's
// select is labelled by its form field's label and by the element that shows the chosen option.
const VALUE_ROLES: ReadonlySet<string> = new Set([
  "combobox",
  "listbox",
  "searchbox",
  "slider",
  "spinbutton",
  "textbox",
]);

const CAPTIONS: ReadonlyMap<string, string> = new Map([
  ["fieldset", "legend"],
  ["figure", "figcaption"],
  ["svg", "title"],
  ["table", "caption"],
]);

// Dashlane (`data-dashlane-*`, `data-kwimpala*`), LastPass, 1Password, Grammarly, LanguageTool, Microsoft Editor.
const INJECTED_ATTRIBUTES =
  /^data-(?:dashlane-|kwimpala|lastpass-|com-onepassword-|gramm|lt-|ms-editor)/u;

const HEADINGS = "h1, h2, h3, h4, h5, h6, [role=heading]";

/**
 * A text read from the page, its spaces collapsed. Every text of a step goes through here: during `hidingRepeats` it
 * comes with the values the tester typed masked, before any cut could leave a part of one.
 */
export function quoted(text: string): string {
  return withoutRepeats(text.replaceAll(/\s+/gu, " ").trim());
}

/** The first `limit` characters of `text`, counted by code point. */
export function cut(text: string, limit: number): string {
  const points = Array.from(text);
  return points.length <= limit ? text : `${points.slice(0, limit).join("")}…`;
}

function valueOf(attributes: readonly Attribute[], name: string): string | null {
  return attributes.find(([one]) => one === name)?.[1] ?? null;
}

function inputRole(type: string): string {
  return INPUT_ROLES.get(type) ?? (INPUT_TYPES_WITHOUT_ROLE.has(type) ? "" : "textbox");
}

/** The first token of `role`, else what the tag implies; `''` for none. `tag` is lower-case. */
export function roleOf(tag: string, attributes: readonly Attribute[]): string {
  const explicit = (valueOf(attributes, "role") ?? "").trim().split(/\s+/u)[0]?.toLowerCase() ?? "";
  if (explicit !== "") {
    return explicit === "none" || explicit === "presentation" ? "" : explicit;
  }
  if (tag === "a" || tag === "area") {
    return valueOf(attributes, "href") === null ? "" : "link";
  }
  if (tag === "input") {
    return inputRole((valueOf(attributes, "type") ?? "text").toLowerCase());
  }
  if (tag === "select") {
    const size = Number.parseInt(valueOf(attributes, "size") ?? "", 10);
    return valueOf(attributes, "multiple") !== null || size > 1 ? "listbox" : "combobox";
  }
  if (tag === "img" && valueOf(attributes, "alt") === "") {
    return "";
  }
  return TAG_ROLES.get(tag) ?? "";
}

/** The first source that says something, the content only for a role it names, cut. */
export function nameFrom(role: string, sources: NameSources): string {
  const content = NAMED_BY_CONTENT.has(role) ? sources.content : "";
  const order = [
    sources.ariaLabelledBy,
    sources.ariaLabel,
    sources.native,
    content,
    sources.title,
    sources.placeholder,
  ];
  return cut(
    order.map((source) => quoted(source)).find((source) => source !== "") ?? "",
    TEXT_LIMIT,
  );
}

function spelled([name, value]: Attribute): string {
  if (value === "") {
    return name;
  }
  return `${name}="${cut(quoted(value), VALUE_LIMIT).replaceAll('"', "&quot;")}"`;
}

/** Spells an opening tag from attributes the caller has masked. */
export function openingTag(tag: string, attributes: readonly Attribute[]): string {
  const whole = `<${[tag, ...attributes.map((attribute) => spelled(attribute))].join(" ")}>`;
  return Array.from(whole).length > TAG_LIMIT ? `${cut(whole, TAG_LIMIT - 2)}>` : whole;
}

export function textOf(element: Element): string {
  return quoted(element.textContent);
}

/**
 * Whether another extension wrote this attribute on the page: a password manager or a writing aid marks the fields
 * it handles, on the tester's browser only.
 */
export function isInjected(name: string): boolean {
  return INJECTED_ATTRIBUTES.test(name);
}

/** The element's attributes as the application wrote them. */
export function attributesOf(element: Element): readonly Attribute[] {
  return Array.from(element.attributes, ({ name, value }): Attribute => [name, value]).filter(
    ([name]) => !isInjected(name),
  );
}

/** The element's attributes as the application wrote them, each echo of a masked value masked. */
export function shownAttributesOf(element: Element, maskValues: boolean): readonly Attribute[] {
  const shown = shownEchoes(element, maskValues);
  return attributesOf(element).map((attribute): Attribute => [attribute[0], shown(attribute)]);
}

/** A label's words, without the control it wraps: a `select`'s text is every option it holds. */
function labelText(label: Element, control: Element): string {
  if (!label.contains(control)) {
    return textOf(label);
  }
  const range = label.ownerDocument.createRange();
  range.selectNodeContents(label);
  range.setEndBefore(control);
  const before = range.toString();
  range.selectNodeContents(label);
  range.setStartAfter(control);
  return quoted(`${before} ${range.toString()}`);
}

export function labelOf(element: Element): string {
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLButtonElement
  ) {
    return quoted(Array.from(element.labels ?? [], (label) => labelText(label, element)).join(" "));
  }
  return "";
}

function nativeName(element: Element): string {
  if (element instanceof HTMLImageElement || element instanceof HTMLAreaElement) {
    return element.alt;
  }
  if (element instanceof HTMLInputElement && element.type === "image") {
    return element.alt;
  }
  if (element instanceof HTMLInputElement && ["button", "reset", "submit"].includes(element.type)) {
    return element.value;
  }
  const label = labelOf(element);
  if (label !== "") {
    return label;
  }
  const caption = CAPTIONS.get(element.localName);
  const captioning = caption === undefined ? null : element.querySelector(`:scope > ${caption}`);
  return captioning === null ? "" : textOf(captioning);
}

function sourcesOf(element: Element, role: string, maskValues: boolean): NameSources {
  const attribute = (name: string): string => element.getAttribute(name) ?? "";
  const labelling = attribute("aria-labelledby")
    .split(/\s+/u)
    .flatMap((id) => {
      // oxlint-disable-next-line unicorn/prefer-query-selector -- an id is not always a CSS identifier (`1st`).
      const one = id === "" ? null : element.ownerDocument.getElementById(id);
      return one === null || (VALUE_ROLES.has(role) && element.contains(one)) ? [] : [textOf(one)];
    });
  return {
    ariaLabelledBy: labelling.join(" "),
    ariaLabel: attribute("aria-label"),
    native: nativeName(element),
    content: NAMED_BY_CONTENT.has(role) ? drawnContentOf(element, maskValues) : "",
    title: attribute("title"),
    placeholder: attribute("placeholder"),
  };
}

/** The name of a structure around the target or of a heading, whose text holds no typed value. */
export function nameOf(element: Element, role: string): string {
  return nameFrom(role, sourcesOf(element, role, false));
}

/** A heading's level: its `aria-level`, else `h1` to `h6` by their number, else 2; `null` for no heading. */
export function levelOf(tag: string, attributes: readonly Attribute[]): number | null {
  if (roleOf(tag, attributes) !== "heading") {
    return null;
  }
  const aria = Number.parseInt(valueOf(attributes, "aria-level") ?? "", 10);
  if (!Number.isNaN(aria)) {
    return aria;
  }
  const fromTag = /^h([1-6])$/u.exec(tag)?.[1];
  return fromTag === undefined ? 2 : Number.parseInt(fromTag, 10);
}

function firstNamed(headings: readonly Element[]): string {
  for (const heading of headings) {
    const role = roleOf(heading.localName, attributesOf(heading));
    const name = role === "heading" && heading.checkVisibility() ? nameOf(heading, role) : "";
    if (name !== "") {
      return name;
    }
  }
  return "";
}

/**
 * The name of the last heading before `element` as the page shows it, of a higher rank when `element` is a heading;
 * with `maskValues`, never one of an option's own (`isInChoice`): a group's heading in a `listbox` names a part of the
 * option chosen in it, a card's heading the option it labels.
 */
function headingOf(element: Element, maskValues: boolean): string {
  const own = levelOf(element.localName, attributesOf(element));
  const before = precedingAcrossRoots(element, HEADINGS).filter((heading) => {
    const level = levelOf(heading.localName, attributesOf(heading));
    return (
      (own === null || (level !== null && level < own)) && !(maskValues && isInChoice(heading))
    );
  });
  return firstNamed(before.toReversed());
}

/** What `element` is; `maskValues` masks what its text and attributes repeat of a typed value, as the step's value is. */
export function descriptionOf(element: Element, maskValues: boolean): Description {
  const attributes = shownAttributesOf(element, maskValues);
  const role = roleOf(element.localName, attributes);
  // What names an option, or an element in one, names the choice: its `alt`, `title`, label as well as its text.
  const chosen = maskValues && isInChoice(element);
  const shown = (text: string): string => (chosen && text !== "" ? MASK : text);
  return {
    tag: element.localName,
    role,
    name: shown(nameFrom(role, sourcesOf(element, role, maskValues))),
    label: shown(labelOf(element)),
    text: cut(quoted(drawnContentOf(element, maskValues)), TEXT_LIMIT),
    heading: headingOf(element, maskValues),
    openingTag: openingTag(element.localName, attributes),
  };
}
