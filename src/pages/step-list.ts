// The steps as the popup and the side panel list them, each with its button to delete it; the side panel also groups
// them by phase and shows the last screenshot.
import type { Step } from "../export/session.ts";
import { phaseWords } from "../html-report/labels.ts";
import { isArrival, phasesOf } from "../html-report/phases.ts";
import { storyOf } from "../html-report/story.ts";
import { stepLine, verbOf } from "./step-line.ts";

/** Deletes the step at `index`, as the service worker is asked to. */
export type Remove = (index: number) => void;

function stepItem(step: Step, index: number, remove: Remove, arrival: boolean): HTMLLIElement {
  const item = document.createElement("li");
  item.className = arrival ? "step arrival" : "step";
  const kind = document.createElement("span");
  kind.className = "kind";
  kind.dataset["kind"] = step.kind;
  kind.textContent = verbOf(step);
  const { what, detail } = stepLine(step);
  const text = document.createElement("span");
  text.className = "what";
  text.textContent = what;
  if (detail !== "") {
    const sub = document.createElement("span");
    sub.className = "detail";
    sub.textContent = detail;
    text.append(sub);
  }
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "×";
  button.title = `Supprimer l'étape ${String(index + 1)}`;
  button.addEventListener("click", () => {
    remove(index);
  });
  item.append(kind, text, button);
  return item;
}

/** The popup's list: one line per step. */
export function stepItems(steps: readonly Step[], remove: Remove): HTMLLIElement[] {
  return steps.map((step, index) => stepItem(step, index, remove, false));
}

/**
 * The side panel's list: the steps under the band of each phase they fall in, and a page a click led to set back, as
 * the report shows a recording nobody edited (`src/html-report/phases.ts`), guessed from the steps alone.
 */
export function phasedItems(steps: readonly Step[], remove: Remove): HTMLLIElement[] {
  const story = storyOf(steps);
  const phases = phasesOf(story, steps);
  return steps.flatMap((step, index) => {
    const phase = phases.get(index) ?? "when";
    const item = stepItem(step, index, remove, isArrival(story, steps, index));
    if (index > 0 && phases.get(index - 1) === phase) {
      return [item];
    }
    const band = document.createElement("li");
    band.className = "phase";
    band.dataset["phase"] = phase;
    band.textContent = phaseWords(phase).word;
    return [band, item];
  });
}

/**
 * Shows in `figure` the screenshot of the last step that has one, read from storage as the service worker keeps it,
 * captioned with the number that step has in `steps`. The image is read again only when the last screenshot is
 * another one: a deletion before it renumbers the caption alone.
 */
export function lastShotIn(figure: HTMLElement): (steps: readonly Step[]) => Promise<void> {
  const caption = document.createElement("figcaption");
  let shown: string | null = null;
  // Renders overlap while an image is read: only the last one asked shows.
  let latest = 0;
  return async (steps) => {
    latest += 1;
    const asked = latest;
    const index = steps.findLastIndex((step) => step.shot !== null);
    const step = steps[index];
    const key = step?.shot ?? null;
    if (step === undefined || key === null) {
      figure.hidden = true;
      shown = null;
      return;
    }
    if (key !== shown) {
      const stored: Record<string, unknown> = await chrome.storage.local.get(key);
      const url = stored[key];
      if (asked !== latest || typeof url !== "string" || !url.startsWith("data:image/")) {
        return;
      }
      shown = key;
      const image = document.createElement("img");
      image.src = url;
      image.alt = "";
      figure.replaceChildren(image, caption);
    }
    caption.textContent = `Capture de l'étape ${String(index + 1)} : ${verbOf(step)} ${stepLine(step).what}`;
    figure.hidden = false;
  };
}
