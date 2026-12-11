// What the report exports of the recording as the person shaped it: `steps.md` and `steps.json` in the story's
// order, with its parts, phases, titles, comments and the marks drawn on its screenshots. The zip's own `steps.md` and `steps.json` stay the recording
// as it was: these are made from the page, when the person asks for them.
import { maskLine, recordedLine, STEP_GUIDE, stepMarkdown } from "../export/report.ts";
import type { StepFiles } from "../export/report.ts";
import type { Session, Step } from "../export/session.ts";
import { titleOf } from "./cover.ts";
import { drawnMarks } from "./marks.ts";
import type { Mark, Marks } from "./marks.ts";
import { phasesOf } from "./phases.ts";
import { expectedOf } from "./step.ts";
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
  /** The arrows, frames and texts on its screenshot; an area hidden is in the report's image, not here. */
  readonly marks: Marks | null;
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
        marks: drawnMarks(item.marks) ?? null,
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
      steps: shaped(session, story).map(
        ({ ref, step, phase, chosen, part, title, comment, marks }) => ({
          ...step,
          recordedIndex: ref + 1,
          phase,
          phaseGuessed: !chosen,
          part,
          stepTitle: title,
          comment,
          marks,
        }),
      ),
      removedSteps: story.removed.flatMap((ref) => {
        const step = session.steps[ref];
        return step === undefined ? [] : [{ ...step, recordedIndex: ref + 1 }];
      }),
    },
    null,
    2,
  )}\n`;
}

const point = (x: number, y: number): string => `(${String(x)}, ${String(y)})`;

/** A mark in words, in the screenshot's pixels. */
function markWords(mark: Mark): string {
  switch (mark.kind) {
    case "arrow":
      return `arrow from ${point(mark.x1, mark.y1)} to ${point(mark.x2, mark.y2)}`;
    case "label":
      return `text ${JSON.stringify(mark.text)} at ${point(mark.x, mark.y)}`;
    default:
      return `frame ${String(mark.w)} × ${String(mark.h)} at ${point(mark.x, mark.y)}`;
  }
}

/** The marks on a step's screenshot, as a line of `steps.md`; none when it has none. */
const marksLines = (marks: Marks | null): string[] =>
  marks === null
    ? []
    : [
        `- marks (person) on the ${String(marks.width)} × ${String(marks.height)} screenshot: ${marks.items.map((mark) => markWords(mark)).join("; ")}`,
      ];

/** What the person added to a step, as lines under its heading in `steps.md`; `at` is its place, from 0. */
function addedLines(one: Shaped, at: number): string[] {
  return [
    `- phase: ${one.phase}${one.chosen ? "" : " (guessed)"}`,
    ...(one.comment === null ? [] : [`- comment (person): ${one.comment.replaceAll("\n", " ")}`]),
    ...marksLines(one.marks),
    ...(one.ref === at ? [] : [`- recorded as step ${String(one.ref + 1)}`]),
  ];
}

/** What heads a step in the edited `steps.md`: the person's title, else the result the tester expected; `""` for none. */
const heading = (one: Shaped): string => one.title ?? expectedOf(one.step);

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
    `${recordedLine(session)}, then shaped in its report: ${String(steps.length)} of the ${String(session.steps.length)} recorded steps, in the order the person chose, grouped in parts, each in a phase (given: where the test starts; when: what the tester does; then: what must show). A phase the person did not choose was guessed.`,
    STEP_GUIDE,
    "The images it names are the export's files: keep this file in the folder the export's zip was extracted to.",
    maskLine(session),
  ];
  const sections: string[] = [header.join("\n")];
  let part: string | null = null;
  for (const [at, one] of steps.entries()) {
    if (one.part !== null && one.part !== part) {
      sections.push(`## Part: ${one.part}`);
    }
    part = one.part;
    sections.push(
      stepMarkdown(one.step, String(at + 1), files[one.ref] ?? null, {
        ...(heading(one) === "" ? {} : { title: heading(one) }),
        added: addedLines(one, at),
      }),
    );
  }
  if (story.removed.length > 0) {
    sections.push(
      `Set aside by the person, not part of the scenario: recorded steps ${story.removed.map((ref) => String(ref + 1)).join(", ")}.`,
    );
  }
  return `${sections.join("\n\n")}\n`;
}
