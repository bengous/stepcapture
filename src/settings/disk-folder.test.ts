import { describe, expect, test } from "bun:test";

import { unreachableReason, writeInFolder } from "./disk-folder.ts";

interface Fake {
  readonly folder: FileSystemDirectoryHandle;
  readonly written: Map<string, string>;
  readonly aborted: string[];
}

/** A folder handle as the browser gives it, its files in memory: what it does is set per test. */
function fakeFolder({
  access = "granted",
  missing = false,
  failWrite = false,
}: {
  access?: PermissionState;
  missing?: boolean;
  failWrite?: boolean;
} = {}): Fake {
  const written = new Map<string, string>();
  const aborted: string[] = [];
  const folder = {
    kind: "directory",
    name: "Tests",
    queryPermission: () => Promise.resolve(access),
    getFileHandle(file: string) {
      if (missing) {
        return Promise.reject(new DOMException("gone", "NotFoundError"));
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
              written.set(file, data);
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
  } as unknown as FileSystemDirectoryHandle;
  return { folder, written, aborted };
}

describe("writeInFolder", () => {
  test("writes the file at the folder's root when the browser gives access", async () => {
    const { folder, written } = fakeFolder();
    await writeInFolder(folder, "2026-12-08_test.zip", new Blob(["zip"]));
    expect([...written]).toEqual([["2026-12-08_test.zip", "zip"]]);
  });

  test("writes nothing and says why when the browser has not given the folder back", async () => {
    const { folder, written } = fakeFolder({ access: "prompt" });
    const error: unknown = await writeInFolder(folder, "a.zip", new Blob(["zip"])).catch(
      (thrown: unknown) => thrown,
    );
    expect(unreachableReason(error)).toBe("le navigateur n'en donne pas l'accès");
    expect(written.size).toBe(0);
  });

  test("says the folder no longer exists when it was deleted or moved", async () => {
    const { folder } = fakeFolder({ missing: true });
    const error: unknown = await writeInFolder(folder, "a.zip", new Blob(["zip"])).catch(
      (thrown: unknown) => thrown,
    );
    expect(unreachableReason(error)).toBe("il n'existe plus");
  });

  test("a write that fails is aborted, which leaves no partial file, and its error kept", async () => {
    const { folder, written, aborted } = fakeFolder({ failWrite: true });
    const error: unknown = await writeInFolder(folder, "a.zip", new Blob(["zip"])).catch(
      (thrown: unknown) => thrown,
    );
    expect(aborted).toEqual(["a.zip"]);
    expect(written.size).toBe(0);
    expect(unreachableReason(error)).toBe("full");
  });
});

test("a read-only folder is said not writable", () => {
  expect(unreachableReason(new DOMException("ro", "NoModificationAllowedError"))).toBe(
    "il ne peut pas être écrit",
  );
});
