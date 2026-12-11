// A step as the popup lists it: what it acted on, then a detail line, in the popup's language.
import { cut as cutTo, quoted } from "../element/describe.ts";
import { pathOf } from "../export/report.ts";
import type { Step } from "../export/session.ts";
import { ACTIONS } from "../html-report/labels.ts";

/** A navigation's verb in the popup's narrow column; every other kind says what the report says. */
const OPEN = "Ouvrir";

/** The verb at the head of a step's line, in its kind's colour (`data-kind`): the report's own words. */
export function verbOf(step: Step): string {
  if (step.kind === "navigate") {
    return OPEN;
  }
  return step.kind === "check" && step.target.state.checked === false
    ? ACTIONS.uncheck
    : ACTIONS[step.kind];
}

const CUT = 60;
const SHORT = 30;

export interface StepLine {
  readonly what: string;
  readonly detail: string;
}

const cut = (text: string): string => cutTo(quoted(text), CUT);

type Context = Extract<Step, { readonly target: object }>["target"]["context"][number];

const short = (text: string): string => cutTo(quoted(text), SHORT);

function placeText(context: Context): string {
  switch (context.kind) {
    case "table": {
      const { column, row } = context;
      const columnText =
        column.header === "" ? `colonne ${String(column.index)}` : `colonne ${cut(column.header)}`;
      return row === null ? `en-tête, ${columnText}` : `ligne ${String(row.index)}, ${columnText}`;
    }
    case "list": {
      const { item, name, owner } = context;
      const list = name || (owner?.name ?? "");
      const position =
        item.of === null ? `n° ${String(item.index)}` : `${String(item.index)}/${String(item.of)}`;
      return `${list === "" ? "élément" : short(list)} ${position}`;
    }
    case "group":
      return short(context.name);
    case "dialog":
      return short(context.name || context.heading) || "dialogue";
    case "form":
      return "";
    default: {
      const unknown: never = context;
      throw new Error(`Unknown context: ${JSON.stringify(unknown)}`);
    }
  }
}

/**
 * One place, so that the line stays one line: the table cell, whose row tells two rows apart, else the innermost list
 * item or group, else the dialog. A form is the page the tester sees.
 */
function placeOf(step: Step): string {
  if (step.kind === "navigate") {
    return "";
  }
  const { context } = step.target;
  const place =
    context.findLast(({ kind }) => kind === "table") ??
    context.findLast(({ kind }) => kind === "list" || kind === "group") ??
    context.findLast(({ kind }) => kind === "dialog");
  return place === undefined ? "" : placeText(place);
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

/** A number of steps in words: `1 étape`, `3 étapes`. */
export const stepsCount = (count: number): string =>
  `${String(count)} ${count <= 1 ? "étape" : "étapes"}`;

/** Where a recording stands, as the popup, the side panel and the widget say it: `En cours · 3 étapes`. */
export const stateLine = (recording: boolean, count: number): string =>
  `${recording ? "En cours" : "Terminé"} · ${stepsCount(count)}`;
