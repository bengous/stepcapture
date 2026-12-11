import { cut } from "../element/describe.ts";
import type { Card } from "../messages.ts";
import type { ImageFormat } from "../settings/defaults.ts";
import type { ElementDraft, ElementStepKind, Highlight, Session, Step } from "./session.ts";

type StepTarget = ElementDraft["target"];

export function shotFile(index: number, format: ImageFormat): string {
  return `step-${String(index + 1).padStart(2, "0")}.${format === "png" ? "png" : "jpg"}`;
}

/** The screenshot with the step's element framed, beside the one as taken. */
export function framedFile(index: number, format: ImageFormat): string {
  return `step-${String(index + 1).padStart(2, "0")}-framed.${format === "png" ? "png" : "jpg"}`;
}

/** A step's image files in the export: its screenshot, and the one with its element framed, or `null`. */
export interface StepFiles {
  readonly shot: string;
  readonly framed: string | null;
}

/** A folder name for the export: the start time and the scenario's name, safe on Windows. */
export function folderName(session: Pick<Session, "startedAt" | "name">): string {
  const stamp = session.startedAt.slice(0, 19).replaceAll(":", "-").replace("T", "_");
  const slug = session.name
    .normalize("NFD")
    .replaceAll(/[̀-ͯ]/gu, "")
    .toLowerCase()
    .replaceAll(/[^\da-z]+/gu, "-")
    .replaceAll(/^-|-$/gu, "")
    .slice(0, 40);
  return slug === "" ? stamp : `${stamp}_${slug}`;
}

export function pathOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url;
  }
}

function whatOf({ role, tag, name }: StepTarget["description"]): string {
  return [role || tag, name === "" ? "" : `"${name}"`].filter((part) => part !== "").join(" ");
}

function headline(step: Step): string {
  if (step.kind === "navigate") {
    return `navigate to ${pathOf(step.url)}`;
  }
  const what = whatOf(step.target.description);
  // `kind` is `check` either way in steps.json, where `checked` says the outcome.
  const action =
    step.kind === "check" && step.target.state.checked === false ? "uncheck" : step.kind;
  return what === "" ? action : `${action} ${what}`;
}

function valueLines(kind: ElementStepKind, { state }: StepTarget): string[] {
  if (kind === "check") {
    return [`- checked: ${String(state.checked)}`];
  }
  if ((kind === "fill" || kind === "select") && state.value !== null) {
    return [`- value: \`${state.value}\``];
  }
  if (kind === "expect") {
    const facts = [`visible ${String(state.visible)}`, `disabled ${String(state.disabled)}`];
    if (state.value !== null) {
      facts.push(`value \`${state.value}\``);
    }
    if (state.checked !== null) {
      facts.push(`checked ${String(state.checked)}`);
    }
    return [`- state now: ${facts.join(" · ")}`, `- text now: "${state.text}"`];
  }
  return [];
}

type Context = StepTarget["context"][number];

const titled = (name: string, heading: string): string => {
  if (name !== "") {
    return ` "${name}"`;
  }
  return heading === "" ? "" : ` with heading "${heading}"`;
};

function tableLines({ caption, column, row }: Extract<Context, { kind: "table" }>): string[] {
  const table = caption === "" ? "in table" : `in table "${caption}"`;
  const columnText =
    column.header === "" ? `column ${String(column.index)}` : `column "${column.header}"`;
  if (row === null) {
    return [`- ${table}, header of ${columnText}`];
  }
  const cells = row.cells
    .map(({ header, text }) => (header === "" ? text : `${header}: ${text}`))
    .join(" · ");
  return [
    `- ${table}, row ${String(row.index)}${row.of === null ? "" : ` of ${String(row.of)}`}, ${columnText}`,
    `  - ${cells}`,
  ];
}

