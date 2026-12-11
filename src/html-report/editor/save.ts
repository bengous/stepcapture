// Writing a file from the page: the page itself with what the person changed, or an export. The page cannot write
// the file it was opened from without asking: the first "Enregistrer" asks where (Chrome's "Save as" window), and
// the next ones write that same file, while the page stays open. Where the browser has no such window, the file is
// downloaded. Nothing goes to the network: a `Blob` and its local URL.

/** The part of the File System Access API the page uses: Chrome has it, the DOM library does not type it. */
interface Writable {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
}
export interface FileHandle {
  readonly name: string;
  createWritable: () => Promise<Writable>;
}
interface SavePicker {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: readonly { description: string; accept: Record<string, readonly string[]> }[];
  }) => Promise<FileHandle>;
}

/** Downloads `blob` as `name`. */
export function download(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

export type Saved =
  | { readonly how: "file"; readonly handle: FileHandle }
  | { readonly how: "download"; readonly name: string }
  | { readonly how: "cancelled" };

/**
 * Writes the page `make` makes: into `handle` when there is one, else into a file the person picks, else as a
 * download. Picking needs the click that asked for it: this is called from that click, and asks before it makes the
 * page.
 */
export async function savePage(
  make: () => Promise<Blob>,
  name: string,
  handle: FileHandle | null,
): Promise<Saved> {
  const picker = (globalThis as SavePicker).showSaveFilePicker;
  let target = handle;
  if (target === null && picker !== undefined) {
    try {
      target = await picker({
        suggestedName: name,
        types: [{ description: "Rapport Stepcapture", accept: { "text/html": [".html"] } }],
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return { how: "cancelled" };
      }
      throw error;
    }
  }
  if (target === null) {
    download(name, await make());
    return { how: "download", name };
  }
  const writable = await target.createWritable();
  await writable.write(await make());
  await writable.close();
  return { how: "file", handle: target };
}
