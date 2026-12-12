// Mutations of what arrives late, each with the checks that must see it: a step, an end, a warning or a view that
// began in one recording and arrives in the next, and a view that arrives while a widget button is held down.
// `bun run bench mutate bench/mutations/late-answers.ts`.
import type { Mutation } from "../mutation.ts";

const LATE = "e2e:late-answers";

export const mutations: readonly Mutation[] = [
  {
    name: "a step of a period ended since stored in the next recording",
    file: "src/worker/background.ts",
    from: "session === null || !session.recording || now !== run",
    to: "session === null || !session.recording",
    checks: [LATE],
  },
  {
    name: "a late end ends the recording started since",
    file: "src/worker/background.ts",
    from: "if (!current.recording || run !== asked.run) {",
    to: "if (!current.recording) {",
    checks: [LATE],
  },
  {
    name: "a resume keeps the period it resumes, which a late end then ends",
    file: "src/worker/background.ts",
    from: "run: await saveNewRun(next) };",
    to: "run: await save(next).then(async () => (await loadRun()).run) };",
    checks: [LATE],
  },
  {
    name: "a lost step's warning written whichever recording is stored",
    file: "src/worker/step-lost.ts",
    from: "if ((await load().catch(() => null))?.startedAt !== of.startedAt) {",
    to: "if (false) {",
    checks: [LATE],
  },
  {
    name: "a lost step's warning written outside the write lock",
    file: "src/worker/step-lost.ts",
    from: "    await serial(async () => {\n      if ((await load()",
    to: "    await ((task: () => Promise<void>) => task())(async () => {\n      if ((await load()",
    checks: [LATE],
  },
  {
    name: "a page takes a late answer to its question over the state heard since",
    file: "src/recorder/content.ts",
    from: "    if (stated) {\n      return;\n    }\n",
    to: "",
    checks: [LATE],
  },
  {
    name: "the widget sent an older view after a newer one",
    file: "src/worker/widget.ts",
    from: "  if (mine !== pushes) {\n    return;\n  }\n",
    to: "",
    checks: [LATE],
  },
  {
    name: "a view arriving while a widget button is held down draws it again, and its click is lost",
    file: "src/widget/widget.ts",
    from: "  if (held) {\n    if (!drawAfterPress) {",
    to: "  if (false) {\n    if (!drawAfterPress) {",
    checks: ["e2e:widget"],
  },
  {
    name: "a view held while the widget is pressed waits for a release that never comes",
    file: "src/widget/widget.ts",
    from: "    if (!drawAfterPress) {\n      pressWait = setTimeout(released, PRESS_DRAW_WAIT_MS);\n    }\n",
    to: "",
    checks: ["e2e:widget"],
  },
  {
    name: "the wait for a release starts again with each view, which a stream of views pushes back forever",
    file: "src/widget/widget.ts",
    from: "    if (!drawAfterPress) {\n      pressWait = setTimeout(released, PRESS_DRAW_WAIT_MS);\n    }\n",
    to: "    clearTimeout(pressWait);\n    pressWait = setTimeout(released, PRESS_DRAW_WAIT_MS);\n",
    checks: ["e2e:widget"],
  },
  {
    name: "a widget shown again in the middle of a press waits for a release it will not hear",
    file: "src/widget/widget.ts",
    from: "    // A press on a widget taken off the page ended unheard.\n    held = false;\n",
    to: "",
    checks: ["e2e:widget"],
  },
];
