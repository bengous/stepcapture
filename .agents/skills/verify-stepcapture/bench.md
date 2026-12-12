# Verifying a change with the bench

Read this to prove your own change before you hand it over, or to re-test another agent's. The bench (`bench/`, `bun run bench`) records fixed scenarios with main's build and the branch's and says what differs; what it already proves is not done again by hand. The time goes to what it cannot judge.

## What to run

The CI runs `check:fast`, the build, the headless flow and `verify:live` on every pull request: read its status on the head rather than run them again. It does not run the bench, the third-party pages or a browser other than Playwright's Chromium: that is what the bench adds. By the depth of `SKILL.md`, read from the diff:

| The change touches | Run | Then judge by hand |
|---|---|---|
| Docs and tooling, the build unchanged | nothing: the CI's status on the head | nothing more |
| The popup, the settings, the export's files | `compare --only traps --mask off` | the popup or file as a tester sees it (the e2e check's screenshots) |
| What a step says: `src/element/**`, `src/xpath/**`, `src/recorder/**` | `compare` (traps), then `compare --only sites` | each `DIFF` line: better, worse, or noise |
| Masking or covers: `src/mask/**`, `src/screenshots/**`, frames | `compare` (traps and sites), `mutate` on each protection the PR adds | the attack around the fix (below), the images a finding points to |
| The manifest, permissions, the export format, the network | all of the above, `dist/manifest.json` against main's | then stop for the user's arbitration (`SKILL.md`) |

## The commands

- `bun run bench compare` builds `origin/main` (`--base REF`) and the working tree (`--head REF` for a pushed branch), records each trap page masked and not, base twice where a page can vary, and prints one line per scenario: `ok` (same once times, ports and versions are blanked), `diff` (text or locators differ: read it), `FIND` (something to answer for). A PR's branch: `git fetch origin BRANCH`, then `--head origin/BRANCH`; a commit no branch holds any more (an earlier round of a PR): `git fetch origin pull/N/head`, then `--head SHA`. It exits 1 when there is a `FIND`, 0 otherwise. Both builds are recorded with the checkout's own harness (`e2e/site.ts`, `e2e/kit.ts`): run it from main, or from a branch that holds main's `e2e/kit.ts`. An older branch's kit opens the popup without taking the side panel off the toolbar icon, and each recording of a build that shows the side panel says `FAILED … Extension does not have a popup on the active tab`; main's kit records builds from both sides of that change. `--only sites` records the third-party pages (`bench/sites.ts`), slower and noisier; `--only echo,frames` a few; `--reuse` reads an earlier run's folder again after you changed a scenario's secrets.
- What a `FIND` line means: `LEAK` a secret the branch shows more than main, `LESS-COVERED` grey covers main drew that the branch does not, far from any other cover (the pixels tinted red in `lost-step-NN.png` say where), `OVER-MASKED` a text the scenario says must stay readable is gone, `SHORT` the recording stopped before its last steps, `WORSE-LOCATOR` the first XPath of an `act` no longer leads a replay to what was clicked (`xpaths.txt`), `FAILED` a recording did not finish. `fixed` and `more covered` are the change's effects, to match against what it claims; `more covered` also comes up with main against main where the layout shifts a cover between two runs, so open its image before counting it.
- `bun run bench leaks` records the traps masked with one build and checks each against its own list of secrets, without main: the quick absolute question, and what `mutate` runs as `trap:<id>`. On main it passes; a `known` line is a limit `docs/masking.md` or `docs/limits.md` declares. It exits 1 when a scenario fails.
- `bun run bench mutate` removes a protection and says which check sees it: `--file F --from TEXT --to TEXT --check unit:src/mask --check e2e:typing --check bench:unicode`, or a file of mutations (`bench/mutations/example.ts`). It makes each one in a copy of the checkout under the system's temporary folder and rebuilds that copy's `dist/`: the checkout's source and `dist/` are never mutated, so a Ctrl+C or a killed run leaves nothing broken behind. A check runs in the copy: `unit:<path>` is `bun test`, `e2e:<name>` is `bun run test:e2e <name>` (names joined by commas), `trap:<id>` and `bench:<id>` a scenario, `cmd:<command>` any command (`cmd:bun run check:fast`). Pick `trap:<id>` for a protection of the text: the scenario recorded with the mutant alone and judged against its secrets; `bench:<id>` for one of covers or locators: recorded with the mutant and with the unbroken build and compared, images included, which is slower. It tries none until every mutation still applies, then runs each check once on the unbroken copy: only a check green there and red with the mutant shows the protection (`RED`). A `GREEN` mutation is a protection nothing tests: tell the author, or open an issue if the PR is otherwise sound. `UNBUILT` (the mutant's `dist/` does not build) and `NO WITNESS` (every check it names was red before) show nothing either: change the mutation or its check. It exits 0 when every mutation is `RED`, 1 otherwise, 2 when the command line names none (it then prints how to name one).
- No bench command writes to the checkout: the working tree is built in a copy, each recording has its own profile, port and download folder. `bun run check` can run beside it; they share the machine's processors, so each takes longer.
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

1. Add it to the page of its subject in `bench/traps/` (or a new page, listed in `bench/traps/index.ts`). Each value typed is unique and long enough to be masked (`REPEAT_FLOOR` characters or more), so that a leak names its field.
2. List what must not show in `secrets`, what the docs allow to show in `known` with their reason, what must stay readable in `visible`.
3. `bun run bench leaks --only <id>` on main must say `ok` unless main has the leak; then `compare --base <commit before the fix> --head <fix>` must show it as `LEAK` or `LESS-COVERED` before and `fixed` after.

`.claude/rules/bench.md` holds what a trap page must keep.

## The author's part

What the author runs before handing a change over, and the proof sheet they leave: [author.md](author.md). What a change can break, by a trigger read from its diff: [checklist.md](checklist.md).
