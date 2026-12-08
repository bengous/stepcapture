// The rules the mask keeps for any value and any page text, each checked on inputs a seeded generator makes: no leak,
// no throw and no pattern built from a value, not more than the value, the same text masked twice or in another order
// of values. A failing rule prints its seed and the smallest input found that breaks it. A limit the README declares is
// named where a rule makes room for it; a defect found and not fixed yet is a `test.failing` example at the end, which
// turns red once it is fixed.
//
// MASK_PROPERTY_SEED=<n> runs every rule on another seed; MASK_PROPERTY_RUNS=<n> multiplies the number of cases.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { Window } from "happy-dom";

import { soughtOf } from "../screenshots/repeats.ts";
import { exactKey, exactRangesOf, folded, loosened, looseKey, typedLength } from "./fold.ts";
import * as shared from "./mask.ts";
import { MASK } from "./mask.ts";

type MaskModule = typeof import("./mask.ts");

// The floor the documentation promises: a value is masked where the page repeats it "from 4 characters on, counted as
// typed". Written here, not read from the code under test, so that a floor changed in the code turns these rules red.
const FLOOR = 4;

const window = new Window();

beforeAll(() => {
  // `shownEchoes` and `maskRepeats` read elements against the page's DOM classes, which happy-dom exposes on its window.
  Object.assign(globalThis, {
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    ShadowRoot: window.ShadowRoot,
    NodeFilter: window.NodeFilter,
  });
});
afterAll(() => window.happyDOM.close());

const SEED = Number(process.env["MASK_PROPERTY_SEED"] ?? "20261206");
const RUNS = Number(process.env["MASK_PROPERTY_RUNS"] ?? "1");

// ---------------------------------------------------------------------------------------------------------------------
// The generator: a seeded random source, the characters a page or a tester may write, and a search for the smallest
// failing input.

type Random = () => number;

/** A random source in [0, 1) that the same seed always repeats (mulberry32). */
function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function between(random: Random, low: number, high: number): number {
  return low + Math.floor(random() * (high - low + 1));
}

function pick<T>(random: Random, items: readonly T[]): T {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) {
    throw new RangeError("nothing to pick from");
  }
  return item;
}

const chars = (text: string): readonly string[] => Array.from(text);

// The characters each script is written with. A combining mark is one item: a random sequence may put it after any
// letter, as a page's text can.
const SCRIPTS = {
  ascii: chars("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"),
  punctuation: chars(".,;:!?-_'\"()[]{}<>/\\|*+^$#@&%=~`"),
  latin: [...chars("éèêëàâäôöûüçñøłæœÉÀÇÑÅåÿŒẞĳǅ"), "q\u0303", "e\u0301", "\u0308", "\u0327"],
  // Letters whose capital is written with two (`ß`, `ᾳ`) or that a capital does not give back (`ı`): see `CASE_LIMITS`.
  caseShifting: chars("ßᾳῳı"),
  greek: chars("αβγδεζηθικλμνξοπρστυφχψωςΑΒΓΔΣΩάέήίόύώΐ"),
  cyrillic: chars("абвгдежзийклмнопрстуфхцчшщъыьэюяЙЁё"),
  turkish: chars("İşğŞĞçö"),
  vietnamese: chars("ễịủơưĐđ"),
  devanagari: chars(
    "कखगघचछजझटठडढणतथदधनपफबभमयरलवशषसह\u093E\u093F\u0940\u0941\u0942\u0943\u0947\u0948\u094B\u094C\u0902\u094D\u093C",
  ),
  thai: chars(
    "กขคงจฉชซญดตถทธนบปผพฟภมยรลวศษสหอฮ\u0E31\u0E34\u0E35\u0E36\u0E37\u0E38\u0E39เแโใไ\u0E48\u0E49\u0E4A\u0E4B\u0E47\u0E4C\u0E4Dาำ",
  ),
  lao: chars(
    "ກຂຄງຈຊຍດຕຖທນບປຜຝພຟມຢຣລວສຫອຮ\u0EB1\u0EB4\u0EB5\u0EB8\u0EB9\u0EBBເແໂໃໄ\u0EC8\u0EC9\u0ECA\u0ECB\u0ECC\u0ECDາຳໜ",
  ),
  bengali: chars(
    "কখগঘচছজঝটঠডঢণতথদধনপফবভমযরলশষসহ\u09BE\u09BF\u09C0\u09C1\u09C2\u09C7\u09C8\u09CB\u09CC\u0982\u09CD",
  ),
  arabic: chars("ابتثجحخدذرزسشصضطظعغفقكلمنهوي\u064E\u064F\u0650\u0651\u0652\u064B\u064C\u064D"),
  hebrew: chars("אבגדהוזחטיכלמנסעפצקרשת\u05B0\u05B4\u05B7\u05B8\u05BC\u05C1"),
  cjk: chars("日本語窓口東京大阪中文字漢"),
  kana: chars("かきくけこがぎぐカキクガギグラスパ"),
  halfWidth: chars("ｶｷｸｹｺﾞﾟ"),
  hangul: chars("한국어서울가나다라"),
  compatibility: chars("ＡＢＣａｂｃ０１２ﬁﬂﬀﬃ①²㎏…℅"),
  // Accents written alone, as a letter: their decomposition is a space and a combining accent.
  spacingAccents: chars("´¨˜¸¯˘˙˚˛˝"),
  // The dashes a page may write for a hyphen: a hyphen, a non-breaking one, an en and an em dash, a minus sign.
  dashes: chars("-\u2010\u2011\u2013\u2014\u2212"),
  emoji: ["😀", "👍🏽", "👨\u200D👩\u200D👧", "❤\uFE0F"],
} as const;
type Script = keyof typeof SCRIPTS;
const ALL_SCRIPTS = Object.keys(SCRIPTS) as Script[];
// Scripts with no case and no accent the fold sets aside: a text is the same text when it is the same in NFKD.
const CASELESS: readonly Script[] = [
  "devanagari",
  "thai",
  "lao",
  "bengali",
  "cjk",
  "kana",
  "halfWidth",
  "hangul",
];

