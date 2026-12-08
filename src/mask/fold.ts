// How a value the tester typed or chose and the page's text are compared, so that two texts that look the same, or
// differ only by their accents, compare equal: the text export (`withoutRepeats` in `src/mask/mask.ts`) and the screenshots'
// net (`src/screenshots/repeats.ts`) look for each value, folded (`exactKey`, `looseKey`), in the page's text folded the same way
// (`folded`, `loosened`, `marked`), then mask or cover that part of the text as the page wrote it (`rangesOf`,
// `looseRangesOf`). A value is looked for as a string, not as a regular expression: Chromium refuses a pattern of a few
// thousand words (a long text typed in an editor, remembered whole) with a stack overflow, which dropped every later step.

// What a value and the page's text are compared as (`folded`): without the characters that draw nothing (an editor's
// fillers U+200B, CKEditor's U+2060, U+FEFF, joiners, marks of direction), each character in its compatibility
// decomposition (NFKD: a full-width letter, a ligature, a non-breaking space, a superscript digit) without the accents
// that combine with a letter (as NFD writes `é`, or as a title in capitals leaves it out) and the optional vowel points of
// Hebrew and Arabic, and the marks it keeps in their canonical order. Two texts that look the same, or differ only by
// those, then compare equal: a value typed with `é` as one character is found where the page writes it as `e` and a
// combining accent, or as `E` alone. Only those marks: in Devanagari, Thai, Lao and the like a combining mark is a vowel
// or a virama, a letter of the word (`दिल्ली` without them is three letters), and Japanese voicing marks tell `カ` from `ガ`.
import { inMarkOrder } from "./mark-order.ts";

const INVISIBLE = /^\p{Cf}$/u;
// The combining marks dropped, by code point: accents (U+0300 to U+036F and their extensions), Hebrew points and Arabic
// vowel signs. A pattern of them is refused by the linter, which takes a range bound for a mark that combines.
const DROPPED_MARKS: ReadonlyArray<readonly [number, number]> = [
  [0x03_00, 0x03_6f],
  [0x1a_b0, 0x1a_ff],
  [0x1d_c0, 0x1d_ff],
  [0x20_d0, 0x20_ff],
  [0xfe_20, 0xfe_2f],
  [0x05_91, 0x05_bd],
  [0x05_bf, 0x05_bf],
  [0x05_c1, 0x05_c2],
  [0x05_c4, 0x05_c5],
  [0x05_c7, 0x05_c7],
  [0x06_4b, 0x06_5f],
  [0x06_70, 0x06_70],
];

/** The shortest typed value whose repeats are masked: a shorter one would mask ordinary words everywhere. */
export const REPEAT_FLOOR = 4;

/** Whether `char`, one code point, is one of the marks the fold drops (`DROPPED_MARKS`). */
function isDroppedMark(char: string): boolean {
  const point = char.codePointAt(0) ?? 0;
  return DROPPED_MARKS.some(([low, high]) => point >= low && point <= high);
}

/** Whether the fold drops `char`, one code point (`folded`). */
function droppedInFold(char: string): boolean {
  return INVISIBLE.test(char) || isDroppedMark(char);
}

// How a text is folded: `exact` as it is spaced and cased (a field's value, `exactKey`); `loose` whatever its case and
// spacing (a remembered value, `looseKey`); `exactMarked` and `marked` as those, their accents and points kept (a value
// whose letters without them are fewer than `REPEAT_FLOOR`).
type Fold = "exact" | "exactMarked" | "loose" | "marked";

const KEEPS_MARKS: ReadonlySet<Fold> = new Set(["exactMarked", "marked"]);
const AS_SPACED: ReadonlySet<Fold> = new Set(["exact", "exactMarked"]);

// A dash, as a page may write a hyphen the tester typed: a hyphen, a non-breaking one, an en or em dash, a minus sign.
const DASH = /^[\p{Pd}−]$/u;
const NOT_ASCII = /[^\0-\u007F]/gu;
const ASCII_ONLY = /^[\0-\u007F]*$/u;
// Spacing that a loose fold does not keep as it is: a run of spaces, a space other than U+0020, a space by a hyphen.
const UNEVEN_SPACING = /[^\S ]| {2}| -|- /u;
const SPACES = /\s+/gu;
// Two marks or more in a row, which a page that normalises its text may write in another order.
const MARK_RUN = /\p{M}{2,}/gu;
const MARK = /^\p{M}$/u;

