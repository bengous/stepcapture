// One step of the report: what the tester did and on what, where, the value or the expected result, the screenshot,
// and, folded, what automating it needs.
import { pathOf } from "../export/report.ts";
import type { Highlight, Step } from "../export/session.ts";
import { frameBox, isFramed, showsRing } from "../screenshots/highlight.ts";
import { automation } from "./automation.ts";
import { contextText } from "./context.ts";
import { html, imageDataUrl } from "./html.ts";
import type { Content, Html } from "./html.ts";
import { ACTIONS, EDIT, phaseWords, WORDS } from "./labels.ts";
import { PHASES } from "./story.ts";
import type { Phase } from "./story.ts";

/** A step's screenshot as the report shows it: its file in the export, and the `src` the page loads it from. */
export interface ReportShot {
  readonly file: string;
  readonly src: Html;
  /** Whether `src` is the image itself, or its file beside the page. */
  readonly embedded: boolean;
  /** The frame the page draws over the image, which is the screenshot as taken; `null` for none. */
  readonly overlay: Highlight | null;
}

/** How the report shows one step of its story. */
export interface StepView {
  /** The step's index in `steps.json`: its anchors (`#step-N`, N from 1) follow it wherever it is moved. */
  readonly ref: number;
  /** Its place among the steps shown, from 1. */
  readonly number: number;
  readonly title: string | undefined;
  readonly comment: string | undefined;
  readonly phase: Phase;
  /** Whether the person chose the phase, rather than the report guessing it. */
  readonly chosen: boolean;
  /** A page opened by the click before it, shown as one line while reading. */
  readonly arrival: boolean;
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

type ElementStep = Extract<Step, { readonly target: object }>;

export function actionOf(step: Step): string {
  return step.kind === "check" && step.target.state.checked === false
    ? ACTIONS.uncheck
    : ACTIONS[step.kind];
}

/** What a step acted on, as a tester names it: its name, else its label, else its text, else its role or tag. */
export function whatOf(step: Step): string {
  if (step.kind === "navigate") {
    return pathOf(step.url);
  }
  const { name, label, text, role, tag } = step.target.description;
  return [name, label, text].find((part) => part.trim() !== "") ?? (role || tag);
}

const two = (value: number): string => String(value).padStart(2, "0");

/** A length of time in words: `20 s`, `4 min 05 s`, `1 h 02 min`. */
export function duration(seconds: number): string {
  if (seconds < 60) {
    return `${String(seconds)} s`;
  }
  if (seconds < 3600) {
    return `${String(Math.floor(seconds / 60))} min ${two(seconds % 60)} s`;
  }
  return `${String(Math.floor(seconds / 3600))} h ${two(Math.floor((seconds % 3600) / 60))} min`;
}

/** Time since the recording started, `+m:ss` or `+h:mm:ss`; `null` when either date is not one. */
export function elapsed(startedAt: string, at: string): string | null {
  const seconds = Math.floor((Date.parse(at) - Date.parse(startedAt)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0
    ? `+${String(hours)}:${two(minutes)}:${two(seconds % 60)}`
    : `+${String(minutes)}:${two(seconds % 60)}`;
}

function headline(step: Step): Html {
  if (step.kind === "navigate") {
    return html`<span class="action">${actionOf(step)}</span>
      <span class="what">${pathOf(step.url)}</span>`;
  }
  const { role, tag, name, label, text } = step.target.description;
  const named = [name, label, text].some((part) => part.trim() !== "");
  return html`<span class="action">${actionOf(step)}</span> ${
      named ? html`<span class="what">« ${whatOf(step)} »</span> ` : null
    }<span class="role">${role || tag}</span>`;
}

/** A labelled line; left out when its value is empty. */
const line = (term: string, value: Content, kind = ""): Html | null =>
  value === "" || value === null
    ? null
    : html`<div class="${kind}">
        <dt>${term}</dt>
        <dd>${value}</dd>
      </div>`;

function valueLine(step: ElementStep): Html | null {
  const { value, checked } = step.target.state;
  switch (step.kind) {
    case "fill":
      return value === null ? null : line(WORDS.value, html`<q>${value}</q>`, "value");
    case "select":
      return value === null ? null : line(WORDS.option, html`<q>${value}</q>`, "value");
    case "check":
      return line(WORDS.value, checked === true ? WORDS.checked : WORDS.unchecked, "value");
    default:
      return null;
  }
}

/** What an `expect` step found on the page: its visibility, whether it is enabled, its value, its text. */
function observed({ state }: ElementStep["target"]): Html {
  const seen = [
    state.visible ? WORDS.visible : WORDS.hidden,
    state.disabled ? WORDS.disabled : WORDS.enabled,
    state.checked === null ? "" : state.checked ? WORDS.checked : WORDS.unchecked,
  ].filter((fact) => fact !== "");
  return html`${seen.join(", ")}${
    state.value === null ? null : html`, ${WORDS.value.toLowerCase()} <q>${state.value}</q>`
  }${state.text === "" ? null : html`, ${WORDS.text} <q>${state.text}</q>`}`;
}

function facts(step: Step): Html {
  const page = html`<span class="path">${pathOf(step.url)}</span>${
      step.title === "" ? null : html` <span class="page-title">« ${step.title} »</span>`
    }`;
  const element = step.kind === "navigate" ? null : step;
  return html`<dl class="lines">
    ${element === null ? null : valueLine(element)}
    ${step.kind === "navigate" ? line(WORDS.pageTitle, step.title) : line(WORDS.page, page)}
    ${step.frameUrl === null ? null : line(WORDS.frame, step.frameUrl)}
    ${step.kind === "expect" ? line(WORDS.observed, observed(step.target), "observed") : null}
    ${step.kind === "expect" ? null : line(WORDS.note, step.note, "note")}
  </dl>`;
}

/** A length in percent of `whole`, for a style the image's size scales. */
const percent = (part: number, whole: number): string =>
  `${String(Math.round((part / whole) * 100_000) / 1000)}%`;

/** The frame, and the ring where the click landed, drawn over the screenshot as taken, as the framed image has them. */
function overlay(highlight: Highlight | null): Html | null {
  if (!isFramed(highlight) || highlight.viewport.width <= 0 || highlight.viewport.height <= 0) {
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

function screenshot(step: Step, anchor: string, number: string, shot: ReportShot | null): Html {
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
    <a class="zoom" href="#shot-${anchor}"
      >${drawn === null ? image : html`<span class="framed">${image}${drawn}</span>`}</a
    >
    <a class="unzoom" href="#step-${anchor}" aria-label="${WORDS.zoomOut}"></a>
    ${frameNote(step.highlight)}
    ${shot.embedded ? null : html`<figcaption>${shot.file}</figcaption>`}
  </figure>`;
}

/** The original title of a step: what the tester did and on what. */
export function recordedTitle(step: Step): string {
  return step.kind === "navigate"
    ? `${actionOf(step)} ${whatOf(step)}`
    : `${actionOf(step)} « ${whatOf(step)} »`;
}

/** The controls of a step while the page is edited: hidden while it is read, and on paper. */
function editBar(view: StepView): Html {
  return html`<div class="edit-bar edit-only">
    <span class="handle" title="${EDIT.handle}" aria-hidden="true">⋮⋮</span>
    <button type="button" class="icon" data-action="up" title="${EDIT.up}">↑</button>
    <button type="button" class="icon" data-action="down" title="${EDIT.down}">↓</button>
    <span class="seg phases" role="group" aria-label="${EDIT.phase}"
      >${PHASES.map(
        (phase) =>
          html`<button
            type="button"
            data-action="phase"
            data-phase="${phase}"
            aria-pressed="${String(view.phase === phase)}"
            class="${view.phase === phase && !view.chosen ? "guessed" : ""}"
            title="${view.phase === phase && !view.chosen ? `${phaseWords(phase).word} (${EDIT.guessed})` : phaseWords(phase).word}"
          >
            ${phaseWords(phase).word}
          </button>`,
      )}</span
    >
    <span class="grow"></span>
    <button type="button" class="icon danger" data-action="remove" title="${EDIT.removeStep}">
      ✕ ${EDIT.remove}
    </button>
  </div>`;
}

/** A step's title as it reads, the person's or the recorded one, its field while editing, and an arrival's line. */
function titles(step: Step, view: StepView, anchor: string): Html {
  const recorded = recordedTitle(step);
  return html`<input
      class="rename edit-only"
      data-field="title"
      value="${view.title ?? ""}"
      placeholder="${EDIT.rename(recorded)}"
      aria-label="${EDIT.stepTitle}"
    />
    ${
      view.arrival
        ? html`<p class="arrival-line read-only">
            → ${EDIT.arrivedAt} <span class="path">${pathOf(step.url)}</span>${
              step.title === "" ? null : html` « ${step.title} »`
            }
            <a href="#shot-${anchor}">${EDIT.showShot}</a>
          </p>`
        : null
    }
    ${
      view.title === undefined
        ? html`<h2 class="headline read-only">${headline(step)}</h2>`
        : html`<h2 class="headline custom read-only">${view.title}</h2>
            <p class="was">${EDIT.wasTitle(recorded)}</p>`
    }`;
}

/** Where the element was, and the result the tester expected. */
function whereAndExpected(step: Step): Html {
  const context = step.kind === "navigate" ? [] : step.target.context;
  return html`${
    context.length === 0
      ? null
      : html`<p class="where">
          ${context.map(
            (one, index) =>
              html`${index === 0 ? null : html`<span class="sep"> › </span>`}${contextText(one)}`,
          )}
        </p>`
  }
  ${
    step.kind === "expect" && step.note !== ""
      ? html`<blockquote class="expected">
          <p><span class="expected-label">${WORDS.expected}</span> ${step.note}</p>
        </blockquote>`
      : null
  }`;
}

/** The person's comment, as it reads and as it is edited. */
function comment(view: StepView): Html {
  return html`${
      view.comment === undefined
        ? null
        : html`<aside class="comment read-only">
            <span class="comment-label">${EDIT.comment}</span> ${view.comment}
          </aside>`
    }
    <textarea
      class="comment-input edit-only"
      data-field="comment"
      rows="2"
      placeholder="${EDIT.commentHint}"
      aria-label="${EDIT.comment}"
    >
${view.comment ?? ""}</textarea>`;
}

/** The section of one step. */
export function stepSection(
  step: Step,
  view: StepView,
  startedAt: string,
  shot: ReportShot | null,
): Html {
  const anchor = String(view.ref + 1);
  const number = String(view.number);
  const since = elapsed(startedAt, step.at);
  return html`<article
    class="step${view.arrival ? " arrival" : ""}"
    id="step-${anchor}"
    data-kind="${step.kind}"
    data-phase="${view.phase}"
    data-ref="${view.ref}"
  >
    <div class="mark">
      <a class="number" href="#step-${anchor}">${number}</a>
      ${since === null ? null : html`<span class="elapsed" title="${WORDS.elapsed}">${since}</span>`}
    </div>
    <div class="content">
      ${editBar(view)} ${titles(step, view, anchor)} ${whereAndExpected(step)} ${facts(step)}
      ${comment(view)} ${screenshot(step, anchor, number, shot)}
      ${step.kind === "navigate" ? null : automation(step.target)}
    </div>
  </article>`;
}
