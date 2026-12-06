---
name: verify-stepcapture
description: Verify the behavior of the Stepcapture extension as a tester lives it, after changing it and before saying it works, or when the user asks whether it works, for a demo video, or to check it in their Brave.
---

# Verify Stepcapture

What counts is what a tester gets: steps recorded once and in order, an expected result in their words, an export an agent can write a test from. Types, lint and unit tests run in `bun run check:fast`; this is the behavior. Each step below ends on its criterion; report every step to the user as passed, failed, or left to them.

1. **The change is in a check.** A behavior the change adds or alters is exercised by a check in `e2e/` that `test:e2e` runs (`e2e/extension.e2e.ts` for the popup's flow, a file per area beside it), and by `e2e/live-check.ts` when it goes through a shortcut, native typing or a shown browser. Done when you can name the check line that would go red without the change.
2. **Headless flow:** while changing, `bun run test:e2e NAME` for the files the change touches; once pushed, the CI runs them all (`bun run test:e2e`, the last part of `bun run check`). It builds `dist/`, drives the real popup through a whole recording to the export on disk and clear, then each area's check (settings, element card, contexts, masking in the text and in the images, typing, export). Done when the CI's `headless flow` is green on the branch's head, or when `bun run check` ends with every run passed.
3. **Live flow:** `bun run verify:live`: native keyboard and mouse, the shortcuts, a shown Chromium. It runs in the agentws session it starts, or on a virtual X screen where `agentws` is not installed, as in a cloud session and the CI; its first line names the seat, which goes into the report. Done when every line is `ok` in a run of your own: the CI's job of it does not count (`tests.md` says why). More than one press for `Alt+Shift+E` goes into the report: it passed, slowly.
4. **The export reads as a scenario.** Open the `steps.md` the live run prints, and two of its screenshots: the submit click and the `expect` step. Done when each step names its element as the tester sees it (role, name, label, heading), its first XPath matches one element, and each screenshot shows the page after its action.
5. **Shipped to Brave**, once the change is released on `main` (the release commit sets `VERSION`): `main` pulled, `bun run install:brave`, then `brave-restart` when the manifest changed (the restart closes unsent forms; the user authorizes it). Done when `extensions.settings` in Brave's `Preferences` lists the ID `dfbdjffmipjbpnkljiabijmhmclgmdjn` with the installed path.
6. **The user's Brave**, when the change touches the export, the shortcuts or the popup: only the user can run it, since their browser and seat are theirs. Run `bun run demo-app` in the background, give them its address and the moves (open the page, `Alt+Shift+S` and a name then Enter, type and tick, `Alt+Shift+S` then Terminer then Valider et exporter), stop the server when they answer. Done when you have read what reached `~/Downloads/stepcapture/` and told them; the folder stays theirs.

## What a check must survive

- Break the line the check guards and see it red once. A check that waits on a delay instead of the state it needs passes with the change removed: `e2e/worker-update.e2e.ts` stays green without its fix when the browser closes before it stores the worker's registration.
- What the extension reads from a page's structure (a table, a grid) is tried headless on a real third-party page too, against facts read from that page by other means. The demo pages of `e2e/kit.ts` come from the same hands as the code and agree with it: a table context can pass them all and be wrong on AG Grid or a virtualised grid.
- Every case where the tester's gesture cannot work says why where they are looking, the popup or the page, and has a check. A shortcut that does nothing and says nothing is the defect a tester cannot report.
- What leaves the browser is read outside the browser: the export on disk, and the clipboard of the agentws session with `(eval "$(agentws env)"; wl-paste -l)`. On the X seat the live check reads the X selection itself (`clipboardTypes`, `clipboardText` in `e2e/x-seat.ts`).

## Checking another agent's change

Start with the bench: [bench.md](bench.md) says what to run for the change's risk, what `bun run bench compare` already proves against main, and what is left to judge. Its report is not the proof, and neither is running again what the CI ran: read the CI's status on its head (`tests.md` says how), and spend the time on what the CI cannot do. Break its code to see its checks red (`bun run test:e2e NAME` for the file that guards it; a red commit pushed to the branch shows it on the CI too, reverted after), then use the build as a tester would in the agentws Brave: `agentws brave --extension dist URL`, the native shortcut with `agentws key`, native clicks, `agentws shot`, on a real page as well as the demo application. Tell the agent what the earlier changes taught before it starts, and what its change will be judged on.

In a cloud session there is no Brave and no agentws: the live flow on the X seat and recordings on third-party pages (`bun run verify:site` for one that is ready, `record` in `e2e/site.ts` for another, read against what the page holds) stand in, and the part in Brave is reported as left to the user. The pages a cloud session reaches: material.angular.dev, mui.com, playground.lexical.dev, prosemirror.net, the-internet.herokuapp.com, www.saucedemo.com, demoqa.com, automationexercise.com, www.w3schools.com, datatables.net, and the hosts their pages load from.

A video, when the user wants to see the flow: `bun run verify:live -- --record FILE.mp4` under the scratchpad, then attach it to the reply. The run's page prompt is answered by the script: say so with the video.

In the agentws Brave, extension downloads stop at their temporary name; the user's own Brave writes them: an export check in Brave runs in the user's Brave, by the user. What Playwright does to downloads, and how the seats work: `.claude/rules/tests.md`. What a cloud session holds: `AGENTS.md`.