function listLines({ role, name, owner, item }: Extract<Context, { kind: "list" }>): string[] {
  const opener =
    owner === null
      ? ""
      : ` opened from ${owner.role || "element"}${owner.name === "" ? "" : ` "${owner.name}"`}`;
  const position = `item ${String(item.index)}${item.of === null ? "" : ` of ${String(item.of)}`}`;
  return [
    `- in ${role}${name === "" ? "" : ` "${name}"`}${opener}, ${position}`,
    ...(item.text === "" ? [] : [`  - item: ${item.text}`]),
  ];
}

function contextLines(context: Context): string[] {
  switch (context.kind) {
    case "dialog":
      return [`- in ${context.role}${titled(context.name, context.heading)}`];
    case "form":
      return [`- in form${titled(context.name, context.heading)}`];
    case "group":
      return [`- in ${context.role} "${context.name}"`];
    case "list":
      return listLines(context);
    case "table":
      return tableLines(context);
    default: {
      const unknown: never = context;
      throw new Error(`Unknown context: ${JSON.stringify(unknown)}`);
    }
  }
}

function targetLines(kind: ElementStepKind, target: StepTarget): string[] {
  const { description, xpaths } = target;
  const facts = [
    description.role === "" ? `tag ${description.tag}` : `role ${description.role}`,
    description.name === "" ? "" : `name "${description.name}"`,
    description.label === "" ? "" : `label "${description.label}"`,
    description.heading === "" ? "" : `under "${description.heading}"`,
  ].filter((fact) => fact !== "");
  return [
    `- target: ${facts.join(" · ")}`,
    `- tag: \`${description.openingTag}\``,
    ...target.context.flatMap((context) => contextLines(context)),
    ...valueLines(kind, target),
    "- xpath candidates (matches on the page at capture time):",
    ...xpaths.map(({ xpath, matches, basis }) => `  - \`${xpath}\` (${String(matches)}, ${basis})`),
  ];
}

function blockLines({ block }: StepTarget): string[] {
  return [
    "",
    `DOM around the target, inside \`${block.container}\`; the target carries \`data-stepcapture-target\`:`,
    "",
    "```html",
    block.html,
    "```",
  ];
}

function imageOf(files: StepFiles | null, number: string): StepFiles {
  if (files === null) {
    throw new Error(`Step ${number} has a screenshot but no image file.`);
  }
  return files;
}

const px = (value: number): string => String(Math.round(value));

/** Where the step's element is on its screenshot, in CSS pixels of the view the screenshot shows. */
function highlightLine({ seen, box, point, viewport }: Highlight): string {
  const view = `${px(viewport.width)} × ${px(viewport.height)}`;
  if (seen === "gone" || box === null) {
    return seen === "unplaced"
      ? "- element on the screenshot: not placed (inside a frame whose place in the tab is unknown)"
      : "- element on the screenshot: not shown (removed, hidden or out of view when it was taken)";
  }
  const clicked = point === null ? "" : `, clicked at (${px(point.x)}, ${px(point.y)})`;
  const under = seen === "covered" ? ", covered by another element" : "";
  return `- element on the screenshot: ${px(box.width)} × ${px(box.height)} at (${px(box.left)}, ${px(box.top)}) of a ${view} view${clicked}${under}`;
}

function screenshotLine(step: Step, files: StepFiles | null, number: string): string {
  if (step.shot === null) {
    return `- screenshot: none (${step.shotError})`;
  }
  const { shot, framed } = imageOf(files, number);
  if (framed === null) {
    return `- screenshot: ![step ${number}](${shot})`;
  }
  return framed === shot
    ? `- screenshot, the element framed: ![step ${number}](${shot})`
    : `- screenshot, the element framed: ![step ${number}](${framed}) (as taken: ${shot})`;
}

/**
 * One step's section; `number` is its place in the scenario, from 1. What the report's export adds of the person's:
 * `title`, which heads it in place of what was recorded, and `added`, lines put first under its heading.
 */
