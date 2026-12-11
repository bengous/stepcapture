# Reviewing the code of a pull request you did not write

Read this as the re-tester, at step 3 of a round (`retest.md`), or whenever you are asked to review. The checks of `check:fast` already refuse what a machine can tell (`.claude/rules/checks.md`); you read for what they cannot. The code you let in is what the next agent copies.

Read the diff whole, then the code around it: the callers of what changed, the helpers of its folder, the rules whose `paths` it touches. The author's description says what they meant; only the diff says what they did.

## What you read for

1. **The house's rules.** `AGENTS.md` and each rule of `.claude/rules/` whose `paths` the diff touches, followed; the docs changed with the code, as "Keeping these instructions true" asks: a sentence the change makes false, a fact that cost the author time and that the code does not show.
2. **The simplest design that works.** No layer, option, parameter, type or generality that the change does not use today; no branch for a case nothing can reach; no state kept that can be computed. Ask what the change would look like in half the lines, and whether it would still do the same.
3. **One source for each thing.** A helper of the tree used, not written again (`git grep` the verb before trusting the author's): a near-copy of a function, a word, a constant or a type derived again instead of imported is a second source that drifts.
4. **Names.** Each says what the thing is in the product's words, as the code around it does; no `data`, `info`, `helper`, `utils`, `handle2`; a new file in its subject's folder.
5. **No dead path.** An export, a parameter or an option that no caller gives another value, a branch no input reaches, code commented out, a comment that tells the history of the change or says again what the line says.
6. **Errors seen.** A rejection or an exception swallowed (`.catch(() => {})`, an empty `catch`) says why in its line; a failure a tester cannot see where they look is a defect (`SKILL.md`, "What a check must survive").
7. **Tests that can fail.** Each behavior the diff adds or alters has a check that goes red without it, and was seen red (the proof sheet, `bun run bench mutate`). A test that computes its expected value the way the code does, waits on a delay instead of a state, or stays green with the change removed, proves nothing.
8. **Escapes with their reason.** A type assertion, a `oxlint-disable-next-line`, a budget raised in `oxlint.config.ts`: each says why in its line, and none passes a check by weakening it (`AGENTS.md`).

## Tagging what you find

The tags of `retest.md`, read for code:

- **IMPORTANT** blocks the merge: a rule of `AGENTS.md` or of a touched rule broken; a second source for something the tree already holds; a dead path shipped; a behavior with no check that can go red; a doc the change made false; a check weakened, skipped or re-baselined to pass.
- **NIT** does not block: a name, a comment, a form the house writes otherwise.
- **SIMPLIFY** does not block: a smaller design that does the same, written as the change you would make and the lines it removes. The author takes it or answers in a line why not; one left open becomes a candidate of the next refinement pass (`refine.md`), in an issue.
- **PRE-EXISTING** does not block: what main already does. The issue you open with the facts is a candidate of a refinement pass.

Propose simplifications, not only defects: a review that finds nothing to remove has not looked at the design. Never push to the author's branch: the author changes the code, you judge it.
