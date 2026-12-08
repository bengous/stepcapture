// The order the fold (`src/mask/fold.ts`) writes a run of marks in, whatever the order the page wrote them in.

// Thai's and Lao's nikhahit (niggahita in Lao), the small circle above that their sara am (`ำ`, `ຳ`) is made of with the
// vowel after it (NFKD writes `ำ` as U+0E4D U+0E32), with a tone mark of the script: the tone mark of a syllable in sara
// am stands on its consonant, and a page or a font may write it after the nikhahit (`นํ้า`) as well as before it (`น้ำ`,
// the order a keyboard types). The two look the same, but the nikhahit has no combining class: `normalize` takes it for
// a letter and leaves the order as written.
const NIKHAHIT_TONES: ReadonlyMap<string, string> = new Map([
  ["\u0E4D", "\u0E48"],
  ["\u0ECD", "\u0EC8"],
]);
const NIKHAHIT = /[\u0E4D\u0ECD]/u;

// Whether `normalize` writes two marks in the other order: the first one's combining class is higher.
const swapped = new Map<string, boolean>();

function swaps(first: string, second: string): boolean {
  const pair = `${first}${second}`;
  let swap = swapped.get(pair);
  if (swap === undefined) {
    swap = pair.normalize("NFD") !== pair;
    swapped.set(pair, swap);
  }
  return swap;
}

/** Whether `mark` has no combining class, so that marks are not put in order across it: no mark of a class moves past it. */
function isStill(mark: string): boolean {
  return !swaps("\u0301", mark) && !swaps(mark, "\u0301") && !swaps(mark, "\u0334");
}

/**
 * Whether `first` goes after `second` in a run of marks: by combining class, a nikhahit taken for a mark of a class just
 * above its script's tone marks.
 */
function goesAfter(first: string, second: string): boolean {
  const firstTone = NIKHAHIT_TONES.get(first);
  const secondTone = NIKHAHIT_TONES.get(second);
  if (firstTone !== undefined && secondTone !== undefined) {
    return swaps(firstTone, secondTone);
  }
  if (firstTone !== undefined) {
    return !swaps(second, firstTone);
  }
  if (secondTone !== undefined) {
    return swaps(first, secondTone);
  }
  return swaps(first, second);
}

/**
 * `run`, marks, in canonical order (as `normalize`), a nikhahit put after its script's tone marks (`NIKHAHIT_TONES`) as
 * a mark of a class just above theirs: `นํ้า` and `น้ำ` then compare equal.
 */
export function inMarkOrder(run: string): string {
  if (!NIKHAHIT.test(run)) {
    return run.normalize("NFD");
  }
  const marks = Array.from(run);
  let still = -1;
  for (let at = 0; at < marks.length; at += 1) {
    const mark = marks[at] ?? "";
    if (!NIKHAHIT_TONES.has(mark) && isStill(mark)) {
      still = at;
      continue;
    }
    for (let to = at; to - 1 > still && goesAfter(marks[to - 1] ?? "", marks[to] ?? ""); to -= 1) {
      [marks[to - 1], marks[to]] = [marks[to] ?? "", marks[to - 1] ?? ""];
    }
  }
  return marks.join("");
}