/**
 * `char` in lower case whatever its case: each letter's capital, lowered, until that holds. `ß` is `ss` (its capital
 * is `SS`), `ẞ` too, the dotless `ı` is `i` (its capital is `I`), a final sigma is a sigma. A mark stays a mark: Greek's
 * iota subscript (`ᾳ`, `ΑΙ` in capitals) is an accent a page may leave out. Checked over every code point, decomposed:
 * no other letter's capital, lowered, is longer than the letter.
 */
function caseFolded(char: string): string {
  let fold = char;
  for (let round = 0; round < 3; round += 1) {
    const next = Array.from(fold, (one) =>
      MARK.test(one) ? one : one.toUpperCase().toLowerCase(),
    ).join("");
    if (next === fold) {
      break;
    }
    fold = next;
  }
  return fold;
}

// Each character's fold, as it is worked out once per page: `normalize` on a whole long text is slower.
const foldedChars: Record<Fold, Map<string, string>> = {
  exact: new Map(),
  exactMarked: new Map(),
  loose: new Map(),
  marked: new Map(),
};

function foldedChar(char: string, how: Fold): string {
  let fold = foldedChars[how].get(char);
  if (fold === undefined) {
    const parts = Array.from(char.normalize("NFKD"));
    const spaced = AS_SPACED.has(how);
    const cased = spaced ? parts : Array.from(caseFolded(parts.join("")).normalize("NFKD"));
    fold = cased
      .filter((one) => !(KEEPS_MARKS.has(how) ? INVISIBLE.test(one) : droppedInFold(one)))
      .map((one) => (!spaced && DASH.test(one) ? "-" : one))
      .join("");
    foldedChars[how].set(char, fold);
  }
  return fold;
}

/**
 * A text as values are compared, with where each of its characters comes from in the text it was folded from:
 * `starts[i]` and `ends[i]` bound the original characters that make the folded character `i`, a mark or an invisible
 * character dropped after it included. No map when each character is where it was.
 */
export interface Folded {
  readonly text: string;
  readonly starts: readonly number[] | null;
  readonly ends: readonly number[] | null;
}

interface Mapped {
  text: string;
  starts: number[];
  ends: number[];
}

/** `text`, each character folded on its own (`foldedChar`), with the way back to it. */
function charsFolded(text: string, how: Fold): Mapped {
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let last = 0;
  const kept = (from: number, to: number): void => {
    const part = text.slice(from, to);
    parts.push(AS_SPACED.has(how) ? part : part.toLowerCase());
    for (let index = from; index < to; index += 1) {
      starts.push(index);
      ends.push(index + 1);
    }
  };
  for (const match of text.matchAll(NOT_ASCII)) {
    const char = match[0];
    kept(last, match.index);
    last = match.index + char.length;
    const fold = foldedChar(char, how);
    if (fold === "") {
      // A dropped character goes with the one before it, so that a match ending there covers it.
      if (ends.length > 0) {
        ends[ends.length - 1] = last;
      }
      continue;
    }
    parts.push(fold);
    for (let index = 0; index < fold.length; index += 1) {
      starts.push(match.index);
      ends.push(last);
    }
  }
  kept(last, text.length);
  return { text: parts.join(""), starts, ends };
}

// The longest run of marks put in canonical order: no letter carries more (Unicode's stream-safe text format allows
// 30), and `normalize` sorts a run in a time that grows with its square: a page of stacked marks (Zalgo text) would hold
// a step for seconds.
const MAX_MARK_RUN = 30;

/**
 * `fold` with each run of marks in its canonical order, as `normalize` puts them (by combining class), a Thai or Lao
 * nikhahit after the tone marks (`inMarkOrder`): the order a keyboard typed them in (a Thai tone mark before
 * the vowel below it) and the one a page that normalises its text writes then compare equal. The characters of a run
 * that moved come from the whole run. A run longer than `MAX_MARK_RUN` is left as it is.
 */
