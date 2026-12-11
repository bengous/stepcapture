---
name: verify-stepcapture
description: Verify the behavior of the Stepcapture extension as a tester lives it: as the author before opening a pull request, as the re-tester of another agent's pull request, or when the user asks whether it works, for a demo video, or to check it in their Brave.
---

# Verify Stepcapture

What counts is what a tester gets: steps recorded once and in order, an expected result in their words, an export an agent can write a test from. Types, lint and unit tests run in `bun run check:fast`; this is the behavior. Report every proof to the user as passed, failed, or left to them.

## Who proves what

A pull request is proven twice, by two agents, and never from zero:

1. **The author** proves the change before opening the pull request and leaves a proof sheet in its description: [author.md](author.md).
2. **One re-tester**, an agent other than the author, replays that sheet, reads the diff against [checklist.md](checklist.md) and as a reviewer of its code ([review.md](review.md)), and stays with the pull request for all its rounds, then merges it: [retest.md](retest.md).

After a feature merges, a refinement pass by an agent that did not write it simplifies its code with everything it does kept: [refine.md](refine.md).

How deep each goes depends on the most sensitive thing the diff touches:

| The diff touches | Author | Re-tester |
|---|---|---|
| **Docs and tooling**: docs, rules, skills, comments, `bench/`, `e2e/`, `scripts/`, the CI, when the CI's `release notes` job, or `bun run release check-pr --head origin/BRANCH`, says the branch "leaves the build as it is" | the CI green on the head; a run of the tool it changes | no replay: an agent other than the author reads that line, the CI green on the head and the diff as `review.md` says, and merges |
| **Recording**: what a step says, the popup, the settings, the export's files, with no promise touched | the proofs below, `bun run bench compare`, a try on a third-party page | replays the sheet, applies the checklist items the diff triggers |
| **A promise**: the mask (`src/mask/**`, `src/screenshots/**`, what frames share), the network, the extension's permissions or manifest, the export format (`src/export/session.ts`, the layout of `steps.md`) | the above, the attack around the fix as traps, `bun run bench mutate` on each protection | the above, and a few attacks of its own beside the fix; stops for the user's arbitration when a promise, a permission or the export format changes in a way not agreed |

Automatic checks carry what they can: the CI on every head (`tests.md` says what its green proves), the unit tests, property tests included where a subject has them, and the bench ([bench.md](bench.md)). An agent spends its time on what they cannot judge.

## The proofs

Each ends on its criterion.

1. **The change is in a check.** A behavior the change adds or alters is exercised by a check in `e2e/` that `test:e2e` runs (`e2e/extension.e2e.ts` for the popup's flow, a file per area beside it), and by `e2e/live-check.ts` when it goes through a shortcut, native typing or a shown browser. Done when you can name the check line that goes red without the change, and have seen it red.
2. **Headless flow:** while changing, `bun run test:e2e NAME` for the files the change touches; once pushed, the CI runs them all. It builds `dist/`, drives the real popup through a whole recording to the export on disk and clear, then each area's check (settings, element card, contexts, masking in the text and in the images, typing, export). Done when the CI's `headless flow` is green on the branch's head.
3. **Live flow:** `bun run verify:live`: native keyboard and mouse, the shortcuts, a shown Chromium. It runs in the agentws session it starts, or on a virtual X screen where `agentws` is not installed, as in a cloud session and the CI; its first line names the seat, which goes into the report. Done when every line is `ok` in a run of your own: the CI's job of it does not count (`tests.md` says why). More than one press for `Alt+Shift+E` goes into the report: it passed, slowly. Open the `steps.md` it prints and two of its screenshots, the submit click and the `expect` step.
4. **A tester's try on a third-party page.** The build loaded, a recording made through the popup on a page the change concerns (`bun run verify:site` for one that is ready, `record` in `e2e/site.ts` for another), the export opened and read, the screenshots of the steps the change affects looked at. Done when each step names its element as the tester sees it (role, name, label, heading), its first XPath matches one element, each screenshot shows the page after its action, and what the mask hides is absent from `steps.md`, `steps.json` and the images.
5. **Shipped to Brave**, once the change is released on `main` (the release commit sets `VERSION`): `main` pulled, `bun run install:brave`, then `brave-restart` when the manifest changed (the restart closes unsent forms; the user authorizes it). Done when `extensions.settings` in Brave's `Preferences` lists the ID `dfbdjffmipjbpnkljiabijmhmclgmdjn` with the installed path.
6. **The user's Brave**, when the change touches the export, the shortcuts or the popup: only the user can run it, since their browser and seat are theirs. Run `bun run demo-app` in the background, give them its address and the moves (open the page, `Alt+Shift+S` and a name then Enter, type and tick, `Alt+Shift+S` then Terminer then Valider et exporter), stop the server when they answer. Done when you have read what reached `~/Downloads/stepcapture/` and told them; the folder stays theirs.

## What a check must survive

- Break the line the check guards and see it red once (`bun run bench mutate`). A check that waits on a delay instead of the state it needs passes with the change removed: `e2e/worker-update.e2e.ts` stays green without its fix when the browser closes before it stores the worker's registration.
- What the extension reads from a page's structure (a table, a grid) is tried headless on a real third-party page too, against facts read from that page by other means. The demo pages of `e2e/kit.ts` come from the same hands as the code and agree with it: a table context can pass them all and be wrong on AG Grid or a virtualised grid.
- Every case where the tester's gesture cannot work says why where they are looking, the popup or the page, and has a check. A shortcut that does nothing and says nothing is the defect a tester cannot report.
- What leaves the browser is read outside the browser: the export on disk, and the clipboard of the agentws session with `(eval "$(agentws env)"; wl-paste -l)`. On the X seat the live check reads the X selection itself (`clipboardTypes`, `clipboardText` in `e2e/x-seat.ts`).

## Where it runs

Where `agentws` is installed, use the build as a tester would in its Brave: `agentws brave --extension dist URL`, the native shortcut with `agentws key`, native clicks, `agentws shot`. In the agentws Brave, extension downloads stop at their temporary name; the user's own Brave writes them: an export check in Brave runs in the user's Brave, by the user. What Playwright does to downloads, and how the seats work: `.claude/rules/tests.md`.

In a cloud session there is no Brave and no agentws: the live flow on the X seat and recordings on third-party pages stand in, and the part in Brave is reported as left to the user. The pages a cloud session reaches: material.angular.dev, mui.com, playground.lexical.dev, prosemirror.net, the-internet.herokuapp.com, www.saucedemo.com, demoqa.com, automationexercise.com, www.w3schools.com, datatables.net, and the hosts their pages load from.

A video, when the user wants to see the flow: `bun run verify:live -- --record FILE.mp4` under the scratchpad, then attach it to the reply. The run's page prompt is answered by the script: say so with the video.