// What draws nothing (`\p{Cf}`): an editor's fillers, a joiner, a soft hyphen, marks of direction.
const INVISIBLE = chars("\u200B\u200C\u200D\u2060\uFEFF\u00AD\u200E\u200F");
const SPACES = chars(" \n\t\u00A0\u2009\u3000\u202F");

function word(random: Random, scripts: readonly Script[], length: number): string {
  return Array.from({ length }, () => pick(random, SCRIPTS[pick(random, scripts)])).join("");
}

/** A text of a few words of `scripts`, spaced as a page or a tester may space them. */
function sentence(random: Random, scripts: readonly Script[], words: number, letters = 8): string {
  return Array.from({ length: words }, () =>
    word(random, scripts, between(random, 1, letters)),
  ).join(pick(random, [" ", " ", " ", pick(random, SPACES)]));
}

function someScripts(random: Random, from: readonly Script[] = ALL_SCRIPTS): Script[] {
  return Array.from({ length: between(random, 1, 3) }, () => pick(random, from));
}

/** A value a tester may type, long enough to be remembered (`FLOOR`, counted as typed). */
function typedValue(random: Random, scripts: readonly Script[] = someScripts(random)): string {
  for (;;) {
    const value = sentence(random, scripts, between(random, 1, 3), 10);
    if (typedLength(value) >= FLOOR) {
      return value;
    }
  }
}

/** One check that failed: its input, the smallest found, and why. */
type Outcome = string | null;

interface Failure<C> {
  readonly input: C;
  readonly why: string;
}

/** `text` with every character outside printable ASCII written as its code point, so that a failure can be read. */
function escaped(text: string): string {
  return Array.from(text, (char) =>
    /^[ -~]$/u.test(char) ? char : `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`,
  ).join("");
}

function shown(input: unknown): string {
  return JSON.stringify(
    input,
    (_, value: unknown) => (typeof value === "string" ? escaped(value) : value),
    2,
  ).replaceAll("\\\\u{", "\\u{");
}

// The fields of an input that name something (a variant, a tag, an attribute) rather than hold a text.
const NAMES: ReadonlySet<string> = new Set(["variants", "tag", "name"]);

/** Smaller inputs than `input`: a string field or an item of a list of strings with a part of its characters removed. */
function* smaller<C>(input: C): Generator<C> {
  if (typeof input !== "object" || input === null) {
    return;
  }
  for (const [key, value] of Object.entries(input)) {
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        if (value.length > 1) {
          yield { ...input, [key]: value.filter((_, at) => at !== index) };
        }
        const item: unknown = value[index];
        // A name is not a text: shorter, it names nothing.
        const items = typeof item === "string" && !NAMES.has(key) ? shorter(item) : [];
        for (const less of items) {
          yield { ...input, [key]: value.map((one: unknown, at) => (at === index ? less : one)) };
        }
      }
    } else if (typeof value === "string" && !NAMES.has(key)) {
      for (const less of shorter(value)) {
        yield { ...input, [key]: less };
      }
    }
  }
}

function* shorter(text: string): Generator<string> {
  const points = Array.from(text);
  for (let size = Math.floor(points.length / 2); size >= 1; size = Math.floor(size / 2)) {
    for (let start = 0; start + size <= points.length; start += size) {
      yield [...points.slice(0, start), ...points.slice(start + size)].join("");
    }
  }
}

/** The smallest input still failing that removing parts of `failure`'s strings reaches. */
async function shrunk<C>(
  failure: Failure<C>,
  check: (input: C) => Promise<Outcome>,
): Promise<Failure<C>> {
  let smallest = failure;
  for (let tries = 0; tries < 2000;) {
    let found = false;
    for (const input of smaller(smallest.input)) {
      tries += 1;
      // oxlint-disable-next-line no-await-in-loop -- one candidate at a time: the next depends on this one
      const why = await check(input);
      if (why !== null) {
        smallest = { input, why };
        found = true;
        break;
      }
    }
    if (!found) {
      break;
    }
  }
  return smallest;
}

/**
 * Checks `check` on `runs` inputs `make` draws, from a seed of its own: throws, with the seed and the smallest input
 * found, on the first that fails. `check` returns why the input breaks the rule, `null` when it holds.
 */
async function holds<C>(
  name: string,
  runs: number,
  make: (random: Random) => C,
  check: (input: C) => Promise<Outcome> | Outcome,
): Promise<void> {
  const seed =
    (SEED ^
      Array.from(name).reduce(
        (hash, char) => Math.imul(hash, 31) + (char.codePointAt(0) ?? 0),
        7,
      )) >>>
    0;
  const random = seeded(seed);
  const asked = async (input: C): Promise<Outcome> => {
    try {
      return await check(input);
    } catch (error) {
      return `threw ${String(error)}`;
    }
  };
  for (let run = 0; run < runs * RUNS; run += 1) {
    const input = make(random);
    // oxlint-disable-next-line no-await-in-loop -- the cases run one after the other, from one seeded source
    const why = await asked(input);
    if (why !== null) {
      // oxlint-disable-next-line no-await-in-loop -- the loop ends here
      const smallest = await shrunk({ input, why }, asked);
      throw new Error(
        `${name}\nfails with MASK_PROPERTY_SEED=${String(SEED)} (case ${String(run)}), smallest input:\n${shown(smallest.input)}\n${escaped(smallest.why)}`,
      );
    }
  }
}

// A mask of its own for each case: what `rememberValue` keeps lasts as long as the module.
let instances = 0;
async function freshMask(): Promise<MaskModule> {
  instances += 1;
  return (await import(`./mask.ts?case=${String(instances)}`)) as MaskModule;
}

// ---------------------------------------------------------------------------------------------------------------------
// What `docs/masking.md` says a remembered value is matched whatever: its case, its spacing, the characters that draw
// nothing, its accents, the Unicode form of its letters, a Hebrew word's points, an Arabic word's vowel marks. Each is
// a way the page may write the value back.

