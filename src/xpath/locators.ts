import { quoted } from "../element/describe.ts";
import type { Attribute } from "../element/describe.ts";

export type Basis =
  | "test-id"
  | "id"
  | "name"
  | "label"
  | "aria-label"
  | "text"
  | "placeholder"
  | "attribute"
  | "scoped"
  | "rank"
  | "path";

export interface Candidate {
  readonly xpath: string;
  readonly basis: Basis;
}

export interface RankedXPath extends Candidate {
  readonly matches: number;
}

/** What an XPath finds on the page: how many elements, and where the step's element is among them (from 1; 0 when not). */
export interface Found {
  readonly matches: number;
  readonly position: number;
}

/** An element outside the target that a stable attribute names: a test attribute or an `id` that does not look generated. */
export interface Anchor {
  readonly tag: string;
  readonly name: string;
  readonly value: string;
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
  /** The XPath node test of the element's tag: `input`, or `*[local-name()='path']` outside HTML. */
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
  /** The nearest ancestor an anchor names. */
  readonly anchor: Anchor | null;
  /** The nearest element before the target, outside its ancestors, that an anchor names. */
  readonly before: Anchor | null;
  /** The text right after a box or a radio button that has no label: its first sibling that is not blank. */
  readonly after: string;
  readonly path: string;
}

/** Evaluates an XPath on the page, against the step's element. */
export type LocateXPath = (xpath: string) => Found;

export const TEST_ATTRIBUTES = ["data-testid", "data-test-id", "data-test", "data-qa", "data-cy"];
export const MAX_XPATHS = 4;
const TEXT_LIMIT = 80;

const GENERATED_ID =
  /\d{3,}|:|[«»]|_r_[\da-z]+_|^(?:mat|ng|cdk|react|ember|ext|gwt|j_id|ui-id|radix|headlessui)[-_]|[\da-f]{8}-[\da-f]{4}/iu;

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

/** A candidate, with its last step alone when it is one (`button[@type='submit']`), to be put under a scope. */
interface Built extends Candidate {
  readonly step: string | null;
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
    // An input has no text of its own: the label's whole text is its words, and `contains` would find "Male" in "Female".
    return tag === "input"
      ? `//label[normalize-space()=${literal}]//${tag}`
      : `//label[contains(normalize-space(), ${literal})]//${tag}`;
  }
  if (labelMode === "for") {
    return `//${tag}[@id=//label[normalize-space()=${literal}]/@for]`;
  }
  return `//label[normalize-space()=${literal}]/following::${tag}[1]`;
}

// The first sibling after a node that is neither a comment nor blank text, as `after` in `LocatorFacts` is read.
const NEXT_SHOWN =
  "following-sibling::node()[not(self::comment() or self::text()[not(normalize-space())])][1]";

// Attributes that say a value or a passing state, never what the element is: a locator on them breaks as the page moves on.
const UNSTABLE =
  /^(?:value|aria-valuenow|aria-valuetext|ng-reflect-.*|data-(?:[a-z\d-]+-)?(?:value|label|text|name|title|state|status|focus(?:ed|-visible)?|hover(?:ed)?|active|selected|highlighted|checked|pressed|expanded|open|disabled|index))$/u;

/**
 * Attributes other than the kinds above that may name the element alone: a `data-*` that is not a test attribute, a
 * link's `href`, a `title`, an image's `alt`. Never on a field, whose attributes may repeat its value, nor one that
 * says a value or a state (`UNSTABLE`); each must still find the element alone to be kept.
 */
