// The recording as `steps.html`, a page a tester opens by double-clicking it, written by the service worker at the
// export: the page of `page.ts` with the theme and its fonts, the report's stylesheets and the page's script, which
// are in the code from the build. Everything it shows comes from the recording as `steps.json` exports it, after
// masking; it loads nothing from the network, which its own Content-Security-Policy forbids too.
import type { Session } from "../export/session.ts";
import { fontDataUrls } from "../theme/font-data.js" with { type: "macro" };
import { themeSheet } from "../theme/sheet.ts";
import type { Html } from "./html.ts";
import { pageScript } from "./page-script.js" with { type: "macro" };
import { pageHtml } from "./page.ts";
import type { ReportShot } from "./step.ts";
import { storyOf } from "./story.ts";

import editorStyles from "./editor.css" with { type: "text" };
import styles from "./report.css" with { type: "text" };

export type { ReportShot } from "./step.ts";
export { reportShot } from "./step.ts";

const FONTS = fontDataUrls();
/** The theme the extension's pages share (`src/theme/`), its fonts inside it: the report loads no file. */
const THEME = themeSheet((file) => FONTS[file] ?? "");
/** The page's script, bundled from `editor/main.ts` at build time, and its hash. */
const SCRIPT = pageScript();

/**
 * The most screenshot bytes the export puts inside `steps.html`. Past them the page shows the image files beside it,
 * so that the report does not more than double a long recording's zip, whose download is capped.
 */
export const EMBEDDED_SHOTS_MAX = 64 * 1024 * 1024;

export interface ReportInput {
  readonly session: Session;
  /** Each step's screenshot, `null` for a step without one. */
  readonly shots: readonly (ReportShot | null)[];
  /** `steps.json` as the export writes it, kept in the page whole. */
  readonly json: string;
  /** The extension's version, in the footer. */
  readonly version: string;
  /** Where the dates are written; the browser's own when absent. */
  readonly timeZone?: string;
}

/** The page as the export writes it: the recording as it was, nothing changed yet. */
export function sessionHtml({ session, shots, json, version, timeZone }: ReportInput): Html {
  return pageHtml({
    session,
    story: storyOf(session.steps),
    untouched: true,
    shots,
    json,
    sheets: [THEME, `${styles}\n${editorStyles}`],
    script: SCRIPT,
    version,
    ...(timeZone === undefined ? {} : { timeZone }),
  });
}
