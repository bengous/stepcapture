import { describe, expect, test } from "bun:test";

import { problems } from "./docs-check.ts";

const RULE = '---\npaths:\n  - "src/mask/**"\n---\n\n# Mask\n';
const AGENTS = "| Rule | Read it before changing |\n|---|---|\n| `masking.md` | the mask |\n";

/** The problems of a tree of `files` (path to text). */
function of(files: Record<string, string>): readonly string[] {
  const tree: Record<string, string> = {
    "AGENTS.md": AGENTS,
    ".claude/rules/masking.md": RULE,
    "src/mask/fold.ts":
      "export const REPEAT_FLOOR = 4;\nexport const PAGE = { noticeBackground: 1 };\n",
    ...files,
  };
  return problems(Object.keys(tree), (path) => tree[path] ?? "");
}

describe("docs-check", () => {
  test("a tree whose docs name what it holds has no problem", () => {
    expect(
      of({
        "docs/a.md":
          "See `src/mask/fold.ts`, `src/mask/*.ts`, `src/mask/`, `REPEAT_FLOOR` in `src/mask/fold.ts`, " +
          "`PAGE.noticeBackground` (`fold.ts`), `e2e/NAME.e2e.ts`, PR #12 and 0.16.0 in the README's docs.",
      }),
    ).toEqual([]);
  });

  test("a path, a pattern or a name in a file that the tree no longer holds is a problem", () => {
    expect(
      of({
        "docs/a.md":
          "`src/mask/gone.ts`, `src/card/*.ts`, `REPEAT_CEILING` apart (`src/mask/fold.ts`), `x` in `none.ts`.",
      }),
    ).toEqual([
      "docs/a.md: `src/mask/gone.ts` does not exist",
      "docs/a.md: `src/card/*.ts` matches no file",
      "docs/a.md: `REPEAT_CEILING` is not in `src/mask/fold.ts`",
      "docs/a.md: `none.ts` does not exist",
    ]);
  });

  test("a rule whose paths match nothing, or that the table does not name, is a problem", () => {
    expect(of({ ".claude/rules/card.md": '---\npaths:\n  - "src/card/**"\n---\n' })).toEqual([
      '.claude/rules/card.md: its paths "src/card/**" match no file',
      "AGENTS.md: the rule `card.md` is not in its table",
    ]);
    expect(of({ "AGENTS.md": `${AGENTS}| \`gone.md\` | nothing |\n` })).toEqual([
      "AGENTS.md: the rule `gone.md` of its table is not under .claude/rules/",
    ]);
  });

  test("an issue number, a version or a duration in the agent instructions is a problem", () => {
    expect(
      of({
        ".claude/rules/masking.md": `${RULE}Fixed in #12, PR 40, on 1.4.4, in 2 min.\n`,
      }),
    ).toEqual([
      ".claude/rules/masking.md:7: `#12` goes stale in agent docs",
      ".claude/rules/masking.md:7: `PR 40` goes stale in agent docs",
      ".claude/rules/masking.md:7: `1.4.4` goes stale in agent docs",
      ".claude/rules/masking.md:7: `2 min` goes stale in agent docs",
    ]);
  });
});
