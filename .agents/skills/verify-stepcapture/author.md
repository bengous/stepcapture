# Proving your own change

Read this before you open a pull request. You prove the change; the re-tester replays your proof and judges it (`retest.md`). What you leave unproven, say so: a gap written down is a gap the re-tester can close, a gap hidden is a refusal.

## Before the pull request

1. Find the change's row in the depth table of `SKILL.md`: the most sensitive thing the diff touches sets it.
2. `bun run check:fast` while iterating; `bun run test:e2e NAME` for the files the change touches.
3. The proofs of `SKILL.md` your row asks for: the change in a check seen red without it, `bun run verify:live` when it goes through a shortcut or native typing, a tester's try on a third-party page.
4. `bun run bench compare` (`bench.md`): answer each `diff` and `FIND` line, what the change meant and what it did not.
5. Read [checklist.md](checklist.md) for the items your diff triggers, and do each one now: a re-tester applies the same ones. Read your diff as [review.md](review.md) says, as your reviewer will.
6. For a promise:
   - Attack around your fix: the same leak in the forms next to it (the value as a number, in an attribute, in a frame, in a shadow root, in another script, a text long enough to break a `RegExp`), each kept as a trap (`bench.md`, "A new trap").
   - `bun run bench mutate` on each protection, with the check that holds it: a protection only another one covers is untested.
   - Correct what the change makes false in `docs/masking.md` (its "What stays visible") and `docs/limits.md`, and add the limit you measured.
7. Docs: correct what the change makes false in `AGENTS.md`, the rules, this skill, the README and `docs/`, and add what cost you time and the code does not show (`AGENTS.md`, "Keeping these instructions true"). A change to `dist/` adds its fragment (`release.md`).

## The proof sheet

The pull request's description ends with it, filled in. The re-tester replays it gesture by gesture, so write what another agent can redo without asking you: the page, the clicks and keys, the text to read. Update it when a round changes the head.

```markdown
## Proof sheet

- Depth: docs and tooling | recording | promise (which: mask, network, permissions, export format)
- Head proven: <sha> · main at: <sha>
- Check that goes red without the change: `e2e/NAME.e2e.ts`, "<check line>"; seen red by <how>
- Bench: `bun run bench <command>` → <ok / each diff and FIND line, with its answer>
- Mutations (promise): <protection> → red on <check>; <protection> → ...
- Checklist items applied: <id> (<what was done>), <id> (...)

### Tries
1. <URL>, mask <on/off>
   - Gestures: <1. click ..., 2. type "...", 3. press Enter, 4. finish and export>
   - In `steps.md`: <what must be read, the step line as written>; absent: <the values that must not appear>
   - On `step-NN.png`: <what must be seen, what must be covered>
2. ...

### Not verified
<what you could not run or reach, and why; "nothing" is a valid answer>
```

## While it is reviewed

- You do not merge your own pull request, nor run again what the CI ran to show it green.
- Each round of the re-tester ends on findings tagged `IMPORTANT`, `NIT` or `PRE-EXISTING` (`retest.md`). Fix each `IMPORTANT`, answer each one in the pull request with the commit that fixes it, and update the proof sheet. A `NIT` you fix or answer in a line; a `PRE-EXISTING` is the re-tester's issue, not your work.
- A miss becomes a rule: each `IMPORTANT` the re-tester found adds, in your pull request, a trap of the bench or an item of `checklist.md` (its trigger, its check, why), so that the next author does it before being asked.
- When main moves under the branch, merge main in; never force-push. A merge that touches the files the change touches is said in the pull request, since the re-tester's verdict is on a head, and a new head needs one.
