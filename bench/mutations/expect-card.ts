// Mutations of the card that asks an expected result, each with the checks that must see it:
// `bun run bench mutate bench/mutations/expect-card.ts`.
import type { Mutation } from "../mutate.ts";

const FILE = "src/recorder/expect-card.ts";
const CARD = "e2e:expect-card";
const PAGE = "e2e:expect-card-page";

export const mutations: readonly Mutation[] = [
  {
    name: "the card acts on the events a page's script makes",
    file: "src/recorder/in-page.ts",
    from: "if (event.isTrusted) {",
    to: "if (true) {",
    checks: [PAGE],
  },
  {
    name: "the card opens as a dialog that leaves the page live, not a modal one",
    file: FILE,
    from: '  } else {\n    layer.removeAttribute("popover");\n    layer.showModal();',
    to: '  } else {\n    layer.removeAttribute("popover");\n    layer.show();',
    checks: [PAGE],
  },
  {
    name: "the card opens as a modal over the page's open menu, which closes",
    file: FILE,
    from: 'if (menuOpen && document.querySelector(":modal") === null) {',
    to: "if (false) {",
    checks: [PAGE],
  },
  {
    name: "the card stays under a modal the page opens after it",
    file: FILE,
    from: "function raise(): void {\n",
    to: "function raise(): void {\n  return;\n",
    checks: [PAGE],
  },
  {
    name: "the card does not take the keyboard back from the page",
    file: FILE,
    from: "    raise();\n    field.focus();",
    to: "    raise();",
    checks: [PAGE],
  },
  {
    name: "a key outside the card reaches the page while it is open",
    file: FILE,
    from: "  event.stopImmediatePropagation();\n  takeBack();",
    to: "  takeBack();",
    checks: [PAGE],
  },
  {
    name: "the card stays open, looking alive, once the page keeps the keyboard",
    file: FILE,
    from: "  if (!hasKeyboard()) {\n    cancelCard();",
    to: "  if (false) {\n    cancelCard();",
    checks: [PAGE],
  },
  {
    name: "Enter during an input method's composition adds the note",
    file: FILE,
    from: 'event.key === "Enter" && !event.isComposing',
    to: 'event.key === "Enter"',
    checks: [PAGE],
  },
  {
    name: "Tab leaves the card for the page",
    file: FILE,
    from: "    turn(event.shiftKey);",
    to: "",
    checks: [PAGE],
  },
  {
    name: "the second click of a double click on the element cancels the card",
    file: FILE,
    from: "performance.now() - openedAt > OPENING_MS",
    to: "true",
    checks: [CARD],
  },
  {
    name: "a navigation leaves the card open",
    file: FILE,
    from: '  navigation.addEventListener("navigate", cancelCard);',
    to: "",
    checks: [PAGE],
  },
  {
    name: "the card stays where it opened as the page scrolls",
    file: FILE,
    from: "    addEventListener(type, place, { capture: true, passive: true });",
    to: "",
    checks: [PAGE],
  },
  {
    name: "the step is sent before the page is drawn without the card",
    file: FILE,
    from: "  void afterPaint().then(() => {\n    answered(note);\n  });",
    to: "  answered(note);",
    checks: [PAGE],
  },
];
