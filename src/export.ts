// The recording as the files a tester downloads: `steps.md`, `steps.json` and one image per step.
import type { ImageFormat } from "./defaults.ts";
import type { ExportFile, Replies, StoredShots } from "./messages.ts";
import { folderName, sessionMarkdown, shotFile } from "./report.ts";
import type { Session } from "./session.ts";
import { loadSettings } from "./settings.ts";
import { load } from "./storage.ts";

function sessionJson(session: Session, names: readonly (string | null)[]): string {
  const steps = session.steps.map((step, index) => ({ ...step, shot: names[index] ?? null }));
  return JSON.stringify({ ...session, steps }, null, 2);
}

/** A screenshot's format, from its data URL: the setting may have changed since it was taken. */
function formatOf(dataUrl: string, index: number): ImageFormat {
  if (dataUrl.startsWith("data:image/png")) {
    return "png";
  }
  if (dataUrl.startsWith("data:image/jpeg")) {
    return "jpeg";
  }
  throw new Error(`The screenshot of step ${String(index + 1)} is neither PNG nor JPEG.`);
}

export async function build(): Promise<Replies["build"]> {
  const session = await load();
  if (session === null) {
    throw new Error("No recording to export.");
  }
  const { folder: root } = await loadSettings();
  const folder = `${root}/${folderName(session)}`;
  const shots = await chrome.storage.local.get<StoredShots>(
    session.steps.flatMap((step) => (step.shot === null ? [] : [step.shot])),
  );
  const images = session.steps.map((step, index) => {
    if (step.shot === null) {
      return null;
    }
    const dataUrl = shots[step.shot];
    if (dataUrl === undefined) {
      throw new Error(`The screenshot of step ${String(index + 1)} is missing from storage.`);
    }
    return { name: shotFile(index, formatOf(dataUrl, index)), dataUrl };
  });
  const names = images.map((image) => image?.name ?? null);
  const files: ExportFile[] = [
    {
      filename: `${folder}/steps.md`,
      url: `data:text/markdown;charset=utf-8,${encodeURIComponent(sessionMarkdown(session, names))}`,
    },
    {
      filename: `${folder}/steps.json`,
      url: `data:application/json;charset=utf-8,${encodeURIComponent(sessionJson(session, names))}`,
    },
    ...images.flatMap((image) =>
      image === null ? [] : [{ filename: `${folder}/${image.name}`, url: image.dataUrl }],
    ),
  ];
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
