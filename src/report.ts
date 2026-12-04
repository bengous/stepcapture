import type { ImageFormat } from "./defaults.ts";
import type { Session, Step } from "./session.ts";

export function shotFile(index: number, format: ImageFormat): string {
  return `step-${String(index + 1).padStart(2, "0")}.${format === "png" ? "png" : "jpg"}`;
}

/** A folder name for the export: the start time and the scenario's name, safe on Windows. */
export function folderName(session: Session): string {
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

function headline(step: Step): string {
  if (step.kind === "navigate") {
    return `navigate to ${pathOf(step.url)}`;
  }
  const { role, tag, name } = step.target.description;
  const what = [role || tag, name === "" ? "" : `"${name}"`]
    .filter((part) => part !== "")
    .join(" ");
  return what === "" ? step.kind : `${step.kind} ${what}`;
}

function valueLines(step: Step): string[] {
  if (step.kind === "navigate") {
    return [];
  }
  const { state } = step.target;
  if (step.kind === "check") {
    return [`- checked: ${String(state.checked)}`];
  }
  if ((step.kind === "fill" || step.kind === "select") && state.value !== null) {
    return [`- value: \`${state.value}\``];
  }
  if (step.kind === "expect") {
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

function contextLines(step: Step): string[] {
  if (step.kind === "navigate" || step.target.context === null) {
    return [];
  }
  const { caption, column, row } = step.target.context;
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

function targetLines(step: Step): string[] {
  if (step.kind === "navigate") {
    return [];
  }
  const { description, xpaths } = step.target;
  const facts = [
    description.role === "" ? `tag ${description.tag}` : `role ${description.role}`,
    description.name === "" ? "" : `name "${description.name}"`,
    description.label === "" ? "" : `label "${description.label}"`,
    description.heading === "" ? "" : `under "${description.heading}"`,
  ].filter((fact) => fact !== "");
  return [
    `- target: ${facts.join(" · ")}`,
    `- tag: \`${description.openingTag}\``,
    ...contextLines(step),
    ...valueLines(step),
    "- xpath candidates (matches on the page at capture time):",
    ...xpaths.map(({ xpath, matches, basis }) => `  - \`${xpath}\` (${String(matches)}, ${basis})`),
  ];
}

function blockLines(step: Step): string[] {
  if (step.kind === "navigate") {
    return [];
  }
  const { block } = step.target;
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
    ...targetLines(step),
    step.shot === null
      ? `- screenshot: none (${step.shotError})`
      : `- screenshot: ![step ${number}](${imageOf(file, number)})`,
    ...blockLines(step),
  ].join("\n");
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
