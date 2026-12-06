// The recording as the one zip a tester downloads, `steps.md`, `steps.json` and one image per step at its root, and
// what became of that download, kept under `export` until the recording changes, starts again or is cleared.
import type { ImageFormat } from "../settings/defaults.ts";
import { loadSettings } from "../settings/settings.ts";
import { load } from "../worker/storage.ts";
import { z } from "../zod.ts";
import { FollowedSchema, inTurn, isSaving, settled, startDownload } from "./downloads.ts";
import type { Followed } from "./downloads.ts";
import { folderName, sessionMarkdown, shotFile } from "./report.ts";
import type { Session } from "./session.ts";
import { zipParts } from "./zip.ts";
import type { ZipEntry } from "./zip.ts";

const ZIP_URL_PREFIX = "data:application/zip;base64,";
const MEBIBYTE = 1024 * 1024;
/** The longest string V8 makes, in characters: the data URL of a larger zip cannot exist. */
const MAX_STRING_LENGTH = 2 ** 29 - 24;

const PREPARING = "preparing";
/** The zip being built, before its download starts, or that download followed. */
const ExportStateSchema = z.union([z.literal(PREPARING), FollowedSchema]);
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

/** Each step's image, read from storage one at a time: a long recording holds hundreds of megabytes of them. */
async function images(session: Session): Promise<(ZipEntry | null)[]> {
  const read: (ZipEntry | null)[] = [];
  for (const [index, { shot }] of session.steps.entries()) {
    if (shot === null) {
      read.push(null);
      continue;
    }
    const { [shot]: dataUrl } = await chrome.storage.local.get<Record<string, string>>(shot);
    if (dataUrl === undefined) {
      throw new Error(`The screenshot of step ${String(index + 1)} is missing from storage.`);
    }
    read.push({ name: shotFile(index, formatOf(dataUrl, index)), data: bytesOf(dataUrl) });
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

async function zipUrl(session: Session): Promise<string> {
  const shots = await images(session);
  const names = shots.map((image) => image?.name ?? null);
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [
    { name: "steps.md", data: encoder.encode(sessionMarkdown(session, names)) },
    { name: "steps.json", data: encoder.encode(sessionJson(session, names)) },
    ...shots.flatMap((image) => (image === null ? [] : [image])),
  ];
  return dataUrlOf(new Blob(zipParts(entries, new Date()), { type: "application/zip" }));
}

/**
 * Downloads the recording as one zip, `<export folder>/<date>_<name>.zip` under Downloads, and follows it. While the
 * zip builds, `export` says so, so that a popup opened meanwhile does not show the last export's outcome.
 */
export async function exportSession(): Promise<Followed> {
  const session = await load();
  if (session === null) {
    throw new Error("No recording to export.");
  }
  const { folder } = await loadSettings();
  await inTurn(async () => {
    building = true;
    await store(PREPARING);
  });
  try {
    const started = await startDownload(
      `${folder}/${folderName(session)}.zip`,
      await zipUrl(session),
    );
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
