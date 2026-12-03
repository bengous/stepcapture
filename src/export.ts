// The recording as the files a tester downloads: `steps.md`, `steps.json` and one image per step.
import type { ExportFile, Replies, StoredShots } from "./messages.ts";
import { folderName, sessionMarkdown, shotFile } from "./report.ts";
import type { Session } from "./session.ts";
import { load } from "./storage.ts";

function sessionJson(session: Session): string {
  const steps = session.steps.map((step, index) => ({
    ...step,
    shot: step.shot === null ? null : shotFile(index),
  }));
  return JSON.stringify({ ...session, steps }, null, 2);
}

export async function build(): Promise<Replies["build"]> {
  const session = await load();
  if (session === null) {
    throw new Error("No recording to export.");
  }
  const folder = `stepcapture/${folderName(session)}`;
  const shots = await chrome.storage.local.get<StoredShots>(
    session.steps.flatMap((step) => (step.shot === null ? [] : [step.shot])),
  );
  const files: ExportFile[] = [
    {
      filename: `${folder}/steps.md`,
      url: `data:text/markdown;charset=utf-8,${encodeURIComponent(sessionMarkdown(session))}`,
    },
    {
      filename: `${folder}/steps.json`,
      url: `data:application/json;charset=utf-8,${encodeURIComponent(sessionJson(session))}`,
    },
  ];
  for (const [index, step] of session.steps.entries()) {
    const dataUrl = step.shot === null ? undefined : shots[step.shot];
    if (dataUrl !== undefined) {
      files.push({ filename: `${folder}/${shotFile(index)}`, url: dataUrl });
    }
  }
  return { folder, files };
}

export async function exportSession(): Promise<Replies["export"]> {
  const { folder, files } = await build();
  for (const file of files) {
    await chrome.downloads.download({
      url: file.url,
      filename: file.filename,
      saveAs: false,
      conflictAction: "overwrite",
    });
  }
  return { folder, count: files.length };
}
