// A step as the popup lists it: what it acted on, then a detail line, in the popup's language.
import { cut as cutTo, quoted } from "./describe.ts";
import { pathOf } from "./report.ts";
import type { Step } from "./session.ts";

const CUT = 60;

export interface StepLine {
  readonly what: string;
  readonly detail: string;
}

const cut = (text: string): string => cutTo(quoted(text), CUT);

function placeOf(step: Step): string {
  if (step.kind === "navigate" || step.target.context === null) {
    return "";
  }
  const { column, row } = step.target.context;
  const columnText =
    column.header === "" ? `colonne ${String(column.index)}` : `colonne ${cut(column.header)}`;
  return row === null ? `en-tête, ${columnText}` : `ligne ${String(row.index)}, ${columnText}`;
}

function valueOf(step: Step): string {
  if (step.kind === "navigate") {
    return "";
  }
  const { value, checked } = step.target.state;
  if (step.kind === "check") {
    return checked === true ? "coché" : "décoché";
  }
  if ((step.kind === "fill" || step.kind === "select") && value !== null) {
    return `« ${cut(value)} »`;
  }
  return "";
}

export function stepLine(step: Step): StepLine {
  if (step.kind === "navigate") {
    return { what: pathOf(step.url), detail: cut(step.title) };
  }
  const { name, label, text, tag, role } = step.target.description;
  const what = [name, label, text].map((part) => cut(part)).find((part) => part !== "") ?? tag;
  const detail = [
    role || tag,
    valueOf(step),
    placeOf(step),
    step.kind === "expect" ? step.note : "",
  ]
    .filter((part) => part !== "")
    .join(" · ");
  return { what, detail };
}