function attributeCandidates({ tag, role, attributes }: LocatorFacts): string[] {
  if (FIELD_ROLES.has(role) || tag === "input" || tag === "textarea" || tag === "select") {
    return [];
  }
  return attributes.flatMap(([name, value]) => {
    const kept =
      (name.startsWith("data-") && !TEST_ATTRIBUTES.includes(name)) ||
      name === "title" ||
      name === "alt" ||
      (name === "href" && !/^(?:#|javascript:)/iu.test(value.trim()));
    return kept &&
      !UNSTABLE.test(name) &&
      value.trim() !== "" &&
      Array.from(value).length <= TEXT_LIMIT
      ? [`${tag}[@${name}=${xpathLiteral(value)}]`]
      : [];
  });
}

const built = (step: string, basis: Basis): Built => ({ xpath: `//${step}`, basis, step });

/** By test attribute, `id`, `name`, and for a radio button or a box, `name` with `value`. */
function attributeNamed({ tag, attributes }: LocatorFacts): Built[] {
  const found = TEST_ATTRIBUTES.flatMap((name) => {
    const value = attribute(attributes, name);
    return value === null ? [] : [built(`${tag}[@${name}=${xpathLiteral(value)}]`, "test-id")];
  });
  const id = attribute(attributes, "id");
  if (id !== null && !isGeneratedId(id)) {
    found.push(built(`${tag}[@id=${xpathLiteral(id)}]`, "id"));
  }
  const name = attribute(attributes, "name");
  const type = attribute(attributes, "type")?.toLowerCase() ?? null;
  const value = attribute(attributes, "value");
  // Angular names a radio group it was given no name for `mat-radio-group-0`, as it numbers ids.
  if (name !== null && !isGeneratedId(name)) {
    found.push(built(`${tag}[@name=${xpathLiteral(name)}]`, "name"));
    // A radio group and a set of boxes share their name: what each one stands for tells them apart.
    if (tag === "input" && (type === "radio" || type === "checkbox") && value !== null) {
      found.push(
        built(`${tag}[@name=${xpathLiteral(name)}][@value=${xpathLiteral(value)}]`, "name"),
      );
    }
  }
  return found;
}

/** By label, else by the text right after a box that has none. */
function labelNamed(facts: LocatorFacts): Built[] {
  const byLabel = labelXPath(facts);
  const type = attribute(facts.attributes, "type")?.toLowerCase() ?? null;
  return [
    ...(byLabel === null ? [] : [{ xpath: byLabel, basis: "label" as const, step: null }]),
    ...(facts.after === "" || type === null
      ? []
      : [
          built(
            `${facts.tag}[@type=${xpathLiteral(type)}][${NEXT_SHOWN}[normalize-space()=${xpathLiteral(facts.after)}]]`,
            "label",
          ),
        ]),
  ];
}

/** By `aria-label`, visible text, `placeholder`, then the other stable attributes. */
function shownNamed(facts: LocatorFacts): Built[] {
  const { tag, attributes } = facts;
  const found: Built[] = [];
  const ariaLabel = attribute(attributes, "aria-label");
  if (ariaLabel !== null) {
    found.push(built(`${tag}[@aria-label=${xpathLiteral(quoted(ariaLabel))}]`, "aria-label"));
  }
  const namedByText = NAMED_BY_TEXT.has(facts.role) || (facts.leaf && !FIELD_ROLES.has(facts.role));
  if (namedByText && facts.text !== "" && Array.from(facts.text).length <= TEXT_LIMIT) {
    const role = attribute(attributes, "role");
    const text = xpathLiteral(facts.text);
    found.push(
      built(
        role === null
          ? `${tag}[normalize-space()=${text}]`
          : `*[@role=${xpathLiteral(role)}][normalize-space()=${text}]`,
        "text",
      ),
    );
  }
  const placeholder = attribute(attributes, "placeholder");
  if (placeholder !== null) {
    found.push(built(`${tag}[@placeholder=${xpathLiteral(placeholder)}]`, "placeholder"));
  }
  return [...found, ...attributeCandidates(facts).map((step) => built(step, "attribute"))];
}

function baseCandidates(facts: LocatorFacts): Built[] {
  return [...attributeNamed(facts), ...labelNamed(facts), ...shownNamed(facts)];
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

function anchorXPath({ tag, name, value }: Anchor): string {
  return `//${tag}[@${name}=${xpathLiteral(value)}]`;
}

/**
 * The base candidates again under the nearest heading's section, under each list item, row or dialog around, under
 * the nearest ancestor an anchor names, alone and around the item, then as the first such element after the nearest
 * anchored element before it.
 */
function scopedCandidates(facts: LocatorFacts, base: readonly Built[]): Candidate[] {
  const { tag, attributes, scope, anchor, before } = facts;
  const items = facts.around.map((around) => aroundPrefix(around));
  const anchored = anchor === null ? null : anchorXPath(anchor);
  const prefixes = [
    ...(scope === null
      ? []
      : [
          `//${scope.tag}[./${scope.headingTag}[normalize-space()=${xpathLiteral(scope.headingText)}]]`,
        ]),
    ...items,
    ...(anchored === null ? [] : [anchored, ...items.map((item) => `${anchored}${item}`)]),
  ];
  const type = attribute(attributes, "type");
  // A label's own path does not go under another scope; the text after a box, one step, does.
  const bases = base.flatMap(({ xpath, basis, step }) =>
    basis === "label" && step === null ? [] : [xpath],
  );
  const steps = base.flatMap(({ step }) => (step === null ? [] : [step]));
  if (type !== null) {
    const typed = `${tag}[@type=${xpathLiteral(type)}]`;
    bases.push(`//${typed}`);
    steps.push(typed);
  }
  // The tag alone, which a scope can narrow enough for its rank among the matches to hold (an icon in a row).
  bases.push(`//${tag}`);
  const scoped = prefixes.flatMap((prefix) => bases.map((one) => `${prefix}${one}`));
  const following =
    before === null ? [] : steps.map((step) => `${anchorXPath(before)}/following::${step}[1]`);
  return [...new Set([...scoped, ...following])].map((xpath): Candidate => ({
    xpath,
    basis: "scoped",
  }));
}

/** Every XPath the facts support, the most stable kind first; none is checked against a page yet. */
export function xpathCandidates(facts: LocatorFacts): Candidate[] {
  const base = baseCandidates(facts);
  return [
    ...base.map(({ xpath, basis }): Candidate => ({ xpath, basis })),
    ...scopedCandidates(facts, base),
    { xpath: facts.path, basis: "path" },
  ];
}

/**
 * The candidates that find exactly the element first, in their order; else the ambiguous ones that hold it, narrowed
 * by its rank among their matches (`(//…)[2]`), fewest matches first, then the absolute path. `locate` evaluates an
 * XPath on the page against the element. A candidate that finds another element than it is left out; when the path
 * itself does not find the element (one in a shadow root, where XPath does not reach), the counts alone decide and
 * nothing is narrowed.
 */
export function rankXPaths(candidates: readonly Candidate[], locate: LocateXPath): RankedXPath[] {
  const paths = candidates.filter(({ basis }) => basis === "path");
  const others = candidates.filter(({ basis }) => basis !== "path");
  const located = paths.map((candidate) => ({ ...candidate, ...locate(candidate.xpath) }));
  const reachable = located.some(({ position }) => position === 1);
  const holds = ({ matches, position }: Found): boolean => (reachable ? position > 0 : matches > 0);
  const path = located.map(({ xpath, basis, matches }): RankedXPath => ({ xpath, basis, matches }));

  const unique: RankedXPath[] = [];
  const ambiguous: (RankedXPath & Found)[] = [];
  for (const { xpath, basis } of others) {
    const found = locate(xpath);
    if (found.matches === 1 && holds(found)) {
      unique.push({ xpath, basis, matches: 1 });
      if (unique.length === MAX_XPATHS) {
        break;
      }
    } else if (found.matches > 1 && holds(found)) {
      ambiguous.push({ xpath, basis, ...found });
    }
  }
  if (unique.length > 0) {
    return unique;
  }
  const fewest = ambiguous.toSorted((left, right) => left.matches - right.matches);
  const kept = fewest
    .slice(0, MAX_XPATHS - 1)
    .map(({ xpath, basis, matches, position }): RankedXPath =>
      reachable
        ? { xpath: `(${xpath})[${String(position)}]`, basis: "rank", matches: 1 }
        : { xpath, basis, matches },
    );
  return [...kept, ...path];
}
