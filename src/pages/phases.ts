// The side panel groups the steps as a test reads: what sets the scene, what the tester does, what they check. Guessed
// from the steps alone, for the eye only: nothing of it is stored or exported.
import type { Step } from "../export/session.ts";

export type Phase = "given" | "when" | "then";

export const PHASE_NAMES: ReadonlyMap<Phase, string> = new Map([
  ["given", "Étant donné"],
  ["when", "Quand"],
  ["then", "Alors"],
]);

const pathOf = (url: string): string => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

const isPassword = (step: Step): boolean =>
  step.kind === "fill" && /\btype\s*=\s*["']?password\b/iu.test(step.target.description.openingTag);

/**
 * Each step's phase: an expected result is `then`; the first step sets the scene, and so does the whole first page when
 * a password is typed there and the recording goes on past it (a sign-in); everything else is `when`.
 */
export function phasesOf(steps: readonly Step[]): Phase[] {
  const first = steps[0];
  let firstPage = 0;
  if (first !== undefined) {
    const path = pathOf(first.url);
    while (
      firstPage < steps.length &&
      pathOf(steps[firstPage]?.url ?? "") === path &&
      !(firstPage > 0 && steps[firstPage]?.kind === "navigate")
    ) {
      firstPage += 1;
    }
  }
  const signIn =
    firstPage < steps.length && steps.slice(0, firstPage).some((step) => isPassword(step));
  return steps.map((step, index) =>
    step.kind === "expect"
      ? "then"
      : index === 0 || (signIn && index < firstPage)
        ? "given"
        : "when",
  );
}

/** A page opened by the click or the submit just before it: it says where that step led, not a step of its own. */
export function isArrival(steps: readonly Step[], index: number): boolean {
  const before = steps[index - 1];
  return (
    steps[index]?.kind === "navigate" && (before?.kind === "click" || before?.kind === "submit")
  );
}
