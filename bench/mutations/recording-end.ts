// Mutations of the end of a recording, each with the checks that must see it:
// `bun run bench mutate bench/mutations/recording-end.ts`.
import type { Mutation } from "../mutation.ts";

const END = "e2e:recording-end";

export const mutations: readonly Mutation[] = [
  {
    name: "the recording ended without the field still typed in written first",
    file: "src/worker/background.ts",
    from: "  await settleTyping(asked.session);\n",
    to: "",
    checks: [END],
  },
  {
    name: "the end of a recording writes a field that holds the text it had as it took the focus",
    file: "src/recorder/content.ts",
    from: "if (!recording || typing === null || !changedSinceFocus(typing)) {",
    to: "if (!recording || typing === null) {",
    checks: [END],
  },
  {
    name: "typing outside a recording left for the next one's change to write",
    file: "src/recorder/content.ts",
    from: "    written(field);\n  }\n}",
    to: "  }\n}",
    checks: [END],
  },
  {
    name: "the end of a recording does not wait for the page's step",
    file: "src/worker/run-command.ts",
    from: "timer = setTimeout(resolve, SETTLE_WAIT_MS);",
    to: "resolve(undefined);",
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
    from: "  if (typing !== null) {\n    written(typing);\n  }\n",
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
