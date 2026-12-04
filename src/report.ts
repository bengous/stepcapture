import type { ImageFormat } from "./defaults.ts";
import { cut } from "./describe.ts";
import type { Card } from "./messages.ts";
import type { ElementDraft, ElementStepKind, Session, Step } from "./session.ts";

type StepTarget = ElementDraft["target"];

export function shotFile(index: number, format: ImageFormat): string {
  return `step-${String(index + 1).padStart(2, "0")}.${format === "png" ? "png" : "jpg"}`;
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
  return what === "" ? step.kind : `${step.kind} ${what}`;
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

function imageOf(file: string | null, number: string): string {
  if (file === null) {
    throw new Error(`Step ${number} has a screenshot but no image file.`);
  }
  return file;
}

function stepMarkdown(step: Step, index: number, file: string | null): string {
  const number = String(index + 1);
  const noteLabel = step.kind === "expect" ? "expected" : "note";
  return [
    `## Step ${number}: ${headline(step)}`,
    "",
    `- page: ${pathOf(step.url)}${step.title === "" ? "" : ` · "${step.title}"`}`,
    ...(step.frameUrl === null ? [] : [`- frame: ${step.frameUrl}`]),
    ...(step.note === "" ? [] : [`- ${noteLabel} (tester): ${step.note}`]),
    ...(step.kind === "navigate" ? [] : targetLines(step.kind, step.target)),
    step.shot === null
      ? `- screenshot: none (${step.shotError})`
      : `- screenshot: ![step ${number}](${imageOf(file, number)})`,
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
    "",
    "DOM of the target as the page has it, inside the elements around it up to `body`, each with its nearest children; a comment says what was left out, and the target carries `data-stepcapture-target`:",
    "",
    "```html",
    card.target.block.html,
    "```",
  ].join("\n")}\n`;
}

/**
 * The scenario as an agent reads it: one section per step, in the order the tester acted. `files` names each step's
 * image as the export writes it, `null` for a step without one.
 */
export function sessionMarkdown(session: Session, files: readonly (string | null)[]): string {
  const header = [
    `# Scenario: ${session.name === "" ? "(unnamed)" : session.name}`,
    "",
    `Recorded by a tester in the browser, ${session.startedAt} to ${session.endedAt ?? "still recording"}, ${String(session.steps.length)} steps.`,
    "Each step is what the tester did, the element it targeted, XPath candidates counted against the live page, the DOM around the element, and a screenshot taken after the step. `expect` steps are checks the tester pointed at, with the expected result in their words.",
    session.maskValues
      ? "Typed values were masked at capture."
      : "Passwords were masked at capture; other values are as typed.",
  ];
  return `${[header.join("\n"), ...session.steps.map((step, index) => stepMarkdown(step, index, files[index] ?? null))].join("\n\n")}\n`;
}
