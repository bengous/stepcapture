# Verifying a change with the bench

Read this before checking another agent's change, or your own before you hand it over. The bench (`bench/`, `bun run bench`) records fixed scenarios with main's build and the branch's and says what differs; what it already proves is not done again by hand. The time goes to what it cannot judge.

## How much to verify

Scale the work to what the change can break, read from its diff:

| The change touches | Run | Then judge by hand |
|---|---|---|
| Docs, comments, rules only | nothing; CI runs the check | each sentence against the code it describes |
| The popup, the settings, the export's files | CI's check, `compare --only traps --mask off` | the popup or file as a tester sees it (the e2e check's screenshots) |
| What a step says: `src/element/**`, `src/xpath/**`, `src/recorder/**` | `compare` (traps), then `compare --only sites` | each `DIFF` line: better, worse, or noise |
| Masking or covers: `src/mask/**`, `src/screenshots/**`, frames | `compare` (traps and sites), `mutate` on each protection the PR adds | the attack around the fix (below), the images a finding points to |
| The manifest, permissions, the export format, the network | all of the above, `dist/manifest.json` against main's | stop: it goes to Augustin, as `AGENTS.md` says |

## The commands

- `bun run bench compare` builds `origin/main` (`--base REF`) and the working tree (`--head REF` for a pushed branch), records each trap page masked and not, base twice where a page can vary, and prints one line per scenario: `ok` (same once times, ports and versions are blanked), `diff` (text or locators differ: read it), `FIND` (something to answer for). About 7 minutes for the 8 traps in a cloud session, 3 recordings at a time (6 min 42 s measured, 40 recordings); `--only frames --mask on` takes under a minute. A PR's branch: `git fetch origin BRANCH`, then `--head origin/BRANCH`. `--only sites` records the third-party pages (`bench/sites.ts`), slower and noisier; `--only echo,frames` a few; `--reuse` reads an earlier run's folder again after you changed a scenario's secrets.
- What a `FIND` line means: `LEAK` a secret the branch shows more than main, `LESS-COVERED` grey covers main drew that the branch does not, far from any other cover (the pixels tinted red in `lost-step-NN.png` say where), `OVER-MASKED` a text the scenario says must stay readable is gone, `SHORT` the recording stopped before its last steps (#49), `WORSE-LOCATOR` the first XPath of an `act` no longer leads a replay to what was clicked (`xpaths.txt`), `FAILED` a recording did not finish. `fixed` and `more covered` are the change's effects, to match against what it claims.
- `bun run bench leaks` records the traps masked with one build and checks each against its own list of secrets, without main: the quick absolute question, and what `mutate` runs as `trap:<id>`. On main it passes; a `known` line is a limit the README declares.
- `bun run bench mutate` removes a protection and says which check sees it: `--file F --from TEXT --to TEXT --check unit:src/mask --check e2e:typing --check bench:unicode`, or a file of mutations (`bench/mutations/example.ts`). It rebuilds `dist/` for each one and restores the file whatever happens. A `GREEN` mutation is a protection nothing tests: tell the author, or open an issue if the PR is otherwise sound.
- `bun run bench list` says what each scenario catches and which e2e check already holds part of it; `bun run bench serve` serves the trap pages to look at one.

## What the bench does not judge

- The new behaviour itself: the author's e2e check holds it, and step 1 of `SKILL.md` asks that it goes red without the change. Run that check once, and `mutate` its lines.
- The attack around the fix. A leak fixed in one form is often open in the next (an option that is a number, then a number in an `id`; a frame, then a frame in a frame). Write the next case as a trap (below), run `compare --only <id>`: the case stays in the bench for every later change.
- Images beyond covers: a value drawn in a canvas, a capture taken at the wrong moment. Open the screenshots a `diff` or a new step points to.
- The shortcuts and native typing (`bun run verify:live`), the user's Brave, a site not in `bench/sites.ts`.

## Evidence

Copy `report.md` and the folders of the scenarios with a finding to `/mnt/project-files/verif-<PR>/`, not the builds or the clean ones. The report names the commits compared. A finding you judged harmless gets one line of why next to it.

## A new trap

A leak found by hand becomes a case of the bench in the same PR as its fix, or in its issue, so that the next verifier does not have to find it again:

1. Add it to the page of its subject in `bench/traps/` (or a new page, listed in `bench/traps/index.ts`). Each value typed is unique and long enough to be masked (4 characters or more), so that a leak names its field.
2. List what must not show in `secrets`, what the README allows to show in `known` with the reason and its issue, what must stay readable in `visible`.
3. `bun run bench leaks --only <id>` on main must say `ok` unless main has the leak; then `compare --base <commit before the fix> --head <fix>` must show it as `LEAK` or `LESS-COVERED` before and `fixed` after.

`.claude/rules/bench.md` holds what a trap page must keep.

## The author's checklist

Today's refusals came from these, every time: do them before handing over.

- Attack around your fix: the same leak in the forms next to it (the value as a number, in an attribute, in a frame, in a shadow root, in another script, longer than 6,000 characters), as a trap.
- Show each protection's mutation going red: `bun run bench mutate` with the check that holds it. A protection only another one covers is untested.
- Run `bun run bench compare` and answer each `diff` and `FIND` line in the PR: what the change meant, and what it did not.
- Correct what the change makes false in the README's Data and Limits, and add the limit you measured.
