// The page `steps.html` is, whoever writes it: the service worker at the export (`render.ts`), or the page's own
// script when the person saves what they changed (`editor/`). Everything comes in as an argument, the stylesheets and
// the script too, so that the page's script, which writes the page again, carries no second copy of the fonts.
//
// The page shows the recording through its story (`story.ts`): the steps in the person's order, the parts' titles,
// each step's phase, and the person's titles and comments. The recording itself, `steps.json`, is in the page whole
// and unchanged; the story is beside it when a person changed something.
import type { Session } from "../export/session.ts";
import { cover, titleOf } from "./cover.ts";
import { html, scriptJson, trusted } from "./html.ts";
import type { Html } from "./html.ts";
import { indexNav } from "./index-nav.ts";
import { WORDS } from "./labels.ts";
import { pieces, setAsideStep } from "./pieces.ts";
import type { ReportShot } from "./step.ts";
import type { Story } from "./story.ts";
import { toolbar } from "./toolbar.ts";

/** The page's script, and the SHA-256 of its text in base64, which the page's policy allows and nothing else. */
export interface PageScript {
  readonly code: string;
  readonly hash: string;
}

export interface PageInput {
  readonly session: Session;
  readonly story: Story;
  /** Whether `story` is the recording's own (nothing changed): the page then carries no story. */
  readonly untouched: boolean;
  /** Each step's screenshot, by its index in `steps.json`, `null` for a step without one. */
  readonly shots: readonly (ReportShot | null)[];
  /** `steps.json` as the export writes it. */
  readonly json: string;
  /** The theme's sheet, its fonts inside it, then the report's own. */
  readonly sheets: readonly [theme: string, report: string];
  readonly script: PageScript;
  /** The extension's version that recorded it, in the footer. */
  readonly version: string;
  /** Where the dates are written; the browser's own when absent. */
  readonly timeZone?: string;
}

/**
 * What the page may load: no network, its own script only, its fonts from itself, images from itself, or from the
 * files beside it when they are not inside it. `'self'` on a page opened from the disk reaches the disk only.
 */
export function policy(linked: boolean, scriptHash: string): string {
  return [
    "default-src 'none'",
    `script-src 'sha256-${scriptHash}'`,
    `img-src data:${linked ? " 'self'" : ""}`,
    "font-src data:",
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

/**
 * The page's script element. Its text is the script exactly, which the policy allows by its hash: it is written
 * outside a template, which the formatter would indent.
 */
function scriptElement({ code }: PageScript): Html {
  if (/<\/script|<!-{2}/iu.test(code)) {
    throw new Error("The page's script holds a sequence that would end its element.");
  }
  return trusted(`<script id="stepcapture-editor">${code}</script>`);
}

/** The whole page. */
export function pageHtml(input: PageInput): Html {
  const { session, story, untouched, shots, json, sheets, script, version, timeZone } = input;
  const linked = shots.some((shot) => shot !== null && !shot.embedded);
  const framed = shots.some((shot) => shot?.overlay !== null && shot?.overlay !== undefined);
  return html`<!doctype html>
    <html lang="fr">
      <head>
        <meta charset="utf-8" />
        <meta http-equiv="Content-Security-Policy" content="${policy(linked, script.hash)}" />
        <meta name="referrer" content="no-referrer" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="generator" content="Stepcapture ${version}" />
        <title>${titleOf(session, story)} — ${WORDS.title}</title>
        <style id="stepcapture-theme">
          ${trusted(sheets[0])}
        </style>
        <style id="stepcapture-style">
          ${trusted(sheets[1])}
        </style>
      </head>
      <body>
        ${toolbar()} ${cover(session, story, { linked, framed, timeZone })}
        <div class="layout">
          <nav class="index" aria-label="${WORDS.index}">${indexNav(session, story)}</nav>
          <main class="steps">
            ${pieces(session, story, shots).map((piece) =>
              piece.kind === "step" ? piece.html() : piece.html,
            )}
          </main>
        </div>
        <div class="set-aside-steps" hidden>
          ${story.removed.map((ref) => setAsideStep(session, ref, shots))}
        </div>
        <footer class="colophon"><p>${WORDS.footer(version)} ${WORDS.data}</p></footer>
        <script type="application/json" id="stepcapture-steps">
          ${scriptJson(json)}
        </script>
        ${
          untouched
            ? null
            : html`<script type="application/json" id="stepcapture-story">
                ${scriptJson(JSON.stringify(story))}
              </script>`
        }
        ${scriptElement(script)}
      </body>
    </html> `;
}
