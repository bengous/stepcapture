import { quoted } from "./describe.ts";
import type { Attribute } from "./describe.ts";

export type Basis =
  | "test-id"
  | "id"
  | "name"
  | "label"
  | "aria-label"
  | "text"
  | "placeholder"
  | "scoped"
  | "path";

export interface Candidate {
  readonly xpath: string;
  readonly basis: Basis;
}

export interface RankedXPath extends Candidate {
  readonly matches: number;
}

export interface Scope {
  readonly tag: string;
  readonly headingTag: string;
  readonly headingText: string;
}

export type LabelMode = "wrapped" | "for" | "sibling";

/**
 * A list item, a table row or a dialog around the element, by its tag, or by its `role` attribute when it has one, and by a text:
 * one the item holds besides the element, its `aria-label`, or the text of an element in it (the dialog's title).
 */
export interface Around {
  readonly tag: string;
  readonly role: string | null;
  readonly by: "contains" | "aria-label" | "holds";
  readonly text: string;
}

export interface LocatorFacts {
  readonly tag: string;
  readonly attributes: readonly Attribute[];
  readonly role: string;
  readonly label: string;
  readonly labelMode: LabelMode | null;
  /** The first element outside it that its `aria-labelledby` names, by its tag and text. */
  readonly labelledBy: { readonly tag: string; readonly text: string } | null;
  readonly text: string;
  readonly leaf: boolean;
  readonly scope: Scope | null;
  readonly around: readonly Around[];
  readonly path: string;
}

export type CountXPath = (xpath: string) => number;

export const TEST_ATTRIBUTES = ["data-testid", "data-test-id", "data-test", "data-qa", "data-cy"];
export const MAX_XPATHS = 4;
const TEXT_LIMIT = 80;

const GENERATED_ID =
  /\d{3,}|:|^(?:mat|ng|cdk|react|ember|ext|gwt|j_id|ui-id|radix|headlessui)[-_]|[\da-f]{8}-[\da-f]{4}/iu;

const NAMED_BY_TEXT: ReadonlySet<string> = new Set([
  "button",
  "link",
  "tab",
  "menuitem",
  "option",
  "cell",
  "columnheader",
  "heading",
  "listitem",
  "treeitem",
]);

const FIELD_ROLES: ReadonlySet<string> = new Set([
  "textbox",
  "searchbox",
  "combobox",
  "listbox",
  "spinbutton",
  "slider",
]);

/** An XPath 1.0 string literal for `text`, which has no escape sequence: a text holding both quote kinds is a `concat`. */
export function xpathLiteral(text: string): string {
  if (!text.includes("'")) {
    return `'${text}'`;
  }
  if (!text.includes('"')) {
    return `"${text}"`;
  }
  return `concat(${text
    .split("'")
    .map((part) => `'${part}'`)
    .join(`, "'", `)})`;
}

export function isGeneratedId(id: string): boolean {
  return GENERATED_ID.test(id);
}

function attribute(attributes: readonly Attribute[], name: string): string | null {
  const value = attributes.find(([one]) => one === name)?.[1];
  return value === undefined || value.trim() === "" ? null : value;
}

/** The field found through its label, as the label is tied to it: around it, by `for`, just before it, or by `aria-labelledby`. */
function labelXPath({ tag, label, labelMode, labelledBy }: LocatorFacts): string | null {
  if (label === "" || labelMode === null) {
    if (labelledBy === null) {
      return null;
    }
    const named = `//${labelledBy.tag}[@id][normalize-space()=${xpathLiteral(labelledBy.text)}]/@id`;
    return `//${tag}[contains(concat(' ', normalize-space(@aria-labelledby), ' '), concat(' ', ${named}, ' '))]`;
  }
  const literal = xpathLiteral(label);
  if (labelMode === "wrapped") {
    return `//label[contains(normalize-space(), ${literal})]//${tag}`;
  }
  if (labelMode === "for") {
    return `//${tag}[@id=//label[normalize-space()=${literal}]/@for]`;
  }
  return `//label[normalize-space()=${literal}]/following::${tag}[1]`;
}

