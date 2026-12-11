# What could not be done honestly

A part of a task that could pass only by weakening, skipping or re-baselining a check, by changing a test's expectation, or by hard-coding a result, is left unshipped and written here (`AGENTS.md`, "What every change keeps"). An entry says why, so that the next attempt starts from a better input, a check that exists, or a stronger model.

The cause is one of:

- `underspecified`: the goal or what counts as good was vague, so the agent guessed.
- `missing-check`: there was no check, sandbox or feedback loop to know it worked.
- `model-ceiling`: goal and check were clear, and the model could not clear the bar.

An entry is appended in this form, and set `SOLVED` with the date, the model and what unlocked it when a later attempt passes:

```markdown
## <YYYY-MM-DD> <task>

- Status: OPEN | SOLVED
- Cause: underspecified | missing-check | model-ceiling
- Model / harness: <if known>
- Goal:
- Context: <commit, key files, environment>
- Failing check: <command or criterion, and the observed result>
- Next time: <better input, tighter spec, or check to add>
```

## 2026-12-11 Type-aware lint rules on the tests and the tools

- Status: OPEN
- Cause: missing-check
- Model / harness: Claude Opus 5.5, Claude Code cloud session
- Goal: run the lint rules that read types (`oxlint --type-aware`) on the unit tests, `e2e/`, `bench/` and `scripts/` too, not only on the runtime.
- Context: oxlint finds the `tsconfig.json` beside each file, and only a file of that name; `tsconfig.json` holds the runtime, `tsconfig.tools.json` the rest.
- Failing check: `oxlint --type-aware` on the whole tree reports 699 findings outside the runtime (the readonly-parameter rule aside), most on a value typed `error`, such as `chrome.storage` in `e2e/typing.e2e.ts`: the globals `tsconfig.tools.json` declares are unknown there, so the findings are not true.
- Next time: a `tsconfig.json` that oxlint finds for the tools (one per folder, or project references, if `oxlint-tsgolint` follows them), checked first by a finding that must disappear, such as `no-unsafe-member-access` on `Bun.file(...).text()`.

## 2026-12-11 A check that the widget comes back from the state a page asks for as it opens

- Status: OPEN
- Cause: missing-check
- Model / harness: Claude Opus 5.5, Claude Code cloud session
- Goal: a check that goes red when the recorder ignores the `widget` of its `status` answer (`showWidget(status.widget)` in `src/recorder/content.ts`), the path that shows the widget as a page of the recorded tab opens.
- Context: `src/worker/widget.ts` sends the widget again on each `chrome.tabs.onZoomChange` of the tab it shows in, and Chromium fires that event as the tab loads a page, zoomed or not: the widget comes back through it a few milliseconds after the page opens, whatever `status` said. `e2e/widget.e2e.ts` checks that an ended recording's widget shows again after a reload, which holds through either path.
- Failing check: `bun run bench mutate --file src/recorder/content.ts --from "showWidget(status.widget);" --to "" --check e2e:widget` stays GREEN; with `console.error` in the zoom listener, one zoom change is logged at each reload.
- Next time: a unit test of the content script's start with a fake `chrome` (the `status` answer carrying a widget, no zoom event), or a scenario that loads a page while the worker cannot answer zoom changes.
