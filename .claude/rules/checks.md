---
paths:
  - "oxlint.config.ts"
  - "knip.json"
  - "package.json"
  - "tsconfig*.json"
  - "scripts/docs-check.ts"
  - "scripts/docs-check.test.ts"
  - "scripts/duplication.ts"
  - "scripts/duplication.test.ts"
  - "IMPOSSIBLE.md"
---

# The checks of `check:fast` beyond types and tests

What each one refuses, so that slop is refused before a person reads it:

| Check | Refuses |
|---|---|
| `oxlint` | the categories correctness, suspicious and pedantic; `any`, a non-null assertion `!`, an import cycle, a function of the runtime over the complexity budget, a file over `max-lines`; outside the tests, an empty function (a `.catch(() => {})`) that does not say why inside its braces |
| `oxlint --type-aware` (`oxlint-tsgolint`) | on the runtime: a promise left unawaited, an `await` of a non-promise, an `any` that spreads through a call, an access or a return |
| `knip` | a file nothing imports, an export nothing imports, a dependency nothing uses |
| `scripts/duplication.ts` | a run of `WINDOW` lines written at two places, beyond the count of copied lines its `BUDGETS` allow: one budget for `e2e/`, one for `src/`, `scripts/` and `bench/`. Imports, comments, closing punctuation and a word alone on its line are not compared; `--list` prints every copy |
| `scripts/docs-check.ts` | a path a doc writes in backquotes that the tree no longer holds, a name said to be in a file that the file no longer writes, a link or an image of a doc's prose that reaches no tracked file or names no heading of the doc it reaches (an example in a code span or a fenced block is not read as one), a rule whose `paths` match nothing or that AGENTS.md's table omits, an issue number, a version or a duration in the agent instructions |
| `scripts/build.ts` | a `content.js` that holds a module of `node_modules/` or `src/zod.ts` |

- A budget is today's worst, not a goal: `complexity` in `oxlint.config.ts`, `max-lines` and `BUDGETS` in `scripts/duplication.ts` may go down, never up. A refinement that brings the worst function under it, or folds a copy into a shared helper, lowers the number in the same change.
- A rule turned off says why beside it, in `oxlint.config.ts`. An exception to a rule is one line, `oxlint-disable-next-line RULE -- why`, never a rule turned off for a file to let one finding through.
- The rules that read types run on `src/` without its tests (`lint` in `package.json`): oxlint finds a `tsconfig.json` beside the files, and only `tsconfig.json`, which holds the runtime alone; on the tests and the tools, which `tsconfig.tools.json` types, those rules read `any` everywhere and report what is not there.
- `knip.json` lists the entry points: the extension's (`ENTRY_FOLDERS` in `scripts/build.ts`), the scripts, the e2e files, and the bench's files run by path. A new file run by path joins `entry`; an export kept for nothing is removed, never added to an ignore list.
- A finding of `docs-check` is fixed in the doc, unless the doc is right and the code drifted. A path to fill in (`NAME`, `<folder>`) is skipped; `release-notes.d/` is empty between releases.
- The cost: `check:fast` keeps the time of its unit tests; each of these checks runs in seconds.