// The accents, Hebrew points and Arabic vowel marks a page may leave out (`docs/masking.md`, "Values the page shows again"), by
// code point: the linter refuses a pattern of marks that combine.
const ACCENTS: ReadonlyArray<readonly [number, number]> = [
  [0x03_00, 0x03_6f],
  [0x1a_b0, 0x1a_ff],
  [0x1d_c0, 0x1d_ff],
  [0x20_d0, 0x20_ff],
  [0xfe_20, 0xfe_2f],
];
const POINTS: ReadonlyArray<readonly [number, number]> = [
  [0x05_91, 0x05_c7],
  [0x06_4b, 0x06_5f],
  [0x06_70, 0x06_70],
];

function isMarkOf(char: string, ranges: ReadonlyArray<readonly [number, number]>): boolean {
  const point = char.codePointAt(0) ?? 0;
  return /^\p{M}$/u.test(char) && ranges.some(([low, high]) => point >= low && point <= high);
}

const FULL_WIDTH_OFFSET = 0xff_01 - 0x21;

const VARIANTS = {
  asTyped: (value: string): string => value,
  upper: (value: string): string => value.toUpperCase(),
  lower: (value: string): string => value.toLowerCase(),
  nfc: (value: string): string => value.normalize("NFC"),
  nfd: (value: string): string => value.normalize("NFD"),
  nfkc: (value: string): string => value.normalize("NFKC"),
  nfkd: (value: string): string => value.normalize("NFKD"),
  withoutAccents: (value: string): string =>
    Array.from(value.normalize("NFD"))
      .filter((char) => !isMarkOf(char, [...ACCENTS, ...POINTS]))
      .join(""),
  fullWidth: (value: string): string =>
    value.replaceAll(/[!-~]/gu, (char) =>
      String.fromCodePoint((char.codePointAt(0) ?? 0) + FULL_WIDTH_OFFSET),
    ),
  spaced: (value: string, random: Random): string =>
    // `\s` holds U+FEFF, which draws nothing: a space is what Unicode calls one.
    value.replaceAll(/\p{White_Space}+/gu, () =>
      Array.from({ length: between(random, 1, 3) }, () => pick(random, SPACES)).join(""),
    ),
  // A hyphen written as another dash, with spaces around it or not (`docs/masking.md`, "Values the page shows again").
  dashed: (value: string, random: Random): string =>
    value.replaceAll(/[\p{Pd}\u2212]/gu, () =>
      [pick(random, ["", " ", "  "]), pick(random, SCRIPTS.dashes), pick(random, ["", " "])].join(
        "",
      ),
    ),
  // Thai's or Lao's sara am written as the nikhahit and the vowel after it, the nikhahit before the tone marks of its
  // syllable (`นํ้า` for `น้ำ`), as an older font or input method writes it (`docs/masking.md`).
  nikhahitFirst: (value: string): string =>
    value
      .normalize("NFKD")
      .replaceAll(/((?:\u0E48|\u0E49|\u0E4A|\u0E4B)+)\u0E4D/gu, "\u0E4D$1")
      .replaceAll(/((?:\u0EC8|\u0EC9|\u0ECA|\u0ECB)+)\u0ECD/gu, "\u0ECD$1"),
  invisible: (value: string, random: Random): string =>
    Array.from(value, (char) => (random() < 0.3 ? `${char}${pick(random, INVISIBLE)}` : char)).join(
      "",
    ),
} as const;
type Variant = keyof typeof VARIANTS;
const CASE: ReadonlySet<Variant> = new Set(["upper", "lower"]);
// What the screenshots' net claims: a field's value as it holds it, its accents and the Unicode form of its letters
// aside (README, "What else the mask is measured to leave").
const IMAGE_VARIANTS: readonly Variant[] = [
  "asTyped",
  "nfc",
  "nfd",
  "nfkc",
  "nfkd",
  "nikhahitFirst",
  "withoutAccents",
  "fullWidth",
];

function writtenBack(random: Random, value: string, variants: readonly Variant[]): string {
  return variants.reduce((text, variant) => VARIANTS[variant](text, random), value);
}

function someVariants(
  random: Random,
  from: readonly Variant[] = Object.keys(VARIANTS) as Variant[],
): Variant[] {
  return Array.from({ length: between(random, 1, 3) }, () => pick(random, from));
}

/** `text` as a remembered value is compared, its accents set aside whatever its length. */
const lettersOf = (text: string): string => loosened(text).text.trim();

/**
 * Why the case of `value` may leave it readable, as a limit: a letter whose capital is written with two that are not its
 * decomposition (README, "a letter spelt as two": Greek's `ᾳ` as `ΑΙ`, its iota subscript an accent a page may leave
 * out). `null` when its case is matched.
 */
function caseLimit(value: string): string | null {
  for (const char of Array.from(value.normalize("NFC"))) {
    // The capital of the letter, or of its small letter.
    const capital = [char.toUpperCase(), char.toLowerCase().toUpperCase()]
      .map((one) => lettersOf(one))
      .find((one) => one !== lettersOf(char));
    if (capital !== undefined && Array.from(capital).length > Array.from(lettersOf(char)).length) {
      return `README: a letter spelt as two (${char} as ${capital})`;
    }
  }
  return null;
}

/**
 * Why `value`, written back by `variants`, may stay readable, as a limit the README or `docs/masking.md` declares;
 * `null` when it must be masked.
 */
function limitOf(value: string, variants: readonly Variant[]): string | null {
  if (variants.some((variant) => CASE.has(variant))) {
    const limit = caseLimit(value);
    if (limit !== null) {
      return limit;
    }
  }
  // A key under the floor once its accents and the spaces beside its dashes are gone is looked for with them.
  // The screenshots' net counts a field's value as it is cased: `ß` is one letter there.
  const letters = Math.min(
    Array.from(lettersOf(value)).length,
    Array.from(folded(value).text.trim()).length,
  );
  if (letters < FLOOR) {
    if (variants.includes("withoutAccents")) {
      return "docs/masking.md: a value of fewer letters than the floor without its accents is looked for with them";
    }
    if (variants.includes("dashed")) {
      return "docs/masking.md: a value of fewer characters than the floor without the spaces beside its dashes is looked for with them";
    }
  }
  return null;
}

