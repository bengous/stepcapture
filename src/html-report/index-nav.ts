// The index of the steps, beside them: the parts' titles and the steps in the story's order, each line a link to its
// step. While the page is edited, a line is dragged to move its step, and the steps set aside are listed under it,
// each with the button that shows it again.
import type { Session } from "../export/session.ts";
import { html } from "./html.ts";
import type { Html } from "./html.ts";
import { EDIT, WORDS } from "./labels.ts";
import { phasesOf } from "./phases.ts";
import { actionOf, recordedTitle, typedOf, whatOf } from "./step.ts";
import type { Story } from "./story.ts";

/** The steps set aside, while editing, each with the button that shows it again. */
function setAside(session: Session, story: Story): Html | null {
  if (story.removed.length === 0) {
    return null;
  }
  return html`<div class="set-aside edit-only">
    <h2>${EDIT.removed(story.removed.length)}</h2>
    ${story.removed.map((ref) => {
      const step = session.steps[ref];
      return step === undefined
        ? null
        : html`<button type="button" class="linkish" data-action="restore" data-ref="${ref}">
            ↺ ${ref + 1}. ${recordedTitle(step)}
          </button>`;
    })}
  </div>`;
}

/** The index of the steps on the left, with the parts' titles, and while editing, the steps set aside. */
export function indexNav(session: Session, story: Story): Html {
  const phases = phasesOf(story, session.steps);
  let number = 0;
  return html`<h2>${WORDS.index}</h2>
    <ol>
      ${story.items.map((item, at) => {
        if (item.type === "section") {
          return html`<li class="index-section" data-at="${at}" draggable="true">
            ${item.title}
          </li>`;
        }
        const step = session.steps[item.ref];
        if (step === undefined) {
          return null;
        }
        number += 1;
        return html`<li
          data-kind="${step.kind}"
          data-phase="${phases.get(item.ref) ?? "when"}"
          data-at="${at}"
          draggable="true"
        >
          <a href="#step-${item.ref + 1}"
            ><span class="index-number">${number}</span
            ><span class="index-action">${item.title === undefined ? actionOf(step) : "✎"}</span
            ><span class="index-what"
              >${item.title ?? whatOf(step)}${
                typedOf(step) === "" ? null : html` <span class="typed">→ ${typedOf(step)}</span>`
              }</span
            ></a
          >
        </li>`;
      })}
    </ol>
    ${setAside(session, story)}`;
}