export function stepMarkdown(
  step: Step,
  number: string,
  files: StepFiles | null,
  shaped: { readonly title?: string; readonly added?: readonly string[] } = {},
): string {
  const noteLabel = step.kind === "expect" ? "expected" : "note";
  const { title, added = [] } = shaped;
  return [
    `## Step ${number}: ${title ?? headline(step)}`,
    "",
    ...(title === undefined ? [] : [`- recorded as: ${headline(step)}`]),
    ...added,
    `- page: ${pathOf(step.url)}${step.title === "" ? "" : ` · "${step.title}"`}`,
    ...(step.frameUrl === null ? [] : [`- frame: ${step.frameUrl}`]),
    ...(step.note === "" ? [] : [`- ${noteLabel} (tester): ${step.note}`]),
    ...(step.kind === "navigate" ? [] : targetLines(step.kind, step.target)),
    screenshotLine(step, files, number),
    ...(step.highlight === null || step.shot === null ? [] : [highlightLine(step.highlight)]),
    ...(step.kind === "navigate" ? [] : blockLines(step.target)),
  ].join("\n");
}

export type CardShot =
  | { readonly kind: "pasted" }
  | { readonly kind: "file"; readonly file: string }
  | { readonly kind: "none"; readonly error: string };

const CARD_TEXT_LIMIT = 60;

function shotLines(shot: CardShot): string[] {
  switch (shot.kind) {
    case "pasted":
      return [];
    case "file":
      return [`- screenshot: ![element](${shot.file})`];
    case "none":
      return [`- screenshot: none (${shot.error})`];
    default: {
      const unknown: never = shot;
      throw new Error(`Unknown screenshot: ${JSON.stringify(unknown)}`);
    }
  }
}

/**
 * One element as a step section describes it, for a conversation: its state now in place of an action, and its
 * visible text as its name when it has none.
 */
export function cardMarkdown(card: Card, shot: CardShot): string {
  const { description } = card.target;
  const named =
    description.name === "" && description.text !== ""
      ? { ...description, name: cut(description.text, CARD_TEXT_LIMIT) }
      : description;
  return `${[
    `## Element: ${whatOf(named) || "element"}`,
    "",
    `- page: ${card.url}${card.title === "" ? "" : ` · "${card.title}"`}`,
    ...targetLines("expect", card.target),
    ...shotLines(shot),
    ...blockLines(card.target),
  ].join("\n")}\n`;
}

/** When the scenario was recorded, as the header of `steps.md` opens. */
export function recordedLine({ startedAt, endedAt }: Session): string {
  return `Recorded by a tester in the browser, ${startedAt} to ${endedAt ?? "still recording"}`;
}

/** What a step's section holds, for an agent reading `steps.md`. */
export const STEP_GUIDE =
  "Each step is what the tester did, the element it targeted, XPath candidates counted against the live page, the DOM around the element, and a screenshot taken after the step, the element framed in yellow on it where it still shows. `expect` steps are checks the tester pointed at, with the expected result in their words.";

/** What the mask hid, as the header of `steps.md` says it. */
export function maskLine({ maskValues }: Session): string {
  return maskValues
    ? "Typed values were masked at capture."
    : "Passwords were masked at capture; other values are as typed.";
}

/**
 * The scenario as an agent reads it: one section per step, in the order the tester acted. `files` names each step's
 * image as the export writes it, `null` for a step without one.
 */
export function sessionMarkdown(session: Session, files: readonly (StepFiles | null)[]): string {
  const header = [
    `# Scenario: ${session.name === "" ? "(unnamed)" : session.name}`,
    "",
    `${recordedLine(session)}, ${String(session.steps.length)} steps.`,
    STEP_GUIDE,
    maskLine(session),
  ];
  return `${[header.join("\n"), ...session.steps.map((step, index) => stepMarkdown(step, String(index + 1), files[index] ?? null))].join("\n\n")}\n`;
}
