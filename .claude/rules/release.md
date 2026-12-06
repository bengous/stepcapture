---
paths:
  - "release-notes.d/**"
  - "scripts/release.ts"
  - "scripts/release-notes.ts"
  - "scripts/release-notes.test.ts"
  - "src/manifest.ts"
  - ".github/workflows/check.yml"
---

# Releases

Each push to `main` that holds fragments under `release-notes.d/` is released by the `release` job of `.github/workflows/check.yml`, once `fast` and `e2e` pass: tag `v<VERSION>`, the zip of `dist/`, notes for testers. No one releases by hand.

## A pull request

- A pull request whose build differs from its base's (`bun run release check-pr`, the `release notes` job: both commits built, `dist/` compared file by file) adds a fragment: `release-notes.d/<any-name>.md`, front matter `bump: minor` (a change a tester sees: a feature, a new limit) or `bump: patch` (a fix), then one list item per change a tester sees, in their words, and at most one `Not measured: ` line. A change only an agent or a developer sees gets no item; a pull request that leaves `dist/` as it is needs no fragment.
- `VERSION` in `src/manifest.ts` is the release's: a pull request that changes it is refused. The release raises it by the largest bump of its fragments, so two pull requests prepared side by side never pick the same number; `VERSION` itself is released as it stands while no tag names it.

## The release commit

- `bun run release prepare --out DIR` makes, in a worktree of HEAD, the release commit (`release: <version>`: `VERSION` set, every fragment removed), builds it, zips `dist/` with its files at the root and checks the zip's `manifest.json` against `VERSION`. It refuses a version whose tag exists, one behind the latest tag, and no fragment. It tags and pushes nothing; it runs locally as it does in the CI.
- The job then makes a draft release with the zip and the notes, pushes the release commit to `main` (fast-forward only: a `main` that moved fails the push), and publishes the draft, which tags the release commit. A failure before publishing deletes the draft and, if the release commit was pushed, pushes its revert: no tag, and the fragments back on `main`. A push made with the run's `GITHUB_TOKEN` starts no workflow, so the release commit has no check run of its own and starts no release.
- Only the run of `main`'s last commit releases; a run whose commit is no longer `main`'s head leaves the release to the newer run, which carries every fragment still there. Runs on `main` are never cancelled (`concurrency` in `check.yml`).
- A manual run (`gh workflow run check.yml --ref BRANCH`) is a dry run on that branch: `release (dry run)` prepares, prints the version and the notes in the run's summary, and attaches the zip as the run's artifact.
- Releases are immutable once published (the repository's immutable releases setting): a wrong release is followed by another, never edited.