// Around the text the value is written back in: no value holds them, so what lies between them is that text alone.
const OPEN = "⟦";
const CLOSE = "⟧";

/**
 * What of each text between `OPEN` and `CLOSE` the mask left, but for its `MASK`s and what draws nothing once folded;
 * the whole text when a pair is broken.
 */
function readableBetween(out: string): string {
  return out
    .split(OPEN)
    .slice(1)
    .map((part) => {
      const end = part.indexOf(CLOSE);
      return end === -1 ? part : loosened(part.slice(0, end).replaceAll(MASK, "")).text.trim();
    })
    .join("");
}

/**
 * The page's text around the value written back, once or twice (a confirmation that names it in its title and its
 * body), each time with a draw of its own of the ways it is written back.
 */
function pageAround(input: Leak, value: string): { readonly text: string; readonly shown: string } {
  const once = writtenBack(seeded(input.seed), value, input.variants);
  const twice = input.twice
    ? `${input.middle}${OPEN}${writtenBack(seeded(input.seed + 1), value, input.variants)}${CLOSE}`
    : "";
  return { text: `${input.before}${OPEN}${once}${CLOSE}${twice}${input.after}`, shown: once };
}

interface Leak {
  readonly values: readonly string[];
  readonly passwords: readonly boolean[];
  readonly variants: readonly Variant[];
  readonly before: string;
  readonly after: string;
  readonly twice: boolean;
  readonly middle: string;
  readonly maskAll: boolean;
  readonly seed: number;
}

function leakCase(random: Random): Leak {
  const count = between(random, 1, 3);
  return {
    values: Array.from({ length: count }, () => typedValue(random)),
    passwords: Array.from({ length: count }, () => random() < 0.3),
    variants: someVariants(random),
    before: sentence(random, someScripts(random), between(random, 0, 3)),
    after: sentence(random, someScripts(random), between(random, 0, 3)),
    twice: random() < 0.4,
    middle: sentence(random, someScripts(random), between(random, 0, 2)),
    maskAll: random() < 0.7,
    seed: between(random, 0, 1_000_000),
  };
}

/** Why the first of `input.values`, written back in the page, leaves a letter readable; `null` when it is masked. */
async function leakOf(input: Leak): Promise<Outcome> {
  const [value] = input.values;
  if (
    value === undefined ||
    typedLength(value) < FLOOR ||
    !(input.maskAll || input.passwords[0] === true)
  ) {
    return null;
  }
  if (limitOf(value, input.variants) !== null) {
    return null;
  }
  const mask = await freshMask();
  input.values.forEach((one, at) => {
    mask.rememberValue(one, input.passwords[at] ?? false);
  });
  const { text, shown: shownAgain } = pageAround(input, value);
  const out = mask.hidingRepeats(input.maskAll, () => mask.withoutRepeats(text));
  const left = readableBetween(out);
  return left === ""
    ? null
    : `written back as ${escaped(shownAgain)}, it leaves ${escaped(left)} readable: ${escaped(out)}`;
}

/** The text with the remembered values masked, in a mask of its own that remembered `values` in this order. */
async function maskedWith(
  values: readonly string[],
  passwords: readonly boolean[],
  text: string,
  maskAll: boolean,
): Promise<string> {
  const mask = await freshMask();
  values.forEach((one, at) => {
    mask.rememberValue(one, passwords[at] ?? false);
  });
  return mask.hidingRepeats(maskAll, () => mask.withoutRepeats(text));
}

let choices = 0;
async function freshChoice(): Promise<typeof import("./choice.ts")> {
  choices += 1;
  return (await import(`./choice.ts?case=${String(choices)}`)) as typeof import("./choice.ts");
}

/** An option chosen in a list of two, whose class says which: the mask hides that class, and remembers it. */
function chosenOption(): Element {
  const list = window.document.createElement("div");
  list.setAttribute("role", "listbox");
  list.innerHTML =
    '<div role="option" class="opt flag-zq">Zqueta</div><div role="option" class="opt">Etaqz</div>';
  window.document.body.append(list);
  const option = list.querySelector(".flag-zq");
  if (option === null) {
    throw new Error("no option");
  }
  return option as unknown as Element;
}

// The elements an attribute is read on: plain ones, a field the tester types in, a password field, and a component's
// element that holds a password field, whose echoes are the password's.
const TAGS = ["div", "span", "img", "input", "hidden", "password", "holder"] as const;
type Tag = (typeof TAGS)[number];

function elementOf(tag: Tag): Element {
  const element = window.document.createElement(
    tag === "hidden" || tag === "password" ? "input" : tag === "holder" ? "div" : tag,
  );
  if (tag === "hidden" || tag === "password") {
    element.setAttribute("type", tag);
  }
  if (tag === "holder") {
    element.innerHTML = '<input type="password">';
  }
  return element as unknown as Element;
}

const BYTE_ORDER_MARK = String.fromCodePoint(0xfe_ff);

/**
 * Why an attribute may show a value, as a defect not fixed yet: once an option was chosen, a class is read name by
 * name, split where `\s` says, which holds U+FEFF, and joined again with a space: a value written with that character
 * in it is then another text (`test.failing` below).
 */
function attributeLimit(
  input: { readonly name: string; readonly chosen: boolean },
  shownAgain: string,
): string | null {
  return input.name === "class" && input.chosen && shownAgain.includes(BYTE_ORDER_MARK)
    ? "a class split at U+FEFF once an option was chosen (issue #82)"
    : null;
}

