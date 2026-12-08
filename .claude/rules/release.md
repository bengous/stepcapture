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

- A pull request whose build differs from its base's (`bun run release check-pr`, the `release notes` job: both commits built, each with its own install from its own lockfile, `dist/` compared file by file) adds a fragment: `release-notes.d/<name>.md`, at the folder's top and nothing else in it (another file there is refused), front matter `bump: minor` (a change a tester sees: a feature, a new limit) or `bump: patch` (a fix), then one list item per change a tester sees, in their words, and at most one `Not measured: ` line. A change only an agent or a developer sees gets no item; a pull request that leaves `dist/` as it is needs no fragment.
- `VERSION` in `src/manifest.ts` is the release's: a pull request that changes it is refused. The release raises it by the largest bump of its fragments, so two pull requests prepared side by side never pick the same number; `VERSION` itself is released as it stands while no tag names it.

## The release commit

- `main`'s ruleset takes every change through a pull request whose `types, lint, format, unit tests, build` and `headless flow` checks pass, and lets only deploy keys past it: the run's `GITHUB_TOKEN` cannot push to `main`. The job pushes the release commit and its revert over SSH with the deploy key whose private half is the `RELEASE_DEPLOY_KEY` secret, and stops before drafting when that secret is missing. The draft, the tag and the publication go through the API with `GITHUB_TOKEN`. The ruleset and the secret are the repository owner's settings: a session reads the ruleset (`gh api repos/bengous/stepcapture/rules/branches/main`) and cannot change it.
- `bun run release prepare --out DIR` (a new or empty folder) makes, in a worktree of HEAD, the release commit (`release: <version>`: `VERSION` set, every fragment removed), builds it, zips `dist/` with its files at the root and checks the zip's `manifest.json` against `VERSION`. It refuses a version whose tag exists, one behind the latest tag, and no fragment. It tags and pushes nothing; it runs locally as it does in the CI.
- The job then makes a draft release with the zip and the notes, pushes the release commit to `main` (fast-forward only: a `main` that moved fails the push), and publishes the draft, which tags the release commit. A failure or a cancel before publishing deletes the draft and, if the release commit was pushed, pushes its revert: no tag, and the fragments back on `main`. The release commit starts a run of its own, whose `release` job finds no fragment; the revert carries `[skip ci]` and starts none, so that a failure never starts another attempt by itself. GitHub reads that marker anywhere in a commit's message, its body included: a pull request's head commit that names it gets no check run, and a squash merge whose message quotes it starts no run on `main`; write it in a message only to skip.
- The job releases from `main`'s head, whether that is the run's own commit or that commit followed by the bot's commits only (a release, a revert), so that a re-run after a failure releases what the revert brought back. A run whose `main` holds another merge since leaves the release to that merge's run, which carries every fragment still there.
- A push's run on `main` in progress is never cancelled; one pending gives way to a newer push's, which carries every fragment. A manual run has its own `concurrency` group and never takes a push's place.
- A manual run (`gh workflow run check.yml --ref BRANCH`) is a dry run on that branch: `release (dry run)` prepares, prints the version and the notes in the run's summary, and attaches the zip as the run's artifact.
- Releases are immutable once published (the repository's immutable releases setting): a wrong release is followed by another, never edited.