function inCanonicalOrder(fold: Mapped): Mapped {
  const { text } = fold;
  const parts: string[] = [];
  let last = 0;
  for (const match of text.matchAll(MARK_RUN)) {
    const run = match[0];
    if (run.length > MAX_MARK_RUN * 2 || Array.from(run).length > MAX_MARK_RUN) {
      continue;
    }
    const ordered = inMarkOrder(run);
    if (ordered === run || ordered.length !== run.length) {
      continue;
    }
    const from = match.index;
    const to = from + run.length;
    let start = fold.starts[from] ?? from;
    let end = fold.ends[from] ?? from + 1;
    for (let index = from; index < to; index += 1) {
      start = Math.min(start, fold.starts[index] ?? index);
      end = Math.max(end, fold.ends[index] ?? index + 1);
    }
    parts.push(text.slice(last, from), ordered);
    last = to;
    fold.starts.fill(start, from, to);
    fold.ends.fill(end, from, to);
  }
  if (last === 0) {
    return fold;
  }
  parts.push(text.slice(last));
  return { ...fold, text: parts.join("") };
}

/**
 * `fold` with each run of spaces one space, and with `besideDash` none beside a hyphen (`a - b` as `a-b`), with the way
 * back.
 */
function evenlySpaced(fold: Mapped, besideDash: boolean): Mapped {
  const { text } = fold;
  if (!UNEVEN_SPACING.test(text)) {
    return fold;
  }
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let last = 0;
  const kept = (from: number, to: number): void => {
    parts.push(text.slice(from, to));
    for (let index = from; index < to; index += 1) {
      starts.push(fold.starts[index] ?? index);
      ends.push(fold.ends[index] ?? index + 1);
    }
  };
  for (const match of text.matchAll(SPACES)) {
    kept(last, match.index);
    last = match.index + match[0].length;
    const start = fold.starts[match.index] ?? match.index;
    const end = fold.ends[last - 1] ?? last;
    if (besideDash && text[match.index - 1] === "-" && ends.length > 0) {
      // The spaces after a hyphen go with it.
      ends[ends.length - 1] = end;
    } else if (besideDash && text[last] === "-") {
      // The spaces before a hyphen go with it.
      parts.push("-");
      starts.push(start);
      ends.push(fold.ends[last] ?? last + 1);
      last += 1;
    } else {
      parts.push(" ");
      starts.push(start);
      ends.push(end);
    }
  }
  kept(last, text.length);
  return { text: parts.join(""), starts, ends };
}

function foldedAs(text: string, how: Fold): Folded {
  if (AS_SPACED.has(how) && ASCII_ONLY.test(text)) {
    return { text, starts: null, ends: null };
  }
  if (!AS_SPACED.has(how) && ASCII_ONLY.test(text) && !UNEVEN_SPACING.test(text)) {
    return { text: text.toLowerCase(), starts: null, ends: null };
  }
  let fold = charsFolded(text, how);
  if (!ASCII_ONLY.test(text)) {
    fold = inCanonicalOrder(fold);
  }
  return AS_SPACED.has(how) ? fold : evenlySpaced(fold, how === "loose");
}

/** `text` folded as values are compared (`droppedInFold`), with the way back to it. */
export function folded(text: string): Folded {
  return foldedAs(text, "exact");
}

/**
 * `text` folded (`folded`), whatever its case (`caseFolded`) and spacing, each dash a hyphen: a value whatever its case,
 * its spacing and the dash a page writes for its hyphen.
 */
export function loosened(text: string): Folded {
  return foldedAs(text, "loose");
}

/** `text` as `loosened`, its accents, Hebrew points and Arabic vowel marks kept. */
export function marked(text: string): Folded {
  return foldedAs(text, "marked");
}

/**
 * `value` as it is looked for where the page shows it as it is spaced and cased (`folded`); with its accents and points
 * when its letters without them are fewer than `REPEAT_FLOOR` (as `looseKey`).
 */
export function exactKey(value: string): string {
  const key = folded(value).text;
  return Array.from(key.trim()).length >= REPEAT_FLOOR ? key : foldedAs(value, "exactMarked").text;
}

/**
 * How many characters the tester typed in `value`, as a keyboard types them (NFC), but for those that draw nothing and
 * a run of spaces counted once: the floor below which a value is not looked for counts these, not its fold.
 */
export function typedLength(value: string): number {
  return Array.from(
    value
      .normalize("NFC")
      .replaceAll(/\p{Cf}/gu, "")
      .replaceAll(/\s+/gu, " ")
      .trim(),
  ).length;
}

/**
 * `value` as it is looked for whatever its case and spacing (`loosened`), without the spaces around it; when that is
 * shorter than `REPEAT_FLOOR` (`ẹ̀ṣẹ̀` is `ese`, a vowelled Arabic word of two letters, `3 - 4` is `3-4`), with its
 * accents, points and the spaces beside its dashes (`marked`): two or three characters would mask ordinary words
 * everywhere. Folding a key again gives the key.
 */
