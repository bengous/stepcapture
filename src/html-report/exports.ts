// What the menu "Exporter" of the page offers: each export, its words, and how it is made from the story. An export
// is a file the page downloads, made from the recording as the person shaped it, or the page itself printed. Adding
// one is adding an entry here: the menu and the page's script read this list.
import type { StepFiles } from "../export/report.ts";
import type { Session } from "../export/session.ts";
import { editedJson, editedMarkdown } from "./edited.ts";
import { EDIT } from "./labels.ts";
import type { Story } from "./story.ts";

/** What an export is made from. */
export interface ExportInput {
  /** `steps.json` as the export wrote it, with any field the page does not read. */
  readonly recorded: Readonly<Record<string, unknown>>;
  readonly session: Session;
  readonly story: Story;
  /** Each step's image files, by its index in `steps.json`. */
  readonly files: readonly (StepFiles | null)[];
}

export interface ExportFile {
  readonly name: string;
  readonly text: string;
  readonly type: string;
}

interface Exporter {
  readonly label: string;
  readonly hint: string;
  /** The file, or `"print"` for the browser's print window, where the person picks "Save as PDF". */
  readonly make: ((input: ExportInput) => ExportFile) | "print";
}

export const EXPORTERS = {
  markdown: {
    label: EDIT.exportMarkdown,
    hint: EDIT.exportMarkdownHint,
    make: ({ session, story, files }) => ({
      name: "steps.md",
      text: editedMarkdown(session, story, files),
      type: "text/markdown",
    }),
  },
  json: {
    label: EDIT.exportJson,
    hint: EDIT.exportJsonHint,
    make: ({ recorded, session, story }) => ({
      name: "steps.json",
      text: editedJson(recorded, session, story),
      type: "application/json",
    }),
  },
  pdf: { label: EDIT.exportPdf, hint: EDIT.exportPdfHint, make: "print" },
} as const satisfies Readonly<Record<string, Exporter>>;

export type ExportKind = keyof typeof EXPORTERS;

export function isExportKind(kind: string): kind is ExportKind {
  return Object.hasOwn(EXPORTERS, kind);
}
