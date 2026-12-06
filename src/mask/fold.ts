// How a value the tester typed or chose and the page's text are compared, so that two texts that look the same, or
// differ only by their accents, compare equal: the text export (`withoutRepeats` in `src/mask/mask.ts`) and the screenshots'
// net (`src/screenshots/repeats.ts`) look for each value, folded (`exactKey`, `looseKey`), in the page's text folded the same way
// (`folded`, `loosened`), then mask or cover that part of the text as the page wrote it (`rangesOf`). A value is looked
// for as a string, not as a regular expression: Chromium refuses a pattern of a few thousand words (a long text typed
// in an editor, remembered whole) with a stack overflow, which dropped every later step.

// What a value and the page's text are compared as (`folded`): without the characters that draw nothing (an editor's
// fillers U+200B, CKEditor's U+2060, U+FEFF, joiners, marks of direction), each character in its compatibility
// decomposition (NFKD: a full-width letter, a ligature, a non-breaking space, a superscript digit) without the accents
// that combine with a letter (as NFD writes `é`, or as a title in capitals leaves it out) and the optional vowel points of
// Hebrew and Arabic. Two texts that look the same, or differ only by those, then compare equal: a value typed with `é` as
// one character is found where the page writes it as `e` and a combining accent, or as `E` alone. Only those marks: in
// Devanagari, Thai, Lao and the like a combining mark is a vowel or a virama, a letter of the word (`दिल्ली` without
// them is three letters), and Japanese voicing marks tell `カ` from `ガ`.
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

/** Whether the fold drops `char`, one code point (`folded`). */
function droppedInFold(char: string): boolean {
  const point = char.codePointAt(0) ?? 0;
  return INVISIBLE.test(char) || DROPPED_MARKS.some(([low, high]) => point >= low && point <= high);
}
const NOT_ASCII = /[^\0-\u007F]/gu;
const ASCII_ONLY = /^[\0-\u007F]*$/u;
const SPACES = /\s+/gu;
// Spacing that `loosened` does not keep as it is: a run of spaces, or a space other than U+0020.
const UNEVEN_SPACING = /[^\S ]| {2}/u;
// Each character's fold, as it is worked out once per page: `normalize` on a whole long text is slower.
const foldedChars = new Map<string, string>();

function foldedChar(char: string): string {
  let fold = foldedChars.get(char);
  if (fold === undefined) {
    fold = Array.from(char.normalize("NFKD"))
      .filter((one) => !droppedInFold(one))
      .join("");
    foldedChars.set(char, fold);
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

/** `text` folded as values are compared (`droppedInFold`), with the way back to it. */
export function folded(text: string): Folded {
  if (ASCII_ONLY.test(text)) {
    return { text, starts: null, ends: null };
  }
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let last = 0;
  const kept = (from: number, to: number): void => {
    parts.push(text.slice(from, to));
    for (let index = from; index < to; index += 1) {
      starts.push(index);
      ends.push(index + 1);
    }
  };
  for (const match of text.matchAll(NOT_ASCII)) {
    const char = match[0];
    kept(last, match.index);
    last = match.index + char.length;
    const fold = foldedChar(char);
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

// Lower case keeps a folded text's length (checked over every code point); the final sigma is a sigma.
const lowered = (text: string): string => text.toLowerCase().replaceAll("ς", "σ");

/** `text` folded (`folded`), each run of spaces one space and in lower case: a value whatever its case and spacing. */
export function loosened(text: string): Folded {
  const fold = folded(text);
  if (!UNEVEN_SPACING.test(fold.text)) {
    return { ...fold, text: lowered(fold.text) };
  }
  const startOf = (index: number): number => fold.starts?.[index] ?? index;
  const endOf = (index: number): number => fold.ends?.[index] ?? index + 1;
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let last = 0;
  const kept = (from: number, to: number): void => {
    parts.push(fold.text.slice(from, to));
    for (let index = from; index < to; index += 1) {
      starts.push(startOf(index));
      ends.push(endOf(index));
    }
  };
  for (const match of fold.text.matchAll(SPACES)) {
    kept(last, match.index);
    last = match.index + match[0].length;
    parts.push(" ");
    starts.push(startOf(match.index));
    ends.push(endOf(last - 1));
  }
  kept(last, fold.text.length);
  return { text: lowered(parts.join("")), starts, ends };
}

/** `value` as it is looked for where the page shows it as it is spaced and cased (`folded`). */
export function exactKey(value: string): string {
  return folded(value).text;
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

/** `value` as it is looked for whatever its case and spacing (`loosened`), without the spaces around it. */
export function looseKey(value: string): string {
  return loosened(value).text.trim();
}

/**
 * Where any of `sought` (keys, `exactKey` or `looseKey`) shows in the folded text, as sorted ranges of the text it was
 * folded from; ranges that overlap make one, so that two values sharing a part are masked as one.
 */
export function rangesOf(fold: Folded, sought: Iterable<string>): Array<readonly [number, number]> {
  const found: Array<readonly [number, number]> = [];
  for (const key of sought) {
    if (key === "") {
      continue;
    }
    for (let at = fold.text.indexOf(key); at !== -1; at = fold.text.indexOf(key, at + key.length)) {
      found.push([fold.starts?.[at] ?? at, fold.ends?.[at + key.length - 1] ?? at + key.length]);
    }
  }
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
