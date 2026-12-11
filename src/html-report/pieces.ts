// The list of steps, in the story's order: each part's title, a band where the phase changes, each step, and, while
// the page is edited, between them, the places where a part's title may be put. The page's script draws the list
// again from these pieces, reusing the steps it has already drawn.
import type { Session } from "../export/session.ts";
import { html } from "./html.ts";
import type { Html } from "./html.ts";
import { EDIT, phaseWords } from "./labels.ts";
import { areasOf } from "./marks.ts";
import type { Marks } from "./marks.ts";
import { isArrival, phasesOf } from "./phases.ts";
import type { ReportShot } from "./shot.ts";
import { stepSection } from "./step.ts";
import type { StepView } from "./step.ts";
import { TITLE_LIMIT } from "./story.ts";
import type { Phase, Story, StorySection } from "./story.ts";

/** A part's title, as it reads and as it is edited. */
function sectionBlock(item: StorySection): Html {
  return html`<div class="section" data-section="${item.id}">
    <h2 class="section-title read-only" id="part-${item.id}">${item.title}</h2>
    <div class="section-edit edit-only">
      <input
        class="section-input"
        data-field="section"
        maxlength="${TITLE_LIMIT}"
        value="${item.title}"
        aria-label="${EDIT.sectionTitle}"
      />
      <button type="button" class="icon" data-action="up" title="${EDIT.up}">↑</button>
      <button type="button" class="icon" data-action="down" title="${EDIT.down}">↓</button>
      <button type="button" class="icon danger" data-action="remove" title="${EDIT.removeSection}">
        ✕
      </button>
    </div>
  </div>`;
}

/** The band where the phase changes; while editing, what the phase holds, and dashed while it is the report's guess. */
function phaseBand(phase: Phase, chosen: boolean): Html {
  return html`<div class="phase-band${chosen ? "" : " guessed"}" data-phase="${phase}">
    <span class="phase-word">${phaseWords(phase).word}</span>
    <span class="phase-hint edit-only"
      >${phaseWords(phase).hint}${chosen ? "" : ` · ${EDIT.guessedHint}`}</span
    >
  </div>`;
}

/** Where a title may be put, between two items, while editing. */
function insertPoint(at: number): Html {
  return html`<div class="insert edit-only">
    <button type="button" class="linkish" data-action="section" data-at="${at}">
      ${EDIT.addSection}
    </button>
  </div>`;
}

/** The steps that show the same screenshot as the step `ref`, itself among them. */
export type Twins = (ref: number) => readonly number[];

const alone: Twins = (ref) => [ref];

/** The areas hidden on the steps `refs`, which show the same screenshot, in its pixels; `undefined` for none. */
export function areasFor(story: Story, refs: readonly number[]): Marks | undefined {
  const marks = story.items.flatMap((item) =>
    item.type === "step" && item.marks !== undefined && refs.includes(item.ref) ? [item.marks] : [],
  );
  const items = marks.flatMap((one) => areasOf(one));
  const [first] = marks;
  return first === undefined || items.length === 0
    ? undefined
    : { width: first.width, height: first.height, items };
}

/** One piece of the list of steps: a part's title, a phase's band, a place to insert a title, or a step. */
export type Piece =
  | { readonly kind: "insert"; readonly html: Html }
  | { readonly kind: "section"; readonly id: string; readonly html: Html }
  | { readonly kind: "band"; readonly html: Html }
  | { readonly kind: "step"; readonly view: StepView; readonly html: () => Html };

/**
 * The list of steps as pieces, in the order the page shows them. The page's script keeps the pieces it has already
 * drawn (a step and its screenshot) and draws only the others, so a step's HTML is made only when asked for.
 */
export function pieces(
  session: Session,
  story: Story,
  shots: readonly (ReportShot | null)[],
  twins: Twins = alone,
): readonly Piece[] {
  const phases = phasesOf(story, session.steps);
  const out: Piece[] = [];
  let last: Phase | null = null;
  let number = 0;
  for (const [at, item] of story.items.entries()) {
    out.push({ kind: "insert", html: insertPoint(at) });
    if (item.type === "section") {
      last = null;
      out.push({ kind: "section", id: item.id, html: sectionBlock(item) });
      continue;
    }
    const step = session.steps[item.ref];
    if (step === undefined) {
      continue;
    }
    number += 1;
    const phase = phases.get(item.ref) ?? "when";
    if (phase !== last) {
      out.push({ kind: "band", html: phaseBand(phase, item.phase !== undefined) });
      last = phase;
    }
    const view: StepView = {
      ref: item.ref,
      number,
      title: item.title,
      comment: item.comment,
      phase,
      chosen: item.phase !== undefined,
      arrival: isArrival(story, session.steps, at),
      marks: item.marks,
      areas: areasFor(story, twins(item.ref)),
    };
    out.push({
      kind: "step",
      view,
      html: () => stepSection(step, view, session.startedAt, shots[item.ref] ?? null),
    });
  }
  out.push({ kind: "insert", html: insertPoint(story.items.length) });
  return out;
}

/** How a step set aside is drawn: as recorded, hidden. */
export function setAsideView(ref: number): StepView {
  return {
    ref,
    number: 0,
    title: undefined,
    comment: undefined,
    phase: "when",
    chosen: false,
    arrival: false,
    marks: undefined,
    areas: undefined,
  };
}

/** A step set aside: in the page, so that it can be shown again and its screenshot is kept, but hidden. */
export function setAsideStep(
  session: Session,
  ref: number,
  shots: readonly (ReportShot | null)[],
): Html | null {
  const step = session.steps[ref];
  return step === undefined
    ? null
    : stepSection(step, setAsideView(ref), session.startedAt, shots[ref] ?? null);
}
