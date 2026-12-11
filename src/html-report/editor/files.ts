// What the page writes: itself, with the story the person made, and the exports of that story. The page is written
// whole by the templates the export used, from what it holds: the recording, its screenshots, its stylesheets and
// this script, so that the file saved opens, reads and is edited again like the one exported.
import { folderName } from "../../export/report.ts";
import { titleOf } from "../cover.ts";
import { EXPORTERS } from "../exports.ts";
import type { ExportKind } from "../exports.ts";
import { withoutHidden } from "../hidden.ts";
import { encodeHtml } from "../html.ts";
import { EDIT } from "../labels.ts";
import { pageHtml } from "../page.ts";
import type { Story } from "../story.ts";
import type { Painter } from "./burn.ts";
import { notice } from "./notice.ts";
import type { PageData } from "./page-data.ts";
import { download, savePage } from "./save.ts";
import type { FileHandle } from "./save.ts";

export interface Files {
  /** Saves the page; whether it was saved. `asNew` asks where even when the page was saved before. */
  save: (story: Story, asNew: boolean) => Promise<boolean>;
  export: (story: Story, kind: ExportKind) => void;
}

/** The page with `story`, as the file saved: the areas hidden painted over in its screenshots, drawn no more. */
async function page(data: PageData, painter: Painter, story: Story): Promise<Blob> {
  const { session } = data;
  const shots = await painter.saved(story);
  return new Blob(
    [
      encodeHtml(
        pageHtml({
          session,
          story: withoutHidden(story),
          shots,
          json: data.json,
          sheets: data.sheets,
          script: data.script,
          version: data.version,
        }),
      ),
    ],
    { type: "text/html" },
  );
}

export function files(data: PageData, painter: Painter): Files {
  const { session } = data;
  /** The file saved last, which "Enregistrer" writes again. */
  let handle: FileHandle | null = null;

  return {
    save: async (story, asNew) => {
      const name = `${folderName({ startedAt: session.startedAt, name: titleOf(session, story) })}.html`;
      const linked = data.shots.some((shot) => shot !== null && !shot.embedded);
      try {
        const saved = await savePage(() => page(data, painter, story), name, asNew ? null : handle);
        if (saved.how === "cancelled") {
          return false;
        }
        handle = saved.how === "file" ? saved.handle : null;
        const said =
          saved.how === "file" ? EDIT.saved(saved.handle.name) : EDIT.downloaded(saved.name);
        notice(linked ? `${said} ${EDIT.linkedSave}` : said);
        return true;
      } catch (error) {
        notice(EDIT.notSaved(error instanceof Error ? error.message : String(error)));
        return false;
      }
    },
    export: (story, kind) => {
      const { make } = EXPORTERS[kind];
      if (make === "print") {
        // Printed once the screenshots shown hold the areas hidden painted over, as the file saved does.
        void painter.ready().then(() => {
          window.print();
        });
        return;
      }
      const file = make({ recorded: data.recorded, session, story, files: data.files });
      download(file.name, new Blob([file.text], { type: `${file.type};charset=utf-8` }));
      notice(EDIT.exported(file.name));
    },
  };
}