export function looseKey(value: string): string {
  const key = loosened(value).text.trim();
  return Array.from(key).length >= REPEAT_FLOOR ? key : marked(value).text.trim();
}

// Whether each key seen is looked for with its accents (`markedIn`): a page's text is searched for the same keys at each
// element of a step.
const markedKeys: Record<"exact" | "loose", Map<string, boolean>> = {
  exact: new Map(),
  loose: new Map(),
};

/**
 * Whether `key` is looked for in the text folded with its accents and points: an `exactKey` that holds one of them, a
 * `looseKey` whose loose fold is under `REPEAT_FLOOR` (`marked`).
 */
function markedIn(how: "exact" | "loose", key: string): boolean {
  let withMarks = markedKeys[how].get(key);
  if (withMarks === undefined) {
    withMarks =
      how === "exact"
        ? Array.from(key).some((char) => isDroppedMark(char))
        : Array.from(loosened(key).text.trim()).length < REPEAT_FLOOR;
    markedKeys[how].set(key, withMarks);
  }
  return withMarks;
}

/** Where each of `sought` shows in `fold`, as ranges of the text it was folded from, in no order. */
function foundIn(
  fold: Folded,
  sought: Iterable<string>,
  found: Array<readonly [number, number]>,
): void {
  for (const key of sought) {
    if (key === "") {
      continue;
    }
    for (let at = fold.text.indexOf(key); at !== -1; at = fold.text.indexOf(key, at + key.length)) {
      found.push([fold.starts?.[at] ?? at, fold.ends?.[at + key.length - 1] ?? at + key.length]);
    }
  }
}

/** `found`, sorted, ranges that overlap made one, so that two values sharing a part are masked as one. */
function merged(found: Array<readonly [number, number]>): Array<readonly [number, number]> {
  found.sort((left, right) => left[0] - right[0]);
  const ranges: Array<readonly [number, number]> = [];
  for (const [start, end] of found) {
    const previous = ranges.at(-1);
    if (previous !== undefined && start < previous[1]) {
      ranges[ranges.length - 1] = [previous[0], Math.max(end, previous[1])];
    } else {
      ranges.push([start, end]);
    }
  }
  return ranges;
}

/**
 * Where any of `sought` (keys, `exactKey`, or `looseKey` of a value whose key is not `marked`) shows in the folded
 * text, as sorted ranges of the text it was folded from; ranges that overlap make one.
 */
export function rangesOf(fold: Folded, sought: Iterable<string>): Array<readonly [number, number]> {
  const found: Array<readonly [number, number]> = [];
  foundIn(fold, sought, found);
  return merged(found);
}

/** Where `text` shows each of a list of keys, as sorted ranges of `text`, folded by whether the key holds a mark. */
function rangesBy(
  text: string,
  how: "exact" | "loose",
  markedFold: Fold,
): (sought: Iterable<string>) => Array<readonly [number, number]> {
  let plain: Folded | null = null;
  let withMarks: Folded | null = null;
  return (sought) => {
    const keys = [...sought];
    const found: Array<readonly [number, number]> = [];
    const unmarked = keys.filter((key) => !markedIn(how, key));
    const accented = keys.filter((key) => markedIn(how, key));
    if (unmarked.length > 0) {
      plain ??= foldedAs(text, how);
      foundIn(plain, unmarked, found);
    }
    if (accented.length > 0) {
      withMarks ??= foldedAs(text, markedFold);
      foundIn(withMarks, accented, found);
    }
    return merged(found);
  };
}

/**
 * Where `text` shows each of a list of remembered values (`looseKey`), as sorted ranges of `text`: a key with its accents
 * looked for in the text `marked`, any other `loosened`. Each fold of `text` is worked out once, for every list.
 */
export function looseRangesOf(
  text: string,
): (sought: Iterable<string>) => Array<readonly [number, number]> {
  return rangesBy(text, "loose", "marked");
}

/** Where `text` shows each of a list of field values (`exactKey`), as `looseRangesOf` does, as it is spaced and cased. */
export function exactRangesOf(
  text: string,
): (sought: Iterable<string>) => Array<readonly [number, number]> {
  return rangesBy(text, "exact", "exactMarked");
}
