// Mutations of the side panel and the widget, each with the checks that must see it:
// `bun run bench mutate bench/mutations/widget.ts`.
import type { Mutation } from "../mutate.ts";

const WORKER = "unit:src/worker";
const WIDGET = "e2e:widget";
const PAGE = "e2e:widget-page";

export const mutations: readonly Mutation[] = [
  {
    name: "the widget's requests heard from any sender",
    file: "src/worker/widget.ts",
    from: "(await widgetFor(sender)) !== null",
    to: "true",
    checks: [WORKER],
  },
  {
    name: "the widget sent to every frame of the recorded tab, not its top frame alone",
    file: "src/worker/widget.ts",
    from: "if (sender.frameId !== 0 || sender.tab?.id === undefined) {\n    return null;",
    to: "if (sender.tab?.id === undefined) {\n    return null;",
    checks: [WORKER, WIDGET],
  },
  {
    name: "the widget left on the screen during a capture",
    file: "src/screenshots/shots.ts",
    from: "const widgetBack = await widgetOff(tab.id);",
    to: "const widgetBack = (): void => {};",
    checks: [WIDGET],
  },
  {
    name: "the page does not take the widget off when the service worker asks",
    file: "src/recorder/content.ts",
    from: "void widgetCapturing(message.on).then(respond);",
    to: "respond(true);",
    checks: [WIDGET],
  },
  {
    name: "the widget shown whatever a capture or a pointing says",
    file: "src/widget/widget.ts",
    from: "hostStyle(shows(), scale());",
    to: "hostStyle(view !== null, scale());",
    checks: [WIDGET, PAGE],
  },
  {
    name: "a page's own events on the widget act as the tester's",
    file: "src/widget/widget.ts",
    from: "if (!event.isTrusted) {",
    to: "if (false) {",
    checks: [WIDGET],
  },
  {
    name: "a press the page began is stopped over the widget",
    file: "src/widget/widget.ts",
    from: "if (ofPagePress(event, onWidget) || !onWidget) {",
    to: "if (!onWidget) {",
    checks: [PAGE],
  },
  {
    name: "the widget put back without end into a page that removes it",
    file: "src/widget/widget.ts",
    from: "putBack >= PUT_BACK_TRIES",
    to: "false",
    checks: [PAGE],
  },
  {
    name: "a widget's button that names nothing it does",
    file: "src/widget/card.ts",
    from: "ACTS.some((act) => act === name)",
    to: "false",
    checks: [WIDGET],
  },
  {
    name: "the widget's × leaves it on the page",
    file: "src/worker/widget.ts",
    from: "widgetDismissed: session?.startedAt ?? null",
    to: "widgetDismissed: null",
    checks: [WIDGET],
  },
  {
    name: "the recorder drops the widget its state carries as a page opens",
    file: "src/recorder/content.ts",
    from: "showWidget(status.widget);",
    to: "",
    checks: [WIDGET],
  },
  {
    name: "Effacer in the side panel clears at the first click",
    file: "src/pages/popup.ts",
    from: "if (!inPanel || clearConfirmed(buttons.clear)) {",
    to: "if (true) {",
    checks: [WIDGET],
  },
  {
    name: "the side panel closes itself as the tester turns to the page",
    file: "src/pages/popup.ts",
    from: "function closePopup(): void {\n  if (!inPanel) {",
    to: "function closePopup(): void {\n  if (true) {",
    checks: [WIDGET],
  },
];
