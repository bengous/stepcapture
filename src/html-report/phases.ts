// The phase of each step in a test written as "Given … When … Then …": guessed from the recording and the story's
// order, or chosen by the person; and a page opened by the click before it, which reads as one line.
import type { Step } from "../export/session.ts";
import { editStep, pageOf, shownSteps } from "./story.ts";
import type { Phase, Story } from "./story.ts";

const isPassword = (step: Step): boolean =>
  step.kind === "fill" && /\btype\s*=\s*["']?password\b/iu.test(step.target.description.openingTag);

/**
 * The phase each shown step takes when the person chose none: an expected result is a "then"; the opening of the
 * first page is a "given", and so is every step on the first page when a password is typed there and the scenario
 * goes on elsewhere (a sign-in prepares the test); the rest is a "when".
 */
export function guessPhases(story: Story, steps: readonly Step[]): ReadonlyMap<number, Phase> {
  const order = shownSteps(story).map(({ ref }) => ref);
  const first = order[0] === undefined ? undefined : steps[order[0]];
  const firstPage: number[] = [];
  for (const ref of order) {
    const step = steps[ref];
    if (
      step === undefined ||
      first === undefined ||
      pageOf(step.url) !== pageOf(first.url) ||
      (step.kind === "navigate" && firstPage.length > 0)
    ) {
      break;
    }
    firstPage.push(ref);
  }
  const signIn =
    order.length > firstPage.length &&
    firstPage.some((ref) => steps[ref] !== undefined && isPassword(steps[ref]));
  const guessed = new Map<number, Phase>();
  for (const [at, ref] of order.entries()) {
    const step = steps[ref];
    if (step?.kind === "expect") {
      guessed.set(ref, "then");
    } else if ((at === 0 && step?.kind === "navigate") || (signIn && firstPage.includes(ref))) {
      guessed.set(ref, "given");
    } else {
      guessed.set(ref, "when");
    }
  }
  return guessed;
}

/** Each shown step's phase: the person's, else the guessed one. */
export function phasesOf(story: Story, steps: readonly Step[]): ReadonlyMap<number, Phase> {
  const guessed = guessPhases(story, steps);
  return new Map(
    shownSteps(story).map(({ ref, phase }) => [ref, phase ?? guessed.get(ref) ?? "when"]),
  );
}

/**
 * A page opened right after a click or a submit, under no title of the person's: the result of that action rather
 * than an action of its own, which the report shows as one quiet line.
 */
export function isArrival(story: Story, steps: readonly Step[], index: number): boolean {
  const item = story.items[index];
  if (item?.type !== "step" || item.title !== undefined || steps[item.ref]?.kind !== "navigate") {
    return false;
  }
  for (let at = index - 1; at >= 0; at -= 1) {
    const before = story.items[at];
    if (before?.type === "step") {
      const kind = steps[before.ref]?.kind;
      return kind === "click" || kind === "submit";
    }
  }
  return false;
}

/**
 * Gives the step `ref` the phase `phase` the person chose. A phase equal to the guess is not kept as chosen: the step
 * then follows the guess when the story changes around it.
 */
export function choosePhase(
  story: Story,
  steps: readonly Step[],
  ref: number,
  phase: Phase,
): Story {
  const guessed = guessPhases(story, steps).get(ref);
  return editStep(story, ref, { phase: phase === guessed ? null : phase });
}
