// A step's screenshot in the report: the image, embedded or beside the page, the frame drawn over it where the step's
// element was, and a click that shows it whole.
import type { Highlight, Step } from "../export/session.ts";
import { frameBox, isFramed, showsRing } from "../screenshots/highlight.ts";
import { html, imageDataUrl } from "./html.ts";
import type { Html } from "./html.ts";
import { WORDS } from "./labels.ts";

/** A step's screenshot as the report shows it: its file in the export, and the `src` the page loads it from. */
export interface ReportShot {
  readonly file: string;
  readonly src: Html;
  /** Whether `src` is the image itself, or its file beside the page. */
  readonly embedded: boolean;
  /** The frame the page draws over the image, which is the screenshot as taken; `null` for none. */
  readonly overlay: Highlight | null;
}

/**
 * A screenshot in the page: its data URL, or, when `dataUrl` is `null`, its file beside the page; `frame`, the
 * frame the page draws over it, when it is the screenshot as taken.
 */
export function reportShot(
  file: string,
  dataUrl: string | null,
  frame: Highlight | null = null,
): ReportShot {
  return dataUrl === null
    ? { file, src: html`${file}`, embedded: false, overlay: frame }
    : { file, src: imageDataUrl(dataUrl), embedded: true, overlay: frame };
}

/** A length in percent of `whole`, for a style the image's size scales. */
const percent = (part: number, whole: number): string =>
  `${String(Math.round((part / whole) * 100_000) / 1000)}%`;

/** The frame, and the ring where the click landed, drawn over the screenshot as taken, as the framed image has them. */
function overlay(highlight: Highlight | null): Html | null {
  if (!isFramed(highlight)) {
    return null;
  }
  const { width, height } = highlight.viewport;
  const box = frameBox(highlight.box);
  const ring =
    showsRing(highlight) && highlight.point !== null
      ? html`<span
          class="ring"
          style="left: ${percent(highlight.point.x, width)}; top: ${percent(highlight.point.y, height)}"
        ></span>`
      : null;
  return html`<span
      class="frame${highlight.seen === "covered" ? " covered" : ""}"
      style="left: ${percent(box.left, width)}; top: ${percent(box.top, height)}; width: ${percent(box.width, width)}; height: ${percent(box.height, height)}"
    ></span
    >${ring}`;
}

/** The line under a screenshot whose element is not framed on it, or framed though another element covers it. */
function frameNote(highlight: Highlight | null): Html | null {
  switch (highlight?.seen) {
    case "gone":
      return html`<p class="frame-note">${WORDS.frameGone}</p>`;
    case "unplaced":
      return html`<p class="frame-note">${WORDS.frameUnplaced}</p>`;
    case "covered":
      return html`<p class="frame-note">${WORDS.frameCovered}</p>`;
    default:
      return null;
  }
}

/**
 * A step's screenshot, the frame over it, and `layer`, what the person drew on it; or why it has none. A click shows it
 * whole, another closes it.
 */
export function screenshot(
  step: Step,
  anchor: string,
  number: string,
  shot: ReportShot | null,
  layer: Html | null = null,
): Html {
  if (step.shot === null || shot === null) {
    return html`<p class="no-shot">
      ${WORDS.noShot}${step.shotError === null ? null : html` : ${step.shotError}`}
    </p>`;
  }
  const drawn = overlay(shot.overlay);
  const image = html`<img
    src="${shot.src}"
    alt="${WORDS.shotOf(number)}"
    loading="lazy"
    decoding="async"
  />`;
  return html`<figure class="shot" id="shot-${anchor}">
    <a class="zoom" href="#shot-${anchor}"><span class="picture">${image}${drawn}${layer}</span></a>
    <a class="unzoom" href="#step-${anchor}" aria-label="${WORDS.zoomOut}"></a>
    ${frameNote(step.highlight)}
    ${shot.embedded ? null : html`<figcaption>${shot.file}</figcaption>`}
  </figure>`;
}
