// The head of the page: the scenario's name and summary, when it was recorded, what the page holds, and the two
// strips that give the steps at a glance, by kind and by phase. The page's script draws the name and the strips again
// when the person changes them.
import type { Session, Step } from "../export/session.ts";
import { html } from "./html.ts";
import type { Html } from "./html.ts";
import { EDIT, KINDS, phaseWords, WORDS } from "./labels.ts";
import { phasesOf } from "./phases.ts";
import { duration, recordedTitle } from "./step.ts";
import { COMMENT_LIMIT, shownSteps, TITLE_LIMIT } from "./story.ts";
import type { Phase, Story } from "./story.ts";

/** The scenario's name as the page shows it. */
export function titleOf(session: Session, story: Story): string {
  return story.title ?? (session.name === "" ? WORDS.unnamed : session.name);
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

/** The two strips under the title, by kind and by phase, and the key that counts them. */
export function overview(session: Session, story: Story): Html {
  const shown = shownSteps(story);
  const phases = phasesOf(story, session.steps);
  const kinds = new Map<Step["kind"], number>();
  const perPhase = new Map<Phase, number>();
  for (const { ref } of shown) {
    const kind = session.steps[ref]?.kind;
    if (kind !== undefined) {
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    const phase = phases.get(ref) ?? "when";
    perPhase.set(phase, (perPhase.get(phase) ?? 0) + 1);
  }
  return html`<ol class="strip" aria-hidden="true">
      ${shown.map(({ ref, title }) => {
        const step = session.steps[ref];
        return step === undefined
          ? null
          : html`<li data-kind="${step.kind}">
              <a href="#step-${ref + 1}" tabindex="-1" title="${title ?? recordedTitle(step)}"></a>
            </li>`;
      })}
    </ol>
    <ol class="strip phases" aria-hidden="true">
      ${shown.map(({ ref }) => html`<li data-phase="${phases.get(ref) ?? "when"}"></li>`)}
    </ol>
    <ul class="key">
      ${[...kinds].map(
        ([kind, count]) =>
          html`<li data-kind="${kind}">
            <span class="swatch"></span>${KINDS[kind]} <span class="count">${count}</span>
          </li>`,
      )}
      <li class="key-sep" aria-hidden="true">·</li>
      ${[...perPhase].map(
        ([phase, count]) =>
          html`<li data-phase="${phase}">
            <span class="swatch"></span>${phaseWords(phase).word}
            <span class="count">${count}</span>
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

/** The scenario's name and summary, as they read and as they are edited. */
export function heading(session: Session, story: Story): Html {
  const title = titleOf(session, story);
  return html`<h1 class="read-only">${title}</h1>
    <textarea
      class="title-input one-line edit-only"
      data-field="scenario"
      rows="1"
      maxlength="${TITLE_LIMIT}"
      aria-label="${EDIT.scenarioName}"
    >
${title}</textarea>
    ${story.summary === "" ? null : html`<p class="summary read-only">${story.summary}</p>`}
    <textarea
      class="summary-input edit-only"
      data-field="summary"
      rows="2"
      maxlength="${COMMENT_LIMIT}"
      placeholder="${EDIT.summary}"
      aria-label="${EDIT.summary}"
    >
${story.summary}</textarea>`;
}

/** The page's head: the scenario, when it was recorded, what the page holds, and the overview of the steps. */
export function cover(
  session: Session,
  story: Story,
  { linked, framed, timeZone }: { linked: boolean; framed: boolean; timeZone: string | undefined },
): Html {
  const shown = shownSteps(story).length;
  return html`<header class="cover">
    <div class="heading">${heading(session, story)}</div>
    <p class="when">
      ${dates(session, timeZone)}
      <span class="counted">${EDIT.counted(shown, story.removed.length)}</span>
    </p>
    ${
      session.maskValues
        ? html`<p class="mask"><strong>${WORDS.masked}.</strong> ${WORDS.maskedLong}</p>`
        : html`<p class="clear">${WORDS.clear}</p>`
    }
    ${linked ? html`<p class="linked">${WORDS.linked}</p>` : null} ${framed ? framesSwitch() : null}
    <div class="overview">${overview(session, story)}</div>
  </header>`;
}
