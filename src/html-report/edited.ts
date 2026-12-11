// What the report exports of the recording as the person shaped it: `steps.md` and `steps.json` in the story's
// order, with its parts, phases, titles and comments. The zip's own `steps.md` and `steps.json` stay the recording
// as it was: these are made from the page, when the person asks for them.
import { stepMarkdown } from "../export/report.ts";
import type { StepFiles } from "../export/report.ts";
import type { Session, Step } from "../export/session.ts";
import { titleOf } from "./cover.ts";
import { phasesOf } from "./story.ts";
import type { Phase, Story } from "./story.ts";

/** A shown step with what the story says of it, in order. */
interface Shaped {
  readonly ref: number;
  readonly step: Step;
  readonly phase: Phase;
  readonly chosen: boolean;
  readonly part: string | null;
  readonly title: string | null;
  readonly comment: string | null;
}

function shaped(session: Session, story: Story): readonly Shaped[] {
  const phases = phasesOf(story, session.steps);
  const out: Shaped[] = [];
  let part: string | null = null;
  for (const item of story.items) {
    if (item.type === "section") {
      part = item.title;
      continue;
    }
    const step = session.steps[item.ref];
    if (step !== undefined) {
      out.push({
        ref: item.ref,
        step,
        phase: phases.get(item.ref) ?? "when",
        chosen: item.phase !== undefined,
        part,
        title: item.title ?? null,
        comment: item.comment ?? null,
      });
    }
  }
  return out;
}

/**
 * `steps.json` as the person shaped it: the recording's own fields, `name` as the person wrote it, a `summary`, the
 * steps shown in the person's order, each with what the story adds, and the steps set aside in `removedSteps`. It is
 * still a `steps.json`: `bun run replay` reads its `steps`, in this order.
 */
export function editedJson(
  recorded: Readonly<Record<string, unknown>>,
  session: Session,
  story: Story,
): string {
  return `${JSON.stringify(
    {
      ...recorded,
      name: titleOf(session, story),
      summary: story.summary,
      steps: shaped(session, story).map(({ ref, step, phase, chosen, part, title, comment }) => ({
        ...step,
        recordedIndex: ref + 1,
        phase,
        phaseGuessed: !chosen,
        part,
        stepTitle: title,
        comment,
      })),
      removedSteps: story.removed.flatMap((ref) => {
        const step = session.steps[ref];
        return step === undefined ? [] : [{ ...step, recordedIndex: ref + 1 }];
      }),
    },
    null,
    2,
  )}\n`;
}

/** `steps.md` as the person shaped it; `files` names each step's images, by its index in `steps.json`. */
export function editedMarkdown(
  session: Session,
  story: Story,
  files: readonly (StepFiles | null)[],
): string {
  const steps = shaped(session, story);
  const header = [
    `# Scenario: ${titleOf(session, story)}`,
    "",
    ...(story.summary === "" ? [] : [story.summary, ""]),
    `Recorded by a tester in the browser, ${session.startedAt} to ${session.endedAt ?? "still recording"}, then shaped in its report: ${String(steps.length)} of the ${String(session.steps.length)} recorded steps, in the order the person chose, grouped in parts, each in a phase (given: where the test starts; when: what the tester does; then: what must show). A phase the person did not choose was guessed.`,
    session.maskValues
      ? "Typed values were masked at capture."
      : "Passwords were masked at capture; other values are as typed.",
  ];
  const sections: string[] = [header.join("\n")];
  let part: string | null = null;
  for (const [at, one] of steps.entries()) {
    if (one.part !== null && one.part !== part) {
      sections.push(`## Part: ${one.part}`);
    }
    part = one.part;
    const lines = stepMarkdown(one.step, String(at + 1), files[one.ref] ?? null).split("\n");
    const added = [
      `- phase: ${one.phase}${one.chosen ? "" : " (guessed)"}`,
      ...(one.title === null ? [] : [`- title (person): ${one.title}`]),
      ...(one.comment === null ? [] : [`- comment (person): ${one.comment.replaceAll("\n", " ")}`]),
      ...(one.ref === at ? [] : [`- recorded as step ${String(one.ref + 1)}`]),
    ];
    // After the heading and its blank line.
    lines.splice(2, 0, ...added);
    sections.push(lines.join("\n"));
  }
  if (story.removed.length > 0) {
    sections.push(
      `Set aside by the person, not part of the scenario: recorded steps ${story.removed.map((ref) => String(ref + 1)).join(", ")}.`,
    );
  }
  return `${sections.join("\n\n")}\n`;
}
