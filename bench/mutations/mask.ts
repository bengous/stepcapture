// Mutations of the mask's matching that the properties of `src/mask/properties.test.ts` must see:
// `bun run bench mutate bench/mutations/mask.ts`. Each runs the properties, then the other unit tests, to show which
// of them sees it.
import type { Mutation } from "../mutate.ts";

const PROPERTIES = "unit:src/mask/properties.test.ts";
// The other unit tests, without the properties.
const UNITS = "cmd:bun test $(find src scripts -name '*.test.ts' ! -name properties.test.ts)";

export const mutations: readonly Mutation[] = [
  {
    name: "every combining mark dropped by the fold: Devanagari and Thai vowel signs vanish (PR #58, first round)",
    file: "src/mask/fold.ts",
    from: "return INVISIBLE.test(char) || DROPPED_MARKS.some(([low, high]) => point >= low && point <= high);",
    to: "return INVISIBLE.test(char) || /^\\p{M}$/u.test(String.fromCodePoint(point));",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "the floor counted on the folded key, not as typed (PR #58, first round)",
    file: "src/mask/mask.ts",
    from: 'if (key !== "" && typedLength(value) >= REPEAT_FLOOR) {',
    to: 'if (key !== "" && Array.from(key).length >= REPEAT_FLOOR) {',
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "a RegExp built from each value, as before PR #58 (Chromium refuses a long one)",
    file: "src/mask/fold.ts",
    from: "    for (let at = fold.text.indexOf(key); at !== -1; at = fold.text.indexOf(key, at + key.length)) {\n      found.push([fold.starts?.[at] ?? at, fold.ends?.[at + key.length - 1] ?? at + key.length]);",
    to: '    for (const match of fold.text.matchAll(new RegExp(key.replaceAll(/[.*+?^${}()|[\\]\\\\]/gu, "\\\\$&"), "gu"))) {\n      const at = match.index;\n      found.push([fold.starts?.[at] ?? at, fold.ends?.[at + key.length - 1] ?? at + key.length]);',
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "a remembered value compared in its own case",
    file: "src/mask/fold.ts",
    from: 'const lowered = (text: string): string => text.toLowerCase().replaceAll("\u03C2", "\u03C3");',
    to: 'const lowered = (text: string): string => text.replaceAll("\u03C2", "\u03C3");',
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "the final sigma not folded to a sigma",
    file: "src/mask/fold.ts",
    from: 'const lowered = (text: string): string => text.toLowerCase().replaceAll("\u03C2", "\u03C3");',
    to: "const lowered = (text: string): string => text.toLowerCase();",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "the characters that draw nothing kept by the fold",
    file: "src/mask/fold.ts",
    from: "return INVISIBLE.test(char) || DROPPED_MARKS.some(",
    to: "return DROPPED_MARKS.some(",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "runs of spaces not made one",
    file: "src/mask/fold.ts",
    from: "if (!UNEVEN_SPACING.test(fold.text)) {",
    to: "if (!UNEVEN_SPACING.test(fold.text) || fold.text.length > 0) {",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "a dropped mark not attached to the character before it (#68)",
    file: "src/mask/fold.ts",
    from: "        ends[ends.length - 1] = last;\n",
    to: "",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "a match's range one character short",
    file: "src/mask/fold.ts",
    from: "fold.ends?.[at + key.length - 1] ?? at + key.length]);",
    to: "fold.ends?.[at + key.length - 2] ?? at + key.length - 1]);",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "ranges that overlap not merged",
    file: "src/mask/fold.ts",
    from: "if (previous !== undefined && start < previous[1]) {",
    to: "if (previous !== undefined && start < previous[0]) {",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "with the mask option, only the passwords hidden",
    file: "src/mask/mask.ts",
    from: '.filter(([, password]) => hiding === "all" || password)',
    to: ".filter(([, password]) => password)",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "a value split across elements of the DOM block left as it is",
    file: "src/mask/mask.ts",
    from: "if (showsRepeat(element.textContent)) {",
    to: 'if (element.textContent === "") {',
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "an attribute's remembered values not masked",
    file: "src/mask/choice.ts",
    from: "return withoutRepeats(withoutChosen(name, shown));",
    to: "return withoutChosen(name, shown);",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "the screenshots' net looks for a field's value unfolded (#68)",
    file: "src/screenshots/repeats.ts",
    from: "exact: bySecret(values, exactKey, MIN_REPEAT),",
    to: "exact: bySecret(values, (value) => value, MIN_REPEAT),",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "the floor raised from 4 to 5 characters",
    file: "src/mask/mask.ts",
    from: "export const REPEAT_FLOOR = 4;",
    to: "export const REPEAT_FLOOR = 5;",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "a value found once only in a text that repeats it",
    file: "src/mask/fold.ts",
    from: "at = fold.text.indexOf(key, at + key.length)",
    to: "at = -1",
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "a password field's echoes not masked without the mask option",
    file: "src/mask/choice.ts",
    from: 'if (isEcho(name) && (secret || (maskValues && (name !== "value" || typedValue)))) {',
    to: 'if (isEcho(name) && maskValues && (name !== "value" || typedValue)) {',
    checks: [PROPERTIES, UNITS],
  },
  {
    name: "without the mask option, an attribute's remembered password left as it is",
    file: "src/mask/choice.ts",
    from: "      return withoutRepeats(value);",
    to: "      return value;",
    checks: [PROPERTIES, UNITS],
  },
];