describe("no leak", () => {
  test("a remembered value the page writes back in any of the forms the documentation names is masked, around any text", async () => {
    await holds("no leak in the text", 800, leakCase, leakOf);
  });

  test("a password is masked without the mask option, and the other values are not", async () => {
    await holds(
      "passwords alone without the mask option",
      300,
      (random) => ({ ...leakCase(random), passwords: [true, false, false], maskAll: false }),
      async (input) => {
        const leak = await leakOf(input);
        if (leak !== null) {
          return leak;
        }
        // A value that is not a password, alone in the page, stays as written.
        const plain = input.values[1];
        if (plain === undefined || input.passwords[1] !== false || typedLength(plain) < FLOOR) {
          return null;
        }
        const out = await maskedWith(input.values.slice(1, 2), [false], plain, false);
        return out === plain ? null : `masked without the mask option: ${escaped(out)}`;
      },
    );
  });

  test("an attribute holding a remembered value never shows it", async () => {
    await holds(
      "no leak in an attribute",
      300,
      (random) => ({
        ...leakCase(random),
        tag: pick(random, TAGS),
        chosen: random() < 0.5,
        name: pick(random, [
          "title",
          "aria-label",
          "data-x",
          "class",
          "alt",
          "href",
          "value",
          "ng-reflect-model",
          "placeholder",
        ]),
      }),
      async (input) => {
        const [value] = input.values;
        if (value === undefined || typedLength(value) < FLOOR) {
          return null;
        }
        const shownAgain = writtenBack(seeded(input.seed), value, input.variants);
        const password = input.passwords[0] === true;
        if (
          !(input.maskAll || password) ||
          limitOf(value, input.variants) !== null ||
          attributeLimit(input, shownAgain) !== null
        ) {
          return null;
        }
        shared.rememberValue(value, password);
        // A choice of its own, made or not before: what it remembers changes how a class is read (`withoutChosen`).
        const choice = await freshChoice();
        if (input.chosen) {
          choice.rememberChoice(chosenOption() as unknown as Element);
        }
        const element = elementOf(input.tag);
        const attribute = `${input.before}${OPEN}${shownAgain}${CLOSE}${input.after}`;
        const out = shared.hidingRepeats(input.maskAll, () =>
          choice.shownEchoes(element, input.maskAll)([input.name, attribute]),
        );
        const left = out === MASK ? "" : readableBetween(out);
        return left === "" ? null : `${input.name}="${escaped(attribute)}" shows ${escaped(out)}`;
      },
    );
  });

  test("an attribute the page fills from a field's value is masked whole: a password's whatever the option, a typed value's with it", async () => {
    await holds(
      "echoes masked whole",
      400,
      (random) => ({
        tag: pick(random, TAGS),
        name: pick(random, [
          "value",
          "ng-reflect-model",
          "ng-reflect-value",
          "aria-valuenow",
          "aria-valuetext",
        ]),
        content: sentence(random, someScripts(random), between(random, 1, 3)),
        maskAll: random() < 0.5,
      }),
      async (input) => {
        if (input.content.trim() === "") {
          return null;
        }
        // `docs/masking.md`: a password's repeats on the field and on every element that holds one, `value` included,
        // whatever the option; with it, `value` on an input the tester types in, and the other echoes on any element.
        const secret = input.tag === "password" || input.tag === "holder";
        const typed = input.tag === "input" || input.tag === "hidden";
        const masked = secret || (input.maskAll && (input.name !== "value" || typed));
        if (!masked) {
          return null;
        }
        const choice = await freshChoice();
        const out = shared.hidingRepeats(input.maskAll, () =>
          choice.shownEchoes(elementOf(input.tag), input.maskAll)([input.name, input.content]),
        );
        return out === MASK
          ? null
          : `${input.name}="${escaped(input.content)}" on ${input.tag} shows ${escaped(out)}`;
      },
    );
  });

  test("a value the page splits across elements is masked in the DOM block", async () => {
    await holds(
      "no leak in a copy of the page",
      300,
      (random) => ({
        ...leakCase(random),
        cuts: Array.from({ length: between(random, 0, 4) }, () => random()),
        depth: between(random, 0, 3),
      }),
      (input) => {
        const [value] = input.values;
        if (value === undefined || typedLength(value) < FLOOR) {
          return null;
        }
        if (limitOf(value, input.variants) !== null) {
          return null;
        }
        shared.rememberValue(value, false);
        const shownAgain = writtenBack(seeded(input.seed), value, input.variants);
        const root = window.document.createElement("div");
        // The text cut at code points into pieces, each in an element nested `depth` deep or in the root itself.
        const points = Array.from(`${input.before}${OPEN}${shownAgain}${CLOSE}${input.after}`);
        const at = [...new Set(input.cuts.map((cut) => Math.floor(cut * points.length)))].toSorted(
          (a, b) => a - b,
        );
        const pieces: Array<{ readonly node: Text; readonly text: string }> = [];
        let last = 0;
        for (const [index, end] of [...at, points.length].entries()) {
          const piece = points.slice(last, end).join("");
          last = end;
          let parent = root;
          for (let level = 0; level < (index % 2 === 0 ? input.depth : 0); level += 1) {
            const child = window.document.createElement(level % 2 === 0 ? "span" : "b");
            parent.append(child);
            parent = child;
          }
          const node = window.document.createTextNode(piece);
          parent.append(node);
          pieces.push({ node: node as unknown as Text, text: piece });
        }
        shared.hidingRepeats(true, () => {
          shared.maskRepeats(root as unknown as Element);
        });
        // What each piece left of the value: a piece the mask did not replace whole keeps its part of the value
        // readable unless its own text masked it; the part between the brackets is the value's, wherever they fell.
        let inside = false;
        const left: string[] = [];
        for (const { node, text } of pieces) {
          const opens = text.includes(OPEN);
          const closes = text.includes(CLOSE);
          const holdsValue = inside || opens;
          inside = (inside || opens) && !closes;
          if (!holdsValue || node.textContent === MASK) {
            continue;
          }
          const out = node.textContent;
          left.push(readableBetween(`${opens ? "" : OPEN}${out}${closes || !inside ? "" : CLOSE}`));
        }
        const readable = left.join("");
        return readable === ""
          ? null
          : `${escaped(shownAgain)} leaves ${escaped(readable)} readable in ${escaped(root.textContent)}`;
      },
    );
  });

  test("the screenshots' net finds a field's value written back as the README says", async () => {
    await holds(
      "no leak in the screenshots' net",
      600,
      (random) => ({ ...leakCase(random), variants: someVariants(random, IMAGE_VARIANTS) }),
      (input) => {
        const [value] = input.values;
        if (
          value === undefined ||
          typedLength(value) < FLOOR ||
          limitOf(value, input.variants) !== null
        ) {
          return null;
        }
        const sought = soughtOf(new Map([[value, false]]), new Map());
        const { text, shown: shownAgain } = pageAround(input, value);
        let out = "";
        let last = 0;
        for (const [start, end] of exactRangesOf(text)(sought.exact.plain)) {
          out += `${text.slice(last, start)}${MASK}`;
          last = end;
        }
        out += text.slice(last);
        const left = readableBetween(out);
        return left === ""
          ? null
          : `${escaped(shownAgain)} uncovered, ${escaped(left)} readable (key ${escaped(exactKey(value))})`;
      },
    );
  });
});