function baseCandidates(facts: LocatorFacts): Candidate[] {
  const { tag, attributes } = facts;
  const base: Candidate[] = [];
  const add = (xpath: string, basis: Basis): void => {
    base.push({ xpath, basis });
  };

  for (const name of TEST_ATTRIBUTES) {
    const value = attribute(attributes, name);
    if (value !== null) {
      add(`//${tag}[@${name}=${xpathLiteral(value)}]`, "test-id");
    }
  }
  const id = attribute(attributes, "id");
  if (id !== null && !isGeneratedId(id)) {
    add(`//${tag}[@id=${xpathLiteral(id)}]`, "id");
  }
  const name = attribute(attributes, "name");
  if (name !== null) {
    add(`//${tag}[@name=${xpathLiteral(name)}]`, "name");
  }
  const byLabel = labelXPath(facts);
  if (byLabel !== null) {
    add(byLabel, "label");
  }
  const ariaLabel = attribute(attributes, "aria-label");
  if (ariaLabel !== null) {
    add(`//${tag}[@aria-label=${xpathLiteral(quoted(ariaLabel))}]`, "aria-label");
  }
  const namedByText = NAMED_BY_TEXT.has(facts.role) || (facts.leaf && !FIELD_ROLES.has(facts.role));
  if (namedByText && facts.text !== "" && Array.from(facts.text).length <= TEXT_LIMIT) {
    const role = attribute(attributes, "role");
    const text = xpathLiteral(facts.text);
    add(
      role === null
        ? `//${tag}[normalize-space()=${text}]`
        : `//*[@role=${xpathLiteral(role)}][normalize-space()=${text}]`,
      "text",
    );
  }
  const placeholder = attribute(attributes, "placeholder");
  if (placeholder !== null) {
    add(`//${tag}[@placeholder=${xpathLiteral(placeholder)}]`, "placeholder");
  }
  return base;
}

function aroundPrefix({ tag, role, by, text }: Around): string {
  const element = role === null ? tag : `*[@role=${xpathLiteral(role)}]`;
  const literal = xpathLiteral(text);
  const test = {
    contains: `contains(normalize-space(), ${literal})`,
    "aria-label": `@aria-label=${literal}`,
    holds: `.//*[normalize-space()=${literal}]`,
  }[by];
  return `//${element}[${test}]`;
}

/** The base candidates again under the nearest heading's section, then under each list item, row or dialog around. */
function scopedCandidates(facts: LocatorFacts, base: readonly Candidate[]): Candidate[] {
  const { tag, attributes, scope } = facts;
  const prefixes = [
    ...(scope === null
      ? []
      : [
          `//${scope.tag}[./${scope.headingTag}[normalize-space()=${xpathLiteral(scope.headingText)}]]`,
        ]),
    ...facts.around.map((around) => aroundPrefix(around)),
  ];
  const type = attribute(attributes, "type");
  const bases = base.filter(({ basis }) => basis !== "label").map(({ xpath }) => xpath);
  if (type !== null) {
    bases.push(`//${tag}[@type=${xpathLiteral(type)}]`);
  }
  return prefixes.flatMap((prefix) =>
    bases.map((one): Candidate => ({ xpath: `${prefix}${one}`, basis: "scoped" })),
  );
}

/** Every XPath the facts support, the most stable kind first; none is checked against a page yet. */
export function xpathCandidates(facts: LocatorFacts): Candidate[] {
  const base = baseCandidates(facts);
  return [...base, ...scopedCandidates(facts, base), { xpath: facts.path, basis: "path" }];
}

/**
 * The candidates that find exactly the element first, in their order, then the others by fewest matches; the absolute
 * path only when nothing else is unique. `count` evaluates an XPath on the page.
 */
export function rankXPaths(candidates: readonly Candidate[], count: CountXPath): RankedXPath[] {
  const counted = candidates.map((candidate): RankedXPath => ({
    ...candidate,
    matches: count(candidate.xpath),
  }));
  const unique = counted.filter(({ matches, basis }) => matches === 1 && basis !== "path");
  if (unique.length > 0) {
    return unique.slice(0, MAX_XPATHS);
  }
  const ambiguous = counted
    .filter(({ matches, basis }) => matches > 1 && basis !== "path")
    .toSorted((left, right) => left.matches - right.matches);
  const path = counted.filter(({ basis }) => basis === "path");
  return [...ambiguous.slice(0, MAX_XPATHS - 1), ...path];
}
