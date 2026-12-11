# Replay an export

A developer's check that an export can drive a test: it replays `steps.json` and says, step by step, whether each recorded element is found again. Back to the [README](../README.md).

```sh
bun run replay <export>.zip --base-url https://test.example.ch
```

A developer tool, run with Bun and Playwright (`scripts/replay.ts`, `scripts/replay-step.ts`, `scripts/read-zip.ts`), never on a tester's workstation and never part of `dist/`. It takes the export's zip, or the `steps.json` extracted from it; a zip whose entries are compressed otherwise than stored or deflated is refused, with the reason. It replays `steps.json` in Playwright's Chromium and prints one line per step, then a summary:

- `✓` the first XPath candidate finds exactly one element; `!` only a later one does (fragile locator); `✗` none does (lost step), or the step fails (an action Playwright cannot run, a page that does not load, an expectation that does not hold).
- Each action is performed so the next step meets the page it was recorded on. A `navigate` step the previous action reached is not loaded again; one it did not reach is loaded directly and marked `!`.
- An `expect` step compares the recorded text, visibility, disabled state, value and checked state with the live element until they match or the timeout elapses.
- Waits follow `--timeout <ms>` (5 seconds by default): a target the page renders late is found, an absent one is reported lost once the time is out. When a lower-ranked candidate matches first, the first candidate gets half a second more before the step settles on the other.
- Dialogs (`alert`, `confirm`, `prompt`) are accepted, since the recording does not say what the tester answered; the line says `dialog accepted`.
- An editable element's `fill` step is typed with Playwright's `fill`, which replaces the editor's text with the recorded lines: the formatting applied as it was typed (bold, a list) is not replayed.
- Not replayed, said on the line and counted, not failed: a masked value (`••••`) and a file input (the browser records only `C:\fakepath\<name>`). A masked choice in a select built from other elements is a click, replayed on the option at the recorded position when the list opens as it was recorded: the options of an autocomplete follow the text typed, which a masked step does not replay, and are then not found.
- A select is set by its options' visible text. The recorded value joins the chosen texts with `, `: an option whose whole text equals it is chosen, otherwise it is split on `, `, so several chosen options whose own texts hold `, ` cannot be replayed.
- A step recorded in a frame is looked up in the frame of the same URL.
- `--base-url` moves the recorded application's origin, the origin of the first `navigate` step; a URL on another host (a sign-in page, a cross-origin frame) is kept. `--headed` shows the browser.

The exit code is 1 when a step is lost or fails, 2 on a wrong command line.
