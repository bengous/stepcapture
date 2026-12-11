# Re-testing another agent's pull request

Read this when you are given a pull request you did not write. You are its one re-tester: you stay with it for every round, start from the author's proof sheet and your own earlier notes, never from zero, and merge it when it is clean.

## Judge with main's rules

The guide, the checklist and the bench's trap pages that judge a change are main's, never the branch's: a branch that edits them is judged on them like on its code. Keep your checkout on main and bring the branch in as a ref:

```sh
git fetch origin main BRANCH
git switch --detach origin/main          # or: git worktree add --detach ../judge origin/main
bun install --frozen-lockfile
bun run bench compare --head origin/BRANCH
```

The bench records with main's scenarios whatever `--head` builds. Read this skill and `checklist.md` in that checkout. A build of the branch for a try by hand: `git worktree add --detach ../branch origin/BRANCH`, then `bun install --frozen-lockfile && bun run build` there. A trap the pull request adds is run from that worktree, as the author's evidence beside main's, never in place of them.

## A round

1. The head: note its sha; every verdict names it. Read the CI's status on it (`tests.md`): do not run again what it ran.
2. The depth: the row of `SKILL.md` the diff reaches. Docs and tooling end here: the `release notes` job's line on the head, or `bun run release check-pr --head origin/BRANCH` (without `--head` it compares your checkout, main, with itself, and always says "leaves the build as it is"), and the CI green, then the diff read as step 3 says, then merge.
3. The diff, read whole as a reviewer of its code ([review.md](review.md)), then the items of `checklist.md` whose trigger it matches.
4. The proof sheet, replayed: each try's gestures on its page with the branch's build, and what it says to read in `steps.md` and see in the images, read there. A result other than the sheet's is a finding.
5. A promise: a few attacks of your own beside the fix, in forms the author did not list (`bench.md`, "What the bench does not judge"). Each one that finds something becomes a trap or a checklist item, in the author's next commit.
6. The protections: `bun run bench mutate` on the ones the sheet does not show red.
7. The round's comment on the pull request: the head's sha, what you ran and replayed, each finding with its tag and how to see it, the verdict. Evidence goes to `/mnt/project-files/verif-<PR>/` (`bench.md`, "Evidence"). This comment is your notes for the next round.

## Tagging a finding

- **IMPORTANT** blocks the merge: a promise broken (a value the mask hides shows in the export, the popup, an element card or an image; a network call; a permission or an export format changed without agreement), the branch worse than main on what main did (a leak, a step lost, a locator a replay no longer follows, a text main kept readable and a tester needs, such as a heading or the next button's name, now masked), a claim of the proof sheet that does not hold, or `docs/masking.md` or `docs/limits.md` saying something false about what is masked.
- **NIT** does not block: wording, a protection no check turns red (`GREEN` in `mutate`), a test that could be tighter, a case worse than main that is narrow and that you name with why. The author fixes it or answers in a line.
- **SIMPLIFY** does not block: a smaller design that does the same, proposed as `review.md` says.
- **PRE-EXISTING** does not block: what main does too (shown with main's build) or what `docs/masking.md` or `docs/limits.md` already declares as a limit. You open an issue with the facts observed, and name it in your comment.

## The next rounds

Re-check what changed since your last verdict (`git diff VERDICT_SHA origin/BRANCH`), each `IMPORTANT` against its fix, and the checklist items the new diff triggers; the rest of the sheet only where the delta reaches it. A merge of main alone needs the CI green on the new head, and `bench compare` again when main changed the same subject.

Three refused rounds at most: after the third, stop and report to the user, through whoever gave you the pull request, the findings still open. Stop as well, whatever the round, when the change alters a promise, a permission or the export format in a way the user has not agreed: that is their call, not a finding the author can fix.

## Merging

Merge when no `IMPORTANT` is open, the CI's required jobs are green on the head, and your verdict names that head. A verdict on a commit that is no longer the head counts for nothing: the merge passes the sha, and GitHub refuses it if the branch moved.

```sh
gh api -X PUT repos/bengous/stepcapture/pulls/N/merge -f merge_method=squash -f sha=HEAD_SHA \
  -f commit_title="TITLE (#N)" -f commit_message="SUMMARY

Verified: STAMP"
```

`N` is the pull request's number, `HEAD_SHA` the head your verdict names, `TITLE` the pull request's title, `SUMMARY` a few lines of what changes, `STAMP` the line below.

The stamp is one line, kept in the squash message on main: how, on which commit, by which depth.

- `Verified: re-test round 2 on 1a2b3c4 (promise: mask): sheet replayed, bench compare clean, 3 attacks (number in an id, nested frame, NFD), 2 mutations red`
- `Verified: none (docs and tooling) on 1a2b3c4: build unchanged, CI green`
