import { describe, expect, test } from "bun:test";

import { unreachableReason, writeInFolder } from "./disk-folder.ts";

interface Fake {
  readonly folder: FileSystemDirectoryHandle;
  /** The folder's files and what each holds, as the disk has them. */
  readonly files: Map<string, string>;
  readonly aborted: string[];
}

const notFound = (): DOMException => new DOMException("gone", "NotFoundError");

/**
 * A folder handle as the browser gives it, its files in memory: `getFileHandle` with `create` makes an empty file at
 * once, as the browser does, and a write lands only once closed.
 */
function fakeFolder({
  access = "granted",
  missing = false,
  failWrite = false,
  files = new Map<string, string>(),
}: {
  access?: PermissionState;
  missing?: boolean;
  failWrite?: boolean;
  files?: Map<string, string>;
} = {}): Fake {
  const aborted: string[] = [];
  const folder = {
    kind: "directory",
    name: "Tests",
    queryPermission: () => Promise.resolve(access),
    getFileHandle(file: string, { create = false }: { create?: boolean } = {}) {
      if (missing || (!files.has(file) && !create)) {
        return Promise.reject(notFound());
      }
      if (!files.has(file)) {
        files.set(file, "");
      }
      return Promise.resolve({
        createWritable: () => {
          let data = "";
          return Promise.resolve({
            async write(blob: Blob) {
              if (failWrite) {
                throw new DOMException("full", "QuotaExceededError");
              }
              data = await blob.text();
            },
            close() {
              files.set(file, data);
              return Promise.resolve();
            },
            abort() {
              aborted.push(file);
              return Promise.resolve();
            },
          });
        },
      });
    },
    removeEntry(file: string) {
      return files.delete(file) ? Promise.resolve() : Promise.reject(notFound());
    },
  } as unknown as FileSystemDirectoryHandle;
  return { folder, files, aborted };
}

const failure = (written: Promise<void>): Promise<unknown> =>
  written.then(
    () => null,
    (thrown: unknown) => thrown,
  );

describe("writeInFolder", () => {
  test("writes the file at the folder's root when the browser gives access", async () => {
    const { folder, files } = fakeFolder();
    await writeInFolder(folder, "2026-12-08_test.zip", new Blob(["zip"]));
    expect([...files]).toEqual([["2026-12-08_test.zip", "zip"]]);
  });

  test("replaces a file of the same name", async () => {
    const { folder, files } = fakeFolder({ files: new Map([["a.zip", "old"]]) });
    await writeInFolder(folder, "a.zip", new Blob(["new"]));
    expect([...files]).toEqual([["a.zip", "new"]]);
  });

  test("writes nothing and says why when the browser has not given the folder back", async () => {
    const { folder, files } = fakeFolder({ access: "prompt" });
    const error = await failure(writeInFolder(folder, "a.zip", new Blob(["zip"])));
    expect(unreachableReason(error)).toBe("le navigateur n'en donne pas l'accès");
    expect(files.size).toBe(0);
  });

  test("says the folder no longer exists when it was deleted or moved", async () => {
    const { folder } = fakeFolder({ missing: true });
    const error = await failure(writeInFolder(folder, "a.zip", new Blob(["zip"])));
    expect(unreachableReason(error)).toBe("il n'existe plus");
  });

  test("a write that fails leaves no file behind, not even an empty one, and says why", async () => {
    const { folder, files, aborted } = fakeFolder({ failWrite: true });
    const error = await failure(writeInFolder(folder, "a.zip", new Blob(["zip"])));
    expect(aborted).toEqual(["a.zip"]);
    expect([...files]).toEqual([]);
    expect(unreachableReason(error)).toBe("le disque est plein");
  });

  test("a write that fails over an earlier export keeps that export", async () => {
    const { folder, files } = fakeFolder({
      failWrite: true,
      files: new Map([["a.zip", "earlier"]]),
    });
    await failure(writeInFolder(folder, "a.zip", new Blob(["zip"])));
    expect([...files]).toEqual([["a.zip", "earlier"]]);
  });
});

test("each reason the browser gives reads in the popup's language", () => {
  expect(unreachableReason(new DOMException("ro", "NoModificationAllowedError"))).toBe(
    "il ne peut pas être écrit",
  );
  expect(unreachableReason(new DOMException("dir", "TypeMismatchError"))).toBe(
    "un dossier y porte le nom du zip",
  );
});
