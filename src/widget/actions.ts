// What the widget's buttons ask the service worker, apart from the schemas of `messages.ts`: the widget runs in the
// recorder, which takes no zod.

/** Point an expected result, stop, record again, export, or leave this recording. */
export const WIDGET_ACTIONS = ["pick", "stop", "resume", "export", "dismiss"] as const;
export type WidgetAction = (typeof WIDGET_ACTIONS)[number];