// The combining class of each mark of the caseless scripts above that has one (Unicode's `UnicodeData.txt`), written
// here rather than read from `normalize`, as the fold does; a Thai or Lao nikhahit (`docs/masking.md`) as a class just
// above its script's tone marks, whose order with it a page may change.
const MARK_CLASSES: ReadonlyMap<number, number> = new Map([
  [0x09_3c, 7],
  [0x09_4d, 9],
  [0x09_cd, 9],
  [0x0e_38, 103],
  [0x0e_39, 103],
  [0x0e_48, 107],
  [0x0e_49, 107],
  [0x0e_4a, 107],
  [0x0e_4b, 107],
  [0x0e_4d, 107.5],
  [0x0e_b8, 118],
  [0x0e_b9, 118],
  [0x0e_c8, 122],
  [0x0e_c9, 122],
  [0x0e_ca, 122],
  [0x0e_cb, 122],
  [0x0e_cd, 122.5],
  [0x30_99, 8],
  [0x30_9a, 8],
]);

const classOf = (mark: string): number => MARK_CLASSES.get(mark.codePointAt(0) ?? 0) ?? 0;
const byClass = (left: string, right: string): number => classOf(left) - classOf(right);

/** `marks` sorted by class (`MARK_CLASSES`) between those that have none, which stay where they are. */
function inClassOrder(marks: string): string {
  const ordered: string[] = [];
  let sorted: string[] = [];
  for (const mark of Array.from(marks)) {
    if (classOf(mark) === 0) {
      ordered.push(...sorted.toSorted(byClass), mark);
      sorted = [];
    } else {
      sorted.push(mark);
    }
  }
  return [...ordered, ...sorted.toSorted(byClass)].join("");
}

/**
 * A text as a caseless script compares: without what draws nothing, in NFKD, its marks in their canonical order, a
 * nikhahit after the tone marks (`MARK_CLASSES`), each run of spaces one space.
 */
function asCaselessReads(text: string): string {
  return text
    .replaceAll(/\p{Cf}/gu, "")
    .normalize("NFKD")
    .replaceAll(/\p{M}+/gu, inClassOrder)
    .replaceAll(/\s+/gu, " ");
}

/** `value` with one of its characters removed or changed for another of `scripts`: a near miss. */
function nearMiss(random: Random, value: string, scripts: readonly Script[]): string {
  const points = Array.from(value);
  const at = between(random, 0, points.length - 1);
  points.splice(at, 1, ...(random() < 0.5 ? [] : [pick(random, SCRIPTS[pick(random, scripts)])]));
  return points.join("");
}

describe("not more than the value", () => {
  test("a remembered value is looked for as at least as many characters as the floor: a shorter key masks ordinary words", async () => {
    await holds(
      "no key under the floor",
      800,
      (random) => ({ value: typedValue(random) }),
      async ({ value }) => {
        if (typedLength(value) < FLOOR) {
          return null;
        }
        const mask = await freshMask();
        mask.rememberValue(value, false);
        // The screenshots' net looks for a field's value too, as it is spaced and cased.
        const short = [
          ...mask.rememberedValues().keys(),
          ...soughtOf(new Map([[value, false]]), new Map()).exact.plain,
        ].find((key) => Array.from(key.trim()).length < FLOOR);
        return short === undefined
          ? null
          : `looked for as ${escaped(short)}, ${String(Array.from(short).length)} characters`;
      },
    );
  });

  test("a value of fewer characters than the floor, as typed, is not remembered, whatever its fold's length", async () => {
    await holds(
      "nothing remembered under the floor",
      500,
      (random) => ({ value: word(random, someScripts(random), between(random, 1, FLOOR - 1)) }),
      async ({ value }) => {
        if (typedLength(value) >= FLOOR) {
          return null;
        }
        const mask = await freshMask();
        mask.rememberValue(value, false);
        const kept = [...mask.rememberedValues().keys()];
        return kept.length === 0 ? null : `remembered as ${escaped(kept.join(", "))}`;
      },
    );
  });

  test("in a script without case or accents, a text is masked if and only if it holds the value", async () => {
    await holds(
      "caseless scripts: masked if and only if the value is there",
      800,
      (random) => {
        const scripts = someScripts(random, CASELESS);
        const value = typedValue(random, scripts);
        return {
          value,
          before: sentence(random, scripts, between(random, 0, 2)),
          middle: random() < 0.5 ? nearMiss(random, value, scripts) : value,
          after: sentence(random, scripts, between(random, 0, 2)),
        };
      },
      async ({ value, before, middle, after }) => {
        if (typedLength(value) < FLOOR) {
          return null;
        }
        const text = `${before}${middle}${after}`;
        const holdsIt = asCaselessReads(text).includes(asCaselessReads(value).trim());
        const out = await maskedWith([value], [false], text, true);
        if (holdsIt && out === text) {
          return `holds the value and is left as written: ${escaped(text)}`;
        }
        return !holdsIt && out !== text
          ? `does not hold the value and is masked: ${escaped(out)}`
          : null;
      },
    );
  });

  test("nothing is masked outside a reading, nor without the mask option when no value is a password", async () => {
    await holds("nothing masked when nothing is asked", 300, leakCase, async (input) => {
      const text = `${input.before}${input.values.join(" ")}${input.after}`;
      const mask = await freshMask();
      for (const value of input.values) {
        mask.rememberValue(value, false);
      }
      const outside = mask.withoutRepeats(text);
      const unasked = mask.hidingRepeats(false, () => mask.withoutRepeats(text));
      return outside === text && unasked === text
        ? null
        : `masked: ${escaped(outside)} / ${escaped(unasked)}`;
    });
  });
});

