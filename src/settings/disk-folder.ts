// The export folder a tester chooses anywhere on disk, through the browser's own folder picker (the File System
// Access API): the browser hands the extension a handle on that one folder, and on nothing else of the disk. The
// handle is not JSON, so `chrome.storage` cannot hold it: it is kept in the extension's IndexedDB, which the settings
// page writes, and the popup and the service worker read. No manifest permission goes with it; the browser asks the
// tester itself, folder by folder, and keeps the access only while a tab of the extension (the settings page) is open:
// once it is closed the access reads `prompt`, and the popup asks it back on each export's click.

const DATABASE = "stepcapture";
const STORE = "folders";
const EXPORT_KEY = "export";

// What Chromium has and the DOM types lack.
declare global {
  interface FileSystemHandle {
    queryPermission: (descriptor: { mode: "readwrite" }) => Promise<PermissionState>;
    requestPermission: (descriptor: { mode: "readwrite" }) => Promise<PermissionState>;
  }
  interface Window {
    showDirectoryPicker?: (options: {
      id: string;
      mode: "readwrite";
      startIn: "downloads";
    }) => Promise<FileSystemDirectoryHandle>;
  }
}

function request<T>(asked: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    asked.addEventListener("success", () => {
      resolve(asked.result);
    });
    asked.addEventListener("error", () => {
      reject(asked.error ?? new Error("IndexedDB failed."));
    });
  });
}

async function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const opening = indexedDB.open(DATABASE, 1);
  opening.addEventListener("upgradeneeded", () => {
    opening.result.createObjectStore(STORE);
  });
  const database = await request(opening);
  return database.transaction(STORE, mode).objectStore(STORE);
}

// `FileSystemDirectoryHandle` is not a global of every context that reads the handle.
const isFolder = (kept: unknown): kept is FileSystemDirectoryHandle =>
  typeof kept === "object" && kept !== null && "kind" in kept && kept.kind === "directory";

/** The folder chosen for the export, or `null` when the export goes under Downloads. */
export async function chosenFolder(): Promise<FileSystemDirectoryHandle | null> {
  const kept: unknown = await request((await store("readonly")).get(EXPORT_KEY));
  return isFolder(kept) ? kept : null;
}

export async function keepFolder(folder: FileSystemDirectoryHandle): Promise<void> {
  await request((await store("readwrite")).put(folder, EXPORT_KEY));
}

export async function forgetFolder(): Promise<void> {
  await request((await store("readwrite")).delete(EXPORT_KEY));
}

/** Asks the browser to give the folder back; called on the tester's click, which the browser needs. */
export async function askAccess(folder: FileSystemDirectoryHandle): Promise<void> {
  if ((await folder.queryPermission({ mode: "readwrite" })) !== "granted") {
    await folder.requestPermission({ mode: "readwrite" });
  }
}

/** Why a folder could not be written, in the popup's language. */
export function unreachableReason(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  switch (name) {
    case "NotFoundError":
      return "il n'existe plus";
    case "NotAllowedError":
      return "le navigateur n'en donne pas l'accès";
    case "NoModificationAllowedError":
    case "InvalidModificationError":
      return "il ne peut pas être écrit";
    case "QuotaExceededError":
      return "le disque est plein";
    case "TypeMismatchError":
      return "un dossier y porte le nom du zip";
    default:
      return error instanceof Error ? error.message : String(error);
  }
}

/** Whether the folder holds an entry of that name, a file or not. */
async function holds(folder: FileSystemDirectoryHandle, file: string): Promise<boolean> {
  try {
    await folder.getFileHandle(file);
    return true;
  } catch (error) {
    return !(error instanceof DOMException && error.name === "NotFoundError");
  }
}

/**
 * Writes `file` at the folder's root, over a file of that name. The browser writes to a temporary file it moves in
 * place once closed, so a write that fails leaves a file already there as it was; the empty file this write created
 * to write into is removed.
 */
export async function writeInFolder(
  folder: FileSystemDirectoryHandle,
  file: string,
  data: Blob,
): Promise<void> {
  if ((await folder.queryPermission({ mode: "readwrite" })) !== "granted") {
    throw new DOMException("No access to the folder.", "NotAllowedError");
  }
  const created = !(await holds(folder, file));
  try {
    const writable = await (await folder.getFileHandle(file, { create: true })).createWritable();
    try {
      await writable.write(data);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => {
        // The write's own error is the one to throw: an abort that fails leaves only the temporary file.
      });
      throw error;
    }
  } catch (error) {
    if (created) {
      await folder.removeEntry(file).catch(() => {
        // The write's own error is the one to throw: the empty file left behind is the lesser harm.
      });
    }
    throw error;
  }
}
