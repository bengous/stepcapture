// The recording as the one zip a tester exports, `steps.html`, `steps.md`, `steps.json` and one image per step at its
// root, and
// what became of it, kept under `export` until the recording changes, starts again or is cleared. The zip is written
// in the folder the tester chose on disk when there is one and the browser gives access to it, else downloaded under
// Downloads, the chosen folder's failure said with it.
import { encodeHtml } from "../html-report/html.ts";
import { EMBEDDED_SHOTS_MAX, reportShot, sessionHtml } from "../html-report/render.ts";
import type { ImageFormat } from "../settings/defaults.ts";
import { chosenFolder, unreachableReason, writeInFolder } from "../settings/disk-folder.ts";
import { loadSettings } from "../settings/settings.ts";
import { load } from "../worker/storage.ts";
import { z } from "../zod.ts";
import { FollowedSchema, inTurn, isSaving, settled, startDownload } from "./downloads.ts";
import { folderName, sessionMarkdown, shotFile } from "./report.ts";
import type { Session } from "./session.ts";
import { zipParts } from "./zip.ts";
import type { ZipEntry } from "./zip.ts";

const ZIP_URL_PREFIX = "data:application/zip;base64,";
const MEBIBYTE = 1024 * 1024;
/** The longest string V8 makes, in characters: the data URL of a larger zip cannot exist. */
const MAX_STRING_LENGTH = 2 ** 29 - 24;

const PREPARING = "preparing";
/** The zip written in the folder chosen on disk: the folder's name only, the browser gives no path. */
const WrittenSchema = z.object({ folder: z.string(), file: z.string() });
/** The zip's download under Downloads, and, when it went there in place of the chosen folder, why. */
const DownloadedSchema = FollowedSchema.extend({
  unreachable: z.object({ folder: z.string(), reason: z.string() }).optional(),
});
const ExportedSchema = z.union([WrittenSchema, DownloadedSchema]);
export type Exported = z.infer<typeof ExportedSchema>;
export type Downloaded = z.infer<typeof DownloadedSchema>;
/** The zip being built, before it is written or its download starts, or where it went. */
const ExportStateSchema = z.union([z.literal(PREPARING), ExportedSchema]);
export type ExportState = z.infer<typeof ExportStateSchema>;

/** Whether this worker is building the zip `export` says is being prepared: a worker started since has lost it. */
let building = false;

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

function bytesOf(dataUrl: string): Uint8Array<ArrayBuffer> {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.codePointAt(index) ?? 0;
  }
  return bytes;
}

interface Shot {
  readonly entry: ZipEntry;
  readonly dataUrl: string;
}

/** Each step's image, read from storage one at a time: a long recording holds hundreds of megabytes of them. */
async function images(session: Session): Promise<(Shot | null)[]> {
  const read: (Shot | null)[] = [];
  for (const [index, { shot }] of session.steps.entries()) {
    if (shot === null) {
      read.push(null);
      continue;
    }
    const { [shot]: dataUrl } = await chrome.storage.local.get<Record<string, string>>(shot);
    if (dataUrl === undefined) {
      throw new Error(`The screenshot of step ${String(index + 1)} is missing from storage.`);
    }
    read.push({
      entry: { name: shotFile(index, formatOf(dataUrl, index)), data: bytesOf(dataUrl) },
      dataUrl,
    });
  }
  return read;
}

/**
 * The zip as a data URL, the one way a service worker hands bytes to `chrome.downloads`. A string holds at most
 * about 512 million characters, so a zip over about 380 MiB gets no URL: that is said, not downloaded empty.
 */
function dataUrlOf(zip: Blob): Promise<string> {
  const length = ZIP_URL_PREFIX.length + 4 * Math.ceil(zip.size / 3);
  const tooLarge = new Error(
    `l'export pèse ${String(Math.round(zip.size / MEBIBYTE))} Mo, plus que le navigateur ne peut télécharger d'un coup (environ 380 Mo). Supprimez des étapes, ou passez les captures en JPEG dans les réglages pour les prochains enregistrements.`,
  );
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const url = typeof reader.result === "string" ? reader.result : "";
      if (url.length === length) {
        resolve(url);
      } else {
        reject(tooLarge);
      }
    });
    reader.addEventListener("error", () => {
      reject(
        length > MAX_STRING_LENGTH
          ? tooLarge
          : (reader.error ?? new Error("The zip could not be read.")),
      );
    });
    reader.readAsDataURL(zip);
  });
}