describe("the same text whatever the reading", () => {
  test("a key folded again is the same key: the frames of a page hand each other their keys", async () => {
    await holds(
      "a key is its own key",
      500,
      (random) => ({ value: typedValue(random) }),
      ({ value }) => {
        const key = looseKey(value);
        return looseKey(key) === key
          ? null
          : `${escaped(key)} folds again to ${escaped(looseKey(key))}`;
      },
    );
  });

  test("masking a masked text changes nothing", async () => {
    await holds("idempotent", 500, leakCase, async (input) => {
      const text = `${input.before}${input.values.join(pick(seeded(input.seed), SPACES))}${input.after}`;
      // The mask's own character in a value can make a second pass find what the first made: no tester types it.
      if (text.includes("•")) {
        return null;
      }
      const mask = await freshMask();
      input.values.forEach((one, at) => {
        mask.rememberValue(one, input.passwords[at] ?? false);
      });
      const once = mask.hidingRepeats(input.maskAll, () => mask.withoutRepeats(text));
      const twice = mask.hidingRepeats(input.maskAll, () => mask.withoutRepeats(once));
      return once === twice ? null : `once ${escaped(once)}, twice ${escaped(twice)}`;
    });
  });

  test("the order the values were remembered in does not change the text", async () => {
    await holds(
      "order of the values",
      300,
      (random) => {
        const values = Array.from({ length: between(random, 2, 4) }, () => typedValue(random));
        return { ...leakCase(random), values, passwords: values.map(() => random() < 0.3) };
      },
      async (input) => {
        const text = `${input.before}${input.values.toReversed().join(" ")}${input.after}`;
        const forward = await maskedWith(input.values, input.passwords, text, input.maskAll);
        const backward = await maskedWith(
          input.values.toReversed(),
          input.passwords.slice(0, input.values.length).toReversed(),
          text,
          input.maskAll,
        );
        return input.passwords.length >= input.values.length && forward !== backward
          ? `in order ${escaped(forward)}, reversed ${escaped(backward)}`
          : null;
      },
    );
  });

  test("the masked text is well formed, its characters outside the masks as the page wrote them", async () => {
    await holds("well formed", 500, leakCase, async (input) => {
      const text = `${input.before}${input.values.join(" ")}${input.after}`;
      const out = await maskedWith(input.values, input.passwords, text, input.maskAll);
      if (text.isWellFormed() && !out.isWellFormed()) {
        return `a surrogate pair cut: ${escaped(out)}`;
      }
      // Each part between two masks is a part of the text, in order.
      let from = 0;
      for (const part of out.split(MASK)) {
        const at = text.indexOf(part, from);
        if (at === -1) {
          return `${escaped(part)} is not the page's text: ${escaped(out)}`;
        }
        from = at + part.length;
      }
      return null;
    });
  });
});

// Characters no well-formed text holds, which a page's text may: a surrogate alone, a non-character.
const BROKEN = ["\uD800", "\uDC00", "\uFFFF", "\u0000", "�"];

describe("no throw, no pattern built from a value, a bounded time", () => {
  test("any value and any text, broken ones included, are masked without throwing", async () => {
    await holds(
      "no throw",
      400,
      (random) => {
        const broken = (text: string): string =>
          Array.from(text, (char) => (random() < 0.1 ? pick(random, BROKEN) : char)).join("");
        return {
          ...leakCase(random),
          values: [broken(typedValue(random)), broken(typedValue(random))],
          text: broken(sentence(random, ALL_SCRIPTS, 6)),
        };
      },
      async (input) => {
        await maskedWith(
          input.values,
          input.passwords,
          `${input.text}${input.values.join("")}`,
          true,
        );
        return null;
      },
    );
  });

  test("no RegExp is built from a value: Chromium refuses a pattern of a few thousand words", async () => {
    const original = globalThis.RegExp;
    const built: string[] = [];
    const watched = new Proxy(original, {
      construct(target, args: [string | RegExp, string?]) {
        built.push(String(args[0]));
        return Reflect.construct(target, args) as RegExp;
      },
      apply(target, self, args: [string | RegExp, string?]) {
        built.push(String(args[0]));
        return Reflect.apply(target, self, args) as RegExp;
      },
    });
    try {
      globalThis.RegExp = watched;
      await holds(
        "no pattern from a value",
        300,
        (random) => ({
          ...leakCase(random),
          values: [typedValue(random, ["ascii"]), typedValue(random)],
        }),
        async (input) => {
          built.length = 0;
          await maskedWith(
            input.values,
            input.passwords,
            `${input.before}${input.values.join(" ")}${input.after}`,
            true,
          );
          const fromValue = built.find((source) =>
            input.values.some((value) => {
              const key = looseKey(value).replaceAll(/[^\p{L}\p{N}]/gu, "");
              return (
                key.length >= FLOOR &&
                source
                  .replaceAll(/[^\p{L}\p{N}]/gu, "")
                  .toLowerCase()
                  .includes(key.slice(0, FLOOR))
              );
            }),
          );
          return fromValue === undefined
            ? null
            : `a pattern built from a value: /${escaped(fromValue)}/`;
        },
      );
    } finally {
      globalThis.RegExp = original;
    }
  });

  test("a long text remembered whole is masked in a bounded time", async () => {
    const random = seeded(SEED);
    // An editor's text of thousands of words, remembered whole and line by line, in a page that repeats it.
    const scripts = ALL_SCRIPTS.filter((script) => script !== "spacingAccents");
    const lines = Array.from({ length: 300 }, () =>
      sentence(random, someScripts(random, scripts), 12),
    );
    const mask = await freshMask();
    mask.rememberValue(lines.join("\n"), false);
    for (const line of lines) {
      mask.rememberValue(line, false);
    }
    const page = `${sentence(random, ALL_SCRIPTS, 2000)} ${lines.join("\n")} ${lines.toReversed().join(" ")}`;
    const started = performance.now();
    const out = mask.hidingRepeats(true, () => mask.withoutRepeats(page));
    const took = performance.now() - started;
    expect(lines.some((line) => out.includes(line) && typedLength(line) >= FLOOR)).toBe(false);
    expect(took).toBeLessThan(2000);
  });
});

