---
name: verify-stepcapture
description: Verify the behavior of the Stepcapture extension as a tester lives it, after changing it and before saying it works, or when the user asks whether it works, for a demo video, or to check it in their Brave.
---

# Verify Stepcapture

What counts is what a tester gets: steps recorded once and in order, an expected result in their words, an export an agent can write a test from. Types, lint and unit tests run in `bun run check`; this is the behavior. Each step below ends on its criterion; report every step to the user as passed, failed, or left to them.

1. **The change is in a check.** A behavior the change adds or alters is exercised by `e2e/extension.e2e.ts`, and by `e2e/live-check.ts` when it goes through a shortcut, native typing or a shown browser. Done when you can name the check line that would go red without the change.
2. **Headless flow:** `bun run test:e2e`. It builds `dist/` and drives the real popup through start, typed fields, Enter, select, checkbox, password, a frame, submit, expected results kept, cancelled and dismissed, stop, delete, resume, export to disk and clear. Done when every line is `ok`.
3. **Live flow:** `bun run verify:live`, in the agentws session it starts: native keyboard and mouse, both shortcuts, a shown Chromium. Done when every line is `ok`. More than one press for `Alt+Shift+E` goes into the report: it passed, slowly.
4. **The export reads as a scenario.** Open the `steps.md` the live run prints, and two of its screenshots: the submit click and the `expect` step. Done when each step names its element as the tester sees it (role, name, label, heading), its first XPath matches one element, and each screenshot shows the page after its action.
5. **Shipped to Brave**, once the change is on `main`: `version` bumped in `src/manifest.ts`, `bun run install:brave`, then `brave-restart` when the manifest changed (the restart closes unsent forms; the user authorizes it). Done when `extensions.settings` in Brave's `Preferences` lists the ID `dfbdjffmipjbpnkljiabijmhmclgmdjn` with the installed path.
6. **The user's Brave**, when the change touches the export, the shortcuts or the popup: only the user can run it, since their browser and seat are theirs. Run `bun run demo-app` in the background, give them its address and the four moves (open the page, `Alt+Shift+S` and a name then Enter, type and tick, `Alt+Shift+S` then Terminer then Valider et exporter), stop the server when they answer. Done when you have read what reached `~/Downloads/stepcapture/` and told them; the folder stays theirs.

A video, when the user wants to see the flow: `bun run verify:live -- --record FILE.mp4` under the scratchpad, then send it with `SendUserFile`. The run's page prompt is answered by the script: say so with the video.

Known limits of these checks (agentws Brave downloads, Playwright and downloads, prompts under Wayland): `AGENTS.md`.
