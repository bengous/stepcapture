// What the page's script reads from the page it runs in: the recording, the story, the screenshots, its stylesheets,
// its own text and hash. It writes the page again from these and nothing else.
//
// `steps.json` is read as the export wrote it, without a schema: the page holds no zod, and what it reads is drawn
// through the templates, which escape every value.
import type { StepFiles } from "../../export/report.ts";
import type { Session } from "../../export/session.ts";
import type { Twins } from "../hidden.ts";
import type { PageScript } from "../page.ts";
import { reportShot } from "../shot.ts";
import type { ReportShot } from "../shot.ts";
import { readStory, storyOf } from "../story.ts";
import type { Story } from "../story.ts";

/** A step of `steps.json`: the recording's step, with its image files' names. */
type JsonStep = Session["steps"][number] & { readonly framedShot?: string | null };

export interface PageData {
  /** `steps.json` as the export wrote it, kept as it is. */
  readonly json: string;
  readonly recorded: Readonly<Record<string, unknown>>;
  readonly session: Session;
  readonly story: Story;
  readonly shots: readonly (ReportShot | null)[];
  /** Each step's screenshot as a data URL, as the page was opened, `null` for one that is a file beside it. */
  readonly images: readonly (string | null)[];
  /** The steps that show the same screenshot as a step. */
  readonly twins: Twins;
  /** Each step's image files, for `steps.md`. */
  readonly files: readonly (StepFiles | null)[];
  readonly sheets: readonly [theme: string, report: string];
  readonly script: PageScript;
  readonly version: string;
}

function textOf(id: string): string {
  const element = document.querySelector(`#${id}`);
  if (element === null) {
    throw new Error(`The page has no #${id}.`);
  }
  return element.textContent ?? "";
}

/** The `src` of a step's screenshot in the page; `null` for none. */
const srcOf = (ref: number): string | null =>
  document.querySelector(`#shot-${String(ref + 1)} img`)?.getAttribute("src") ?? null;

/** For each step, the steps whose screenshot is the same image, read once: a hidden area applies to all of them. */
function twinsOf(sources: readonly (string | null)[]): Twins {
  const groups = new Map<string, number[]>();
  for (const [ref, src] of sources.entries()) {
    if (src !== null) {
      groups.set(src, [...(groups.get(src) ?? []), ref]);
    }
  }
  return (ref) => groups.get(sources[ref] ?? "") ?? [ref];
}

/** A screenshot as the page shows it: its `src`, inside the page or the file beside it. */
function shotOf(step: JsonStep, src: string | null): ReportShot | null {
  if (step.shot === null || src === null) {
    return null;
  }
  const framed = step.framedShot ?? null;
  // The page draws the frame over a screenshot as taken, when the framed copy is a file of its own.
  const overlay = framed !== null && framed !== step.shot ? (step.highlight ?? null) : null;
  return reportShot(step.shot, src.startsWith("data:") ? src : null, overlay);
}

export function readPage(): PageData {
  const json = textOf("stepcapture-steps");
  const recorded = JSON.parse(json) as Record<string, unknown>;
  // The export's own steps.json, read with no schema (the page holds no zod) and drawn only through the templates.
  const session = recorded as unknown as Session;
  const steps = session.steps as readonly JsonStep[];
  const storyText = document.querySelector("#stepcapture-story")?.textContent ?? null;
  const story =
    storyText === null ? storyOf(steps) : readStory(JSON.parse(storyText), steps.length);
  const policy =
    document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content") ??
    "";
  const hash = /'sha256-([^']+)'/u.exec(policy)?.[1] ?? "";
  const sources = steps.map((_, ref) => srcOf(ref));
  const generator = document.querySelector('meta[name="generator"]')?.getAttribute("content") ?? "";
  return {
    json: json.trim(),
    recorded,
    session,
    story,
    shots: steps.map((step, ref) => shotOf(step, sources[ref] ?? null)),
    images: sources.map((src) => (src?.startsWith("data:") === true ? src : null)),
    twins: twinsOf(sources),
    files: steps.map((step) =>
      step.shot === null ? null : { shot: step.shot, framed: step.framedShot ?? null },
    ),
    sheets: [textOf("stepcapture-theme").trim(), textOf("stepcapture-style").trim()],
    script: { code: textOf("stepcapture-editor"), hash },
    version: generator.replace(/^Stepcapture /u, ""),
  };
}