// Inputs the rules found leaking or masking too much once, each the smallest found, kept as examples to read.
describe("examples the rules found", () => {
  test("#61: a dotless ı is matched as an i in capitals", async () => {
    expect(await maskedWith(["Işıklar"], [false], "IŞIKLAR, ışıklar", true)).toBe("••••, ••••");
  });

  test("#72: a ß written SS, and a hyphen written as another dash with spaces around it", async () => {
    const value = "Élodie Müller-Straße";
    const page = [
      value.toUpperCase(),
      value.replace("-", "  \u2010 "),
      "ELODIE MULLER \u2013 STRASSE",
    ];
    expect(await maskedWith([value], [false], page.join(" / "), true)).toBe("•••• / •••• / ••••");
  });

  test("a short value around a spaced dash is remembered as typed and found with another dash, spaced", async () => {
    expect(await maskedWith(["3 - 4"], [false], "score 3 \u2013 4, 3-4, 13-45", true)).toBe(
      `score ${MASK}, 3-4, 13-45`,
    );
    expect(await maskedWith(["A - B"], [false], "a - b", true)).toBe(MASK);
  });

  test("#80: a Thai tone mark typed before the vowel below is found where the page writes it in NFC", async () => {
    // ป, the tone mark U+0E48, then the vowel below U+0E38: the order a Thai keyboard accepts, not the canonical one.
    const typed = `${String.fromCodePoint(0x0e_1b, 0x0e_48, 0x0e_38)}ม กด`;
    expect(await maskedWith([typed], [false], `ไป ${typed.normalize("NFC")}!`, true)).toBe(
      `ไป ${MASK}!`,
    );
  });

  test("#92: a Thai or Lao sara am typed after its tone mark is found where the page writes the nikhahit first", async () => {
    // น้ำใจ typed: น, the tone mark U+0E49, sara am U+0E33; the page writes น, the nikhahit U+0E4D, U+0E49, then U+0E32.
    const thai = "\u0E19\u0E49\u0E33\u0E43\u0E08 5512";
    const thaiShown = "\u0E19\u0E4D\u0E49\u0E32\u0E43\u0E08 5512";
    expect(await maskedWith([thai], [false], `ok ${thaiShown}!`, true)).toBe(`ok ${MASK}!`);
    expect(await maskedWith([thaiShown], [false], `ok ${thai}!`, true)).toBe(`ok ${MASK}!`);
    // ນ້ຳໃຈ in Lao, its niggahita U+0ECD before the tone mark U+0EC9.
    const lao = "\u0E99\u0EC9\u0EB3\u0EC3\u0E88 5512";
    const laoShown = "\u0E99\u0ECD\u0EC9\u0EB2\u0EC3\u0E88 5512";
    expect(await maskedWith([lao], [false], `ok ${laoShown}!`, true)).toBe(`ok ${MASK}!`);
  });

  test("#66: a value whose letters without their marks are under the floor is looked for with them", async () => {
    const yoruba = "ẹ\u0300ṣẹ\u0300".normalize("NFC");
    expect(await maskedWith([yoruba], [false], "these presence ESE", true)).toBe(
      "these presence ESE",
    );
    expect(await maskedWith([yoruba], [false], `Ọjọ ${yoruba.toUpperCase()}`, true)).toBe(
      `Ọjọ ${MASK}`,
    );
    expect(await maskedWith(["مِنْ"], [false], "ضمن الأمن مِنْ", true)).toBe(`ضمن الأمن ${MASK}`);
  });

  test("#81: accents written alone are looked for as accents, not as spaces", async () => {
    expect(await maskedWith(["´´´x"], [false], "xenon box ´´´x", true)).toBe(`xenon box ${MASK}`);
    expect(await maskedWith(["¨¨¨¨"], [false], "Bonjour ¨¨¨¨!", true)).toBe(`Bonjour ${MASK}!`);
  });

  test("a value split across elements is found before a shorter value masks one of its pieces", async () => {
    const mask = await freshMask();
    mask.rememberValue("Jean", false);
    mask.rememberValue("Jean-Pierre Dupont", false);
    const root = window.document.createElement("p");
    root.innerHTML = "<span>Bonjour</span> <em><b>Jean</b>-Pierre Dupont</em>";
    mask.hidingRepeats(true, () => {
      mask.maskRepeats(root as unknown as Element);
    });
    expect(root.textContent).not.toContain("Pierre");
    expect(root.querySelector("span")?.textContent).toBe("Bonjour");
  });
});

// The defects the rules above make room for, each the smallest input found: `test.failing` passes while the defect
// stays and fails once it is fixed, which is when its exception comes out of the rule.
describe("defects found and not fixed yet", () => {
  test.failing(
    "#82: once an option was chosen, a class is split at U+FEFF and its value read as two",
    async () => {
      const choice = await freshChoice();
      choice.rememberChoice(chosenOption());
      shared.rememberValue("Zfeffclass8282", false);
      const element = window.document.createElement("div") as unknown as Element;
      const written = `Zfeff${BYTE_ORDER_MARK}class8282`;
      expect(
        shared.hidingRepeats(true, () => choice.shownEchoes(element, true)(["class", written])),
      ).toBe(MASK);
    },
  );
});
