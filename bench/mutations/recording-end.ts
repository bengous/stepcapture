// Mutations of the end of a recording, each with the checks that must see it:
// `bun run bench mutate bench/mutations/recording-end.ts`.
import type { Mutation } from "../mutate.ts";

const END = "e2e:recording-end";

export const mutations: readonly Mutation[] = [
  {
    name: "the recording ended without the field still typed in written first",
    file: "src/worker/background.ts",
    from: "  if (before?.recording === true) {\n    await settleTyping(before.tabId);\n  }",
    to: "  void settleTyping;",
    checks: [END],
  },
  {
    name: "a field typed in kept by the page from one recording to the next",
    file: "src/recorder/content.ts",
    from: "  }\n  typing = null;\n  keyChoices.forget();",
    to: "  }\n  keyChoices.forget();",
    checks: [END],
  },
  {
    name: "the text of a field typed in left for the browser's change to write in the next recording",
    file: "src/recorder/content.ts",
    from: "  if (typing !== null) {\n    lastFill = { element: typing, value: typedValueOf(typing) };\n  }\n",
    to: "",
    checks: [END],
  },
  {
    name: "a select a key opened kept by the page from one recording to the next",
    file: "src/recorder/content.ts",
    from: "  typing = null;\n  keyChoices.forget();",
    to: "  typing = null;",
    checks: [END],
  },
];