function store(state: ExportState): Promise<void> {
  return chrome.storage.local.set({ export: state });
}

/** `steps.html`, with the screenshots inside it while they weigh at most `EMBEDDED_SHOTS_MAX`, else beside it. */
function reportOf(
  session: Session,
  shots: readonly (Shot | null)[],
  json: string,
): Uint8Array<ArrayBuffer> {
  const weight = shots.reduce((total, shot) => total + (shot?.entry.data.length ?? 0), 0);
  const embed = weight <= EMBEDDED_SHOTS_MAX;
  return encodeHtml(
    sessionHtml({
      session,
      shots: shots.map((shot) =>
        shot === null ? null : reportShot(shot.entry.name, embed ? shot.dataUrl : null),
      ),
      json,
      version: chrome.runtime.getManifest().version,
    }),
  );
}

async function zipOf(session: Session): Promise<Blob> {
  const shots = await images(session);
  const names = shots.map((shot) => shot?.entry.name ?? null);
  const json = sessionJson(session, names);
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [
    { name: "steps.html", data: reportOf(session, shots, json) },
    { name: "steps.md", data: encoder.encode(sessionMarkdown(session, names)) },
    { name: "steps.json", data: encoder.encode(json) },
    ...shots.flatMap((shot) => (shot === null ? [] : [shot.entry])),
  ];
  return new Blob(zipParts(entries, new Date()), { type: "application/zip" });
}

/** The zip written in the chosen folder, or why it could not be; `null` when no folder is chosen. */
async function intoChosenFolder(
  file: string,
  zip: Blob,
): Promise<{ folder: string; file: string } | { folder: string; reason: string } | null> {
  let folder: FileSystemDirectoryHandle | null;
  try {
    folder = await chosenFolder();
  } catch (error) {
    return { folder: "?", reason: unreachableReason(error) };
  }
  if (folder === null) {
    return null;
  }
  try {
    await writeInFolder(folder, file, zip);
    return { folder: folder.name, file };
  } catch (error) {
    return { folder: folder.name, reason: unreachableReason(error) };
  }
}

/**
 * Exports the recording as one zip, `<date>_<name>.zip`, into the folder chosen on disk, or under Downloads in the
 * export folder and followed there. While the zip builds, `export` says so, so that a popup opened meanwhile does not
 * show the last export's outcome.
 */
export async function exportSession(): Promise<Exported> {
  // Said before the recording is read: a long one takes seconds to load, and a popup opened meanwhile would show the
  // last export's outcome.
  await inTurn(async () => {
    building = true;
    await store(PREPARING);
  });
  try {
    const session = await load();
    if (session === null) {
      throw new Error("No recording to export.");
    }
    const { folder } = await loadSettings();
    const file = `${folderName(session)}.zip`;
    const zip = await zipOf(session);
    const chosen = await intoChosenFolder(file, zip);
    if (chosen !== null && "file" in chosen) {
      await inTurn(() => store(chosen));
      return chosen;
    }
    const started: Downloaded = {
      ...(await startDownload(`${folder}/${file}`, await dataUrlOf(zip))),
      ...(chosen === null ? {} : { unreachable: chosen }),
    };
    // A download that needs no dialog may end before it is stored: it is read once more after.
    return await inTurn(async () => {
      const now = await settled(started);
      await store(now);
      return now;
    });
  } catch (error) {
    await forgetExport();
    throw error;
  } finally {
    building = false;
  }
}

/** The last export of this recording as the browser now has it, or `null` when there is none. */
export function exportState(): Promise<ExportState | null> {
  return inTurn(async () => {
    const { export: stored } = await chrome.storage.local.get("export");
    if (stored === undefined) {
      return null;
    }
    const followed = ExportStateSchema.parse(stored);
    if (followed !== PREPARING && !("id" in followed)) {
      return followed;
    }
    if (followed === PREPARING) {
      if (building) {
        return PREPARING;
      }
      await chrome.storage.local.remove("export");
      return null;
    }
    if (!isSaving(followed)) {
      return followed;
    }
    const now = await settled(followed);
    if (!isSaving(now)) {
      await store(now);
    }
    return now;
  });
}

export function forgetExport(): Promise<void> {
  return inTurn(() => chrome.storage.local.remove("export"));
}
