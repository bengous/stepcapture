// One step of the report: what the tester did and on what, where, the value or the expected result, the screenshot,
// and, folded, what automating it needs.
import { pathOf } from "../export/report.ts";
import type { Step } from "../export/session.ts";
import { automation } from "./automation.ts";
import { contextText } from "./context.ts";
import type { Areas } from "./hidden.ts";
import { html } from "./html.ts";
import type { Content, Html } from "./html.ts";
import { ACTIONS, EDIT, phaseWords, WORDS } from "./labels.ts";
import { marksLayer, markTools } from "./mark-view.ts";
import type { Marks } from "./marks.ts";
import { screenshot } from "./shot.ts";
import type { ReportShot } from "./shot.ts";
import { COMMENT_LIMIT, PHASES, TITLE_LIMIT } from "./story.ts";
import type { Phase } from "./story.ts";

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
  /** What the person drew on its screenshot. */
  readonly marks: Marks | undefined;
  /** The areas hidden on its screenshot, from any step that shows it. */
  readonly areas: Areas | undefined;
}

type ElementStep = Extract<Step, { readonly target: object }>;

export function actionOf(step: Step): string {
  return step.kind === "check" && step.target.state.checked === false
    ? ACTIONS.uncheck
    : ACTIONS[step.kind];
}

/** The result the tester expected, in their words, which titles an `expect` step; `""` for none. */
export function expectedOf(step: Step): string {
  return step.kind === "expect" ? step.note.trim() : "";
}

/** The element a step acted on, as a tester names it: its name, else its label, else its text, else its role or tag. */
function elementName({ description }: ElementStep["target"]): string {
  const { name, label, text, role, tag } = description;
  return [name, label, text].find((part) => part.trim() !== "") ?? (role || tag);
}

/** What a step is about, in a few words: the page opened, the result expected, or the element acted on. */
export function whatOf(step: Step): string {
  if (step.kind === "navigate") {
    return pathOf(step.url);
  }
  return expectedOf(step) || elementName(step.target);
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

/** The value a step typed or chose, as the recording holds it (masked when the mask hid it); `""` for none. */
export function typedOf(step: Step): string {
  return step.kind === "fill" || step.kind === "select" ? (step.target.state.value ?? "") : "";
}

/** What the tester did on which element, and the value typed: `Saisir « Username » textbox → standard_user`. */
function acted(step: ElementStep): Html {
  const { role, tag, name, label, text } = step.target.description;
  const named = [name, label, text].some((part) => part.trim() !== "");
  const typed = typedOf(step);
  return html`<span class="action">${actionOf(step)}</span> ${
      named ? html`<span class="what">« ${elementName(step.target)} »</span> ` : null
    }<span class="role">${role || tag}</span>${
      typed === "" ? null : html` <span class="typed">→ ${typed}</span>`
    }`;
}

function headline(step: Step): Html {
  if (step.kind === "navigate") {
    return html`<span class="action">${actionOf(step)}</span>
      <span class="what">${pathOf(step.url)}</span>`;
  }
  const expected = expectedOf(step);
  return expected === ""
    ? acted(step)
    : html`<span class="expected-label">${WORDS.expected}</span> ${expected}`;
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

/** The original title of a step: what the tester did and on what. */
export function recordedTitle(step: Step): string {
  if (step.kind === "navigate") {
    return `${actionOf(step)} ${whatOf(step)}`;
  }
  return expectedOf(step) || `${actionOf(step)} « ${elementName(step.target)} »`;
}

/** The controls of a step while the page is edited: hidden while it is read, and on paper. */
function editBar(view: StepView): Html {
  return html`<div class="edit-bar edit-only">
    <span class="handle" draggable="true" title="${EDIT.handle}" aria-hidden="true">⋮⋮</span>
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
  return html`<textarea
      class="rename one-line edit-only"
      data-field="title"
      rows="1"
      maxlength="${TITLE_LIMIT}"
      placeholder="${recorded}"
      aria-label="${EDIT.stepTitle}"
    >
${view.title ?? ""}</textarea>
    <p class="field-hint edit-only">${EDIT.renameHint}</p>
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
        ? html`<h2 class="headline${expectedOf(step) === "" ? "" : " expected"} read-only">
            ${headline(step)}
          </h2>`
        : html`<h2 class="headline custom read-only">${view.title}</h2>
            <p class="was">${EDIT.wasTitle(recorded)}</p>`
    }`;
}

/** Where the element was, and for a result the tester expected, which titles the step, the element checked. */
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
    expectedOf(step) === "" || step.kind === "navigate"
      ? null
      : html`<p class="checked-on">${acted(step)}</p>`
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
      maxlength="${COMMENT_LIMIT}"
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
      ${comment(view)} ${screenshot(step, anchor, number, shot, marksLayer(view))}
      ${shot === null || step.shot === null ? null : markTools(view, shot.embedded)}
      ${step.kind === "navigate" ? null : automation(step.target)}
    </div>
  </article>`;
}
