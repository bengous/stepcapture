// Mutations of what the mask reads around a chosen option, each with the checks that must see it:
// `bun run bench mutate bench/mutations/options.ts`.
import type { Mutation } from "../mutate.ts";

const ELEMENT = "unit:src/element";
const MASK = "unit:src/mask";
const TRAP = "trap:options";

export const mutations: readonly Mutation[] = [
  {
    name: "a class split where `\\s` says, U+FEFF included (#82)",
    file: "src/mask/choice.ts",
    from: "const HTML_SPACES = /[\\t\\n\\f\\r ]+/u;",
    to: "const HTML_SPACES = /\\s+/u;",
    checks: [MASK, TRAP],
  },
  {
    name: "a class naming no option chosen joined again with single spaces (#82)",
    file: "src/mask/choice.ts",
    from: "return names.some((one) => chosenAttributes.has(one))",
    to: "return true",
    checks: [MASK],
  },
  {
    name: "a panel that holds the option's whole list masked as the option's (#67)",
    file: "src/mask/option-list.ts",
    from: "if (option !== undefined && !(current.contains(option) && holdsOtherOption(current, option))) {",
    to: "if (option !== undefined) {",
    checks: [ELEMENT, TRAP],
  },
  {
    name: "a card that holds its option alone read as the page's, not the option's",
    file: "src/mask/option-list.ts",
    from: "if (option !== undefined && !(current.contains(option) && holdsOtherOption(current, option))) {",
    to: "if (option !== undefined && !current.contains(option)) {",
    checks: [ELEMENT],
  },
  {
    name: "the text of a listbox outside its options, a group's heading, not a value (#46)",
    file: "src/mask/mask.ts",
    from: '    roleOf(element) === "listbox" ||\n',
    to: "",
    checks: [ELEMENT, TRAP, "e2e:choice-mask"],
  },
  {
    name: "the attributes and name of a group of options read as the page's (#46)",
    file: "src/mask/choice.ts",
    from: "return list === null ? null : { unit: element, list, group: true };",
    to: "return null;",
    checks: [ELEMENT, TRAP],
  },
  {
    name: "a group's own attributes kept when every option carries them, not every group (#46)",
    file: "src/mask/choice.ts",
    from: "return shownBy(new Set([...sharedIn(list), ...groupsSharedIn(list)]), name, value);",
    to: "return value;",
    checks: [ELEMENT, TRAP],
  },
  {
    name: "a group's heading as the heading a step is under (#46)",
    file: "src/element/describe.ts",
    from: "!(maskValues && valueTextAround(heading) !== null)",
    to: "true",
    checks: [ELEMENT, TRAP],
  },
  {
    name: "a group's heading as the scope of a candidate (#46)",
    file: "src/element/element.ts",
    from: "!(maskValues && valueTextAround(child) !== null),",
    to: "true,",
    checks: [ELEMENT, TRAP],
  },
  {
    name: "the label of a chosen option outside it as a candidate's scope",
    file: "src/element/element.ts",
    from: "const value = maskValues && one !== null && valueTextAround(one) !== null;",
    to: "const value = false;",
    checks: [ELEMENT],
  },
  {
    name: "a group's name in the step's context (#46)",
    file: "src/element/context.ts",
    from: 'return maskValues && name !== "" && listAround(element) !== null ? MASK : name;',
    to: "return name;",
    checks: [ELEMENT, TRAP],
  },
  {
    name: "a list without listbox looked for two levels up only (#68)",
    file: "src/mask/option-list.ts",
    from: "const LOOSE_DEPTH = 6;",
    to: "const LOOSE_DEPTH = 2;",
    checks: [ELEMENT, MASK],
  },
  {
    name: "what an option names outside it not looked for in a larger element's text (#68)",
    file: "src/mask/mask.ts",
    from: 'const VALUE_TEXT = "textarea, [contenteditable], select, [role], [id]";',
    to: 'const VALUE_TEXT = "textarea, [contenteditable], select, [role]";',
    checks: [ELEMENT, MASK],
  },
  {
    name: "an option around the option counted as another of its list (#68)",
    file: "src/mask/option-list.ts",
    from: "(one) => isChoice(one) && !option.contains(one) && !one.contains(option),",
    to: "(one) => isChoice(one) && !option.contains(one),",
    checks: [ELEMENT, MASK],
  },
];
