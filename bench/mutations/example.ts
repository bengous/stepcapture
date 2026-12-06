// Three mutations, the template for a file of one's own: `bun run bench mutate bench/mutations/example.ts`.
// The first two remove a protection a cold verifier proved: a check must turn red. The third is one a verifier found
// no check holds (#68): it stays green until a test covers it.
import type { Mutation } from "../mutate.ts";

export const mutations: readonly Mutation[] = [
  {
    name: "a same-origin frame's remembered values are not read (#38, PR #55)",
    file: "src/screenshots/fields.ts",
    from: "  rememberedIn(inner.defaultView, found.remembered);\n",
    to: "",
    checks: ["e2e:shot-mask", "bench:frames"],
  },
  {
    name: "values compared without their Unicode fold (#50, PR #58)",
    file: "src/mask/fold.ts",
    from: "export function loosened(text: string): Folded {\n  const fold = folded(text);",
    to: "export function loosened(text: string): Folded {\n  const fold: Folded = { text, starts: null, ends: null };",
    checks: ["unit:src/mask", "trap:unicode"],
  },
  {
    name: "a repeat's range not bounded by its text node (#68)",
    file: "src/screenshots/repeats.ts",
    from: "[start - offset, Math.min(end - offset, length)],",
    to: "[start - offset, end - offset],",
    checks: ["unit:src/screenshots", "bench:unicode"],
  },
];
