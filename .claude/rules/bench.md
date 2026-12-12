---
paths:
  - "bench/**"
---

# The verification bench

How it is used, and when, is in the `verify-stepcapture` skill (`bench.md` there). What its code keeps:

- Nothing under `bench/` reaches `dist/`: the build reads `src/` only. A trap page may load nothing from the network; a third-party scenario reaches only the hosts `AGENTS.md` lists for a cloud session.
- It records through `record` in `e2e/site.ts` with a build's folder (`dist`), so one harness drives main's build and the branch's: a scenario never reads the extension's code. That harness is the checkout's: its `popupDriver` (`e2e/kit.ts`) opens the toolbar popup of every build compared, whichever surface a build's settings give the toolbar icon (the side panel takes its popup off). A kit that cannot open a build's popup fails each recording of that build (`FAILED … Extension does not have a popup on the active tab`).
- A trap page is deterministic: the same gestures give the same export, but for what `normalised` in `bench/exports.ts` blanks (times, the loopback port, the version, generated ids). A page that varies by itself makes every comparison noisy; a timer that echoes a frame's value is the one exception (`bench/traps/frames.ts`).
- Each value a trap types is unique on the page and at least `REPEAT_FLOOR` characters long, so that a leak names the field it came from and the mask's floor does not hide it. A secret is searched as written and loosely (case, spacing, invisible characters and NFKC aside); a pattern (`RegExp`) for an attribute's value.
- `bun run bench leaks` passes on main: a value main shows is a `known` with the line of `docs/masking.md` or `docs/limits.md` that declares it, and comes out of `known` when the fix lands.
- `act` tags the element in the page's own world, which the content script's isolated world does not see; its verdicts compare the first XPath's element and the point a replay would click (its centre) with the tagged one.
- A cover is the `#dee2e6` fill of `coverDrawing` (`src/screenshots/canvas.ts`): if that colour changes, `bench/images.ts` changes with it. Pixels lost right next to a cover in the branch's image are a cover moved, not a value shown (`bench/images.ts`).
- Nothing the bench runs writes to the checkout: a build of the working tree is made in a copy of it (`buildHere` in `bench/runs.ts`, which `git ls-files` lists), and `mutate` changes files only in such a copy under the system's temporary folder. So a killed run leaves no mutant in the source or in `dist/`, and `bun run check` can run in the checkout at the same time. Each recording has its own profile, port and download folder (`launch` in `e2e/kit.ts`).
- A mutation of `bench/mutations/` names a text of the code: `bench/mutation.test.ts`, in `check:fast`, fails when one no longer occurs exactly once, so a change that moves that text rewrites the mutation in the same change, to break the same protection. What a mutation's checks say of it is `verdictOf` in `bench/mutation.ts`.
