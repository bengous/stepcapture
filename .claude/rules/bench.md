---
paths:
  - "bench/**"
---

# The verification bench

How it is used, and when, is in the `verify-stepcapture` skill (`bench.md` there). What its code keeps:

- Nothing under `bench/` reaches `dist/`: the build reads `src/` only. A trap page may load nothing from the network; a third-party scenario reaches only the hosts `AGENTS.md` lists for a cloud session.
- It records through `record` in `e2e/site.ts` with a build's folder (`dist`), so one harness drives main's build and the branch's: a scenario never reads the extension's code.
- A trap page is deterministic: the same gestures give the same export, but for what `normalised` in `bench/exports.ts` blanks (times, the loopback port, the version, generated ids). A page that varies by itself makes every comparison noisy; a timer that echoes a frame's value is the one exception and polls every 150 ms.
- Each value a trap types is unique on the page and 4 characters or more, so that a leak names the field it came from and the mask's floor does not hide it. A secret is searched as written and loosely (case, spacing, invisible characters and NFKC aside); a pattern (`RegExp`) for an attribute's value.
- `bun run bench leaks` passes on main: a value main shows is a `known` with its reason (the README's line, an issue, a PR that fixes it), and comes out of `known` when the fix lands.
- `act` tags the element in the page's own world, which the content script's isolated world does not see; its verdicts compare the first XPath's element and the point a replay would click (its centre) with the tagged one.
- A cover is the `#dee2e6` fill of `coverDrawing` (`src/screenshots/canvas.ts`): if that colour changes, `bench/images.ts` changes with it. Pixels lost within 3 px of a cover in the branch's image are a cover moved, not a value shown.
- `mutate` writes the files it changes to `.bench-mutation.json` before changing them and restores them at the end, on Ctrl+C, and at its next start if a run was killed.
