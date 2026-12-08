// The protections of the screenshots' covers for frames drawn at another size (#62) or turned and mirrored (#95), for
// frames scrolled or nested in a scaled frame (#65), and against a view transition's old view (#60): `bun run bench mutate
// bench/mutations/screenshots.ts`. Each must turn its check red.
import type { Mutation } from "../mutate.ts";

export const mutations: readonly Mutation[] = [
  {
    name: "a frame drawn at another size covered at its document's size (#62)",
    file: "src/screenshots/fields.ts",
    from: "? moved(unclippedPart(frame, view), offset)",
    to: "? moved(contentBox(frame, view), offset)",
    checks: ["e2e:shot-mask"],
  },
  {
    name: "a frame's place not measured where it stood before its list scrolled",
    file: "src/screenshots/fields.ts",
    from: "const rect = atPastScrollOf(frame);",
    to: "const rect = frame.getBoundingClientRect();",
    checks: ["e2e:shot-mask"],
  },
  {
    name: "a scaled frame showing a value not covered at its places before a box scrolled (#65)",
    file: "src/screenshots/fields-report.ts",
    from: "...then.places.flatMap((place) => repeatsIn(place, sought)),\n          ...wholesShowing(then, sought),",
    to: "...then.places.flatMap((place) => repeatsIn(place, sought)),",
    checks: ["e2e:shot-mask"],
  },
  {
    name: "the values of a frame inside a scaled frame not sought in the page around it (#65)",
    file: "src/screenshots/fields.ts",
    from: "for (const [value, secret] of within.values) {",
    to: "for (const [value, secret] of new Map<string, boolean>()) {",
    checks: ["e2e:shot-mask"],
  },
  {
    name: "a view transition not reported (#60)",
    file: "src/screenshots/fields-report.ts",
    from: "transition: transitionWithin(globalThis.window, 0)",
    to: "transition: false",
    checks: ["e2e:shot-route"],
  },
  {
    name: "a view transition in a frame of the page's origin not reported (#60)",
    file: "src/screenshots/fields-report.ts",
    from: "if (frame !== undefined && transitionWithin(frame, depth + 1)) {",
    to: "if (frame !== undefined && depth < 0) {",
    checks: ["e2e:shot-route"],
  },
  {
    name: "a capture during a view transition kept as it is (#60)",
    file: "src/screenshots/shots.ts",
    from: "if (!inTransition(await taken.measured.catch(() => []))) {",
    to: "if (taken.png !== '' || !inTransition(await taken.measured.catch(() => []))) {",
    checks: ["e2e:shot-route"],
  },
  {
    name: "a view transition in a frame of another origin not heard while it runs (#60)",
    file: "src/recorder/content.ts",
    from: "if (inViewTransition()) {",
    to: "if (inViewTransition() && globalThis.window === globalThis.top) {",
    checks: ["e2e:shot-route"],
  },
  {
    name: "a capture taken again after the page went to another address kept (#60)",
    file: "src/screenshots/shots.ts",
    from: "(await moved) !== (await address)",
    to: "(await moved) === '' && (await address) === ''",
    checks: ["e2e:shot-route"],
  },
  {
    name: "a view transition not waited for: its capture dropped at once (#60)",
    file: "src/screenshots/shots.ts",
    from: "const TRANSITION_WAIT_MS = 3000;",
    to: "const TRANSITION_WAIT_MS = 0;",
    checks: ["e2e:shot-route"],
  },
  {
    name: "a frame turned or mirrored at its size not told from its style (#95)",
    file: "src/screenshots/transformed.ts",
    from: "    if (turnsStyle(view.getComputedStyle(element))) {",
    to: "    if (element === null && turnsStyle(view.getComputedStyle(frame))) {",
    checks: ["unit:src/screenshots", "cmd:bun e2e/shot-mask.e2e.ts turned"],
  },
  {
    name: "the elements around a frame not read past its parent: its shadow root's host (#95)",
    file: "src/screenshots/transformed.ts",
    from: "  const root = element.getRootNode();",
    to: "  const root = element.ownerDocument;",
    checks: ["cmd:bun e2e/shot-mask.e2e.ts turned"],
  },
  {
    name: "the elements around a slotted frame read in the page's tree, not where its slot draws it (#95)",
    file: "src/screenshots/transformed.ts",
    from: "  if (element.assignedSlot !== null) {",
    to: "  if (element.assignedSlot === undefined) {",
    checks: ["cmd:bun e2e/shot-mask.e2e.ts turned"],
  },
  {
    name: "the rotate property, which transform does not show, not read (#95)",
    file: "src/screenshots/transformed.ts",
    from: 'const rotate = style.getPropertyValue("rotate").trim();',
    to: 'const rotate = "none";',
    checks: ["unit:src/screenshots", "cmd:bun e2e/shot-mask.e2e.ts turned"],
  },
  {
    name: "a report of another origin placed in a turned frame box of its size (#95)",
    file: "src/screenshots/covers.ts",
    from: "const inside = transformed\n        ? []\n        :",
    to: "const inside = transformed\n        ? others.filter((report) => report !== top && fits(report, frame.box))\n        :",
    checks: ["unit:src/screenshots", "cmd:bun e2e/shot-mask.e2e.ts turned"],
  },
  {
    name: "without the mask, a turned frame box not covered for a password elsewhere (#95)",
    file: "src/screenshots/covers.ts",
    from: "(transformed && anyShown)",
    to: "(transformed && !anyShown && maskValues)",
    checks: ["unit:src/screenshots"],
  },
];
