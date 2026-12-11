# Refining code that is on main

Read this before a refinement pass: code already merged is made simpler while everything it does stays. A pass follows a feature's merge, or takes a candidate from the issues (a `SIMPLIFY` or `PRE-EXISTING` finding of a review, a budget to lower, a duplicate a check measured).

## The pass

- **One subject, one pull request, one agent that did not write the code.** A subject is one folder of `src/`, one feature's code or one kind of finding across the tree; small enough that its re-tester reads it whole.
- **What it does:** the reading of `review.md` applied to what main holds: a dead path removed, a copy folded into the helper the tree already has, a function over its budget split, a name made the product's, a comment that narrates cut, a type escape replaced by what the types can say. Where a budget's worst case goes down, the budget in `oxlint.config.ts` goes down with it (`.claude/rules/checks.md`).
- **What it does not:** change what a tester or an agent gets. A pass that needs a test's expectation changed is a change of behavior: it leaves that part to its own pull request. A test is moved or renamed with the code it checks, never loosened.

## The proof that nothing was lost

The author of the pass shows, and the re-tester replays (the depth table of `SKILL.md`, row "Recording" when the build changes):

1. `check:fast` and the headless flow green on the head, every test of main kept: `git diff --stat origin/main -- '*.test.ts' e2e/` shows only moves and imports.
2. The same exports for the same recordings: `bun run bench compare` reports no `diff` or `FIND` line beyond times and generated ids, masked and clear.
3. The protections of the code moved still go red when broken: `bun run bench mutate` on each of them, the mutations of `bench/mutations/` that name its files included.
4. `bun run release check-pr --head origin/BRANCH`: a build left as it is needs no fragment; a build that differs takes a `bump: patch` fragment whose one item says, in a tester's words, that nothing they do changes.

## What cannot be done honestly

A part that could pass only by weakening, skipping or re-baselining a check, or by changing a test's expectation, is left as it is and logged in `IMPOSSIBLE.md` at the repository's root, in its format: the goal, what was tried, the check and what it answered, the cause (`underspecified`, `missing-check` or `model-ceiling`), what would unlock it. A later pass that clears it marks it `SOLVED` with what unlocked it.
