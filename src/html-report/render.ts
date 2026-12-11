// The recording as `steps.html`, a page a tester opens by double-clicking it: the scenario's header, an index of the
// steps, one section per step, and the data of `steps.json` inside the page. Everything it shows comes from the
// recording as `steps.json` exports it, after masking; it loads nothing from the network, which its own
// Content-Security-Policy forbids too.
import type { Highlight, Session, Step } from "../export/session.ts";
import { fontDataUrls } from "../theme/font-data.js" with { type: "macro" };
import { themeSheet } from "../theme/sheet.ts";
import { html, imageDataUrl, scriptJson, trusted } from "./html.ts";
import type { Html } from "./html.ts";
import { KINDS, WORDS } from "./labels.ts";
import { actionOf, duration, stepSection, whatOf } from "./step.ts";
import type { ReportShot } from "./step.ts";

import styles from "./report.css" with { type: "text" };

export type { ReportShot } from "./step.ts";

const FONTS = fontDataUrls();
/** The theme the extension's pages share (`src/theme/`), its fonts inside it: the report loads no file. */
const THEME = themeSheet((file) => FONTS[file] ?? "");

/**
 * The most screenshot bytes the export puts inside `steps.html`. Past them the page shows the image files beside it,
 * so that the report does not more than double a long recording's zip, whose download is capped.
 */
export const EMBEDDED_SHOTS_MAX = 64 * 1024 * 1024;

export interface ReportInput {
  readonly session: Session;
  /** Each step's screenshot, `null` for a step without one. */
  readonly shots: readonly (ReportShot | null)[];
  /** `steps.json` as the export writes it, kept in the page for what it may do with the data. */
  readonly json: string;
  /** The extension's version, in the footer. */
  readonly version: string;
  /** Where the dates are written; the browser's own when absent. */
  readonly timeZone?: string;
}

/**
 * A screenshot in the page: its data URL, or, when `dataUrl` is `null`, its file beside the page; `overlay`, the
 * frame the page draws over it, when it is the screenshot as taken.
 */
export function reportShot(
  file: string,
  dataUrl: string | null,
  overlay: Highlight | null = null,
): ReportShot {
  return dataUrl === null
    ? { file, src: html`${file}`, embedded: false, overlay }
    : { file, src: imageDataUrl(dataUrl), embedded: true, overlay };
}

/**
 * What the page may load: no network, no script, its fonts from itself, images from itself, or from the files beside
 * it when they are not inside it. `'self'` on a page opened from the disk reaches the disk only.
 */
function policy(linked: boolean): string {
  return [
    "default-src 'none'",
    `img-src data:${linked ? " 'self'" : ""}`,
    "font-src data:",
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

function dates({ startedAt, endedAt }: Session, timeZone: string | undefined): string {
  const zone = timeZone === undefined ? {} : { timeZone };
  const day = new Intl.DateTimeFormat("fr", { dateStyle: "full", ...zone });
  const time = new Intl.DateTimeFormat("fr", { timeStyle: "short", ...zone });
  const start = new Date(startedAt);
  if (Number.isNaN(start.getTime())) {
    return "";
  }
  const lasted =
    endedAt === null ? Number.NaN : Math.round((Date.parse(endedAt) - start.getTime()) / 1000);
  return WORDS.recorded(
    day.format(start),
    time.format(start),
    Number.isFinite(lasted) && lasted >= 0 ? duration(lasted) : null,
  );
}

/** The kinds of step the recording holds, in the order they first come, each with its count. */
function key(session: Session): Html {
  const counts = new Map<Step["kind"], number>();
  for (const { kind } of session.steps) {
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return html`<ul class="key">
    ${[...counts].map(
      ([kind, count]) =>
        html`<li data-kind="${kind}">
          <span class="swatch"></span>${KINDS[kind]} <span class="count">${count}</span>
        </li>`,
    )}
  </ul>`;
}

/** The switch that shows or hides the frames drawn over the screenshots, with no script: `report.css` reads it. */
function framesSwitch(): Html {
  return html`<label class="frames-switch"
    ><input type="checkbox" id="frames" checked /><span class="knob"></span
    >${WORDS.showFrames}</label
  >`;
}

function header(
  session: Session,
  linked: boolean,
  timeZone: string | undefined,
  framed: boolean,
): Html {
  return html`<header class="cover">
    <h1>${session.name === "" ? WORDS.unnamed : session.name}</h1>
    <p class="when">${dates(session, timeZone)} ${WORDS.steps(session.steps.length)}.</p>
    ${
      session.maskValues
        ? html`<p class="mask"><strong>${WORDS.masked}.</strong> ${WORDS.maskedLong}</p>`
        : html`<p class="clear">${WORDS.clear}</p>`
    }
    ${linked ? html`<p class="linked">${WORDS.linked}</p>` : null} ${framed ? framesSwitch() : null}
    <ol class="strip" aria-hidden="true">
      ${session.steps.map(
        (step, at) =>
          html`<li data-kind="${step.kind}">
            <a
              href="#step-${at + 1}"
              tabindex="-1"
              title="${at + 1}. ${actionOf(step)} ${whatOf(step)}"
            ></a>
          </li>`,
      )}
    </ol>
    ${key(session)}
  </header>`;
}

function indexOf(session: Session): Html {
  return html`<nav class="index" aria-label="${WORDS.index}">
    <h2>${WORDS.index}</h2>
    <ol>
      ${session.steps.map(
        (step, at) =>
          html`<li data-kind="${step.kind}">
            <a href="#step-${at + 1}"
              ><span class="index-number">${at + 1}</span
              ><span class="index-action">${actionOf(step)}</span
              ><span class="index-what">${whatOf(step)}</span></a
            >
          </li>`,
      )}
    </ol>
  </nav>`;
}

/** The whole page. */
export function sessionHtml({ session, shots, json, version, timeZone }: ReportInput): Html {
  const linked = shots.some((shot) => shot !== null && !shot.embedded);
  const framed = shots.some((shot) => shot?.overlay !== null && shot?.overlay !== undefined);
  const title = session.name === "" ? WORDS.unnamed : session.name;
  return html`<!doctype html>
    <html lang="fr">
      <head>
        <meta charset="utf-8" />
        <meta http-equiv="Content-Security-Policy" content="${policy(linked)}" />
        <meta name="referrer" content="no-referrer" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="generator" content="Stepcapture ${version}" />
        <title>${title} — ${WORDS.title}</title>
        <style>
          ${trusted(THEME)}
        </style>
        <style>
          ${trusted(styles)}
        </style>
      </head>
      <body>
        ${header(session, linked, timeZone, framed)}
        <div class="layout">
          ${indexOf(session)}
          <main class="steps">
            ${session.steps.map((step, at) => stepSection(step, at + 1, session.startedAt, shots[at] ?? null))}
          </main>
        </div>
        <footer class="colophon"><p>${WORDS.footer(version)} ${WORDS.data}</p></footer>
        <script type="application/json" id="stepcapture-steps">
          ${scriptJson(json)}
        </script>
      </body>
    </html> `;
}
