import { describe, expect, test } from "bun:test";

import {
  changedFiles,
  checkManifest,
  fragmentFiles,
  parseFragment,
  pullRequestProblems,
  releaseNotes,
  releaseVersion,
  sourceVersion,
  withVersion,
} from "./release-notes.ts";
import type { Fragment } from "./release-notes.ts";

const MANIFEST_SOURCE =
  'import x from "./x.ts";\n\nconst VERSION = "0.13.0";\n\nexport const y = 1;\n';

function fragment(file: string, bump: "minor" | "patch", change: string): Fragment {
  return parseFragment(file, `---\nbump: ${bump}\n---\n\n- ${change}\n`);
}

describe("parseFragment", () => {
  test("reads the bump, the list items with their continued lines, and what was not measured", () => {
    const parsed = parseFragment(
      "release-notes.d/a.md",
      "---\nbump: minor\n---\n\n- **Export:** one zip.\n  Still one line.\n- Second.\n\nNot measured: Edge.\n",
    );
    expect(parsed).toEqual({
      file: "release-notes.d/a.md",
      bump: "minor",
      changes: ["- **Export:** one zip.\n  Still one line.", "- Second."],
      notMeasured: "Edge.",
    });
  });

  test("continues the Not measured line, not the last change, with an indented line", () => {
    const parsed = parseFragment(
      "a.md",
      "---\nbump: patch\n---\n- Fix.\n\nNot measured: Edge\n  and Windows.\n",
    );
    expect(parsed.changes).toEqual(["- Fix."]);
    expect(parsed.notMeasured).toBe("Edge and Windows.");
  });

  test("refuses a fragment that does not open on its front matter, as the release reads the file", () => {
    expect(() => parseFragment("a.md", "\n---\nbump: patch\n---\n- Fix.\n")).toThrow(
      "front matter",
    );
  });

  test("refuses a fragment without its front matter, with no change, or with free text", () => {
    expect(() => parseFragment("a.md", "- A change.\n")).toThrow("front matter");
    expect(() => parseFragment("a.md", "---\nbump: major\n---\n- A change.\n")).toThrow(
      "front matter",
    );
    expect(() => parseFragment("a.md", "---\nbump: patch\n---\n\n")).toThrow("names no change");
    expect(() =>
      parseFragment("a.md", "---\nbump: patch\n---\n- A change.\nInternal refactor.\n"),
    ).toThrow("line 5");
  });
});

describe("fragmentFiles", () => {
  test("takes <name>.md at the folder's top and refuses any other file, which the release would not read", () => {
    expect(fragmentFiles(["release-notes.d/b.md", "release-notes.d/café.md"])).toEqual([
      "release-notes.d/b.md",
      "release-notes.d/café.md",
    ]);
    for (const stray of [
      "release-notes.d/fix.markdown",
      "release-notes.d/fix.MD",
      "release-notes.d/ui/fix.md",
    ]) {
      expect(() => fragmentFiles(["release-notes.d/a.md", stray])).toThrow(stray);
    }
  });
});

describe("releaseVersion", () => {
  const tags = ["v0.3.2", "v0.9.0", "v0.10.0", "not-a-release"];

  test("releases VERSION itself while no tag names it", () => {
    expect(releaseVersion("0.13.0", ["v0.9.0"], [fragment("a.md", "patch", "A.")])).toBe("0.13.0");
  });

  test("raises a released VERSION by the largest bump the fragments ask for", () => {
    expect(releaseVersion("0.10.0", tags, [fragment("a.md", "patch", "A.")])).toBe("0.10.1");
    expect(
      releaseVersion("0.10.0", tags, [
        fragment("a.md", "patch", "A."),
        fragment("b.md", "minor", "B."),
      ]),
    ).toBe("0.11.0");
  });

  test("refuses a release without a fragment", () => {
    expect(() => releaseVersion("0.10.0", tags, [])).toThrow("No fragment");
  });

  test("refuses a version whose tag exists", () => {
    expect(() =>
      releaseVersion("0.10.0", [...tags, "v0.10.1"], [fragment("a.md", "patch", "A.")]),
    ).toThrow("v0.10.1 exists already");
  });

  test("refuses a version behind the latest tag", () => {
    expect(() => releaseVersion("0.9.5", tags, [fragment("a.md", "patch", "A.")])).toThrow(
      "behind the tags",
    );
  });

  // Two pull requests prepared side by side, each with its fragment and neither touching VERSION. A pull request that
  // picked a number itself is refused (pullRequestProblems below), so the number is chosen once per release, here.
  test("two pull requests merged one after the other are released under two versions, no change lost", () => {
    const first = fragment("release-notes.d/first.md", "minor", "First change.");
    const second = fragment("release-notes.d/second.md", "minor", "Second change.");

    const afterFirst = releaseVersion("0.13.0", ["v0.13.0"], [first]);
    expect(afterFirst).toBe("0.14.0");
    // The release commit set VERSION and removed the first fragment; the second merge brings its own.
    const afterSecond = releaseVersion(afterFirst, ["v0.13.0", `v${afterFirst}`], [second]);
    expect(afterSecond).toBe("0.15.0");

    // Both merged before a release ran: one release carries both.
    const together = releaseVersion("0.13.0", ["v0.13.0"], [first, second]);
    expect(together).toBe("0.14.0");
    expect(releaseNotes("0.13.0", [first, second])).toContain("- First change.\n- Second change.");
  });
});

describe("the manifest's VERSION", () => {
  test("is read and set on its one line", () => {
    expect(sourceVersion(MANIFEST_SOURCE)).toBe("0.13.0");
    const raised = withVersion(MANIFEST_SOURCE, "0.14.0");
    expect(raised).toBe(MANIFEST_SOURCE.replace("0.13.0", "0.14.0"));
    expect(() => withVersion(MANIFEST_SOURCE, "0.14")).toThrow("not a version");
    expect(() => sourceVersion("const VERSION = '0.13.0';")).toThrow("no line");
  });

  test("checkManifest accepts the release's build and refuses another version", () => {
    expect(() => {
      checkManifest(JSON.stringify({ version: "0.14.0.18002", version_name: "0.14.0" }), "0.14.0");
    }).not.toThrow();
    expect(() => {
      checkManifest(JSON.stringify({ version: "0.13.0.18002", version_name: "0.13.0" }), "0.14.0");
    }).toThrow("not the release of 0.14.0");
    expect(() => {
      checkManifest(JSON.stringify({ version: "0.14.0.1", version_name: "0.14.1" }), "0.14.0");
    }).toThrow("not the release of 0.14.0");
    expect(() => {
      checkManifest(JSON.stringify({ version: "0.14.0", version_name: "0.14.0" }), "0.14.0");
    }).toThrow("not the release of 0.14.0");
  });
});

describe("releaseNotes", () => {
  test("says how to install and update, then every change since the previous release, then what was not measured", () => {
    const notes = releaseNotes("0.9.0", [
      parseFragment("a.md", "---\nbump: minor\n---\n- A.\n\nNot measured: Edge.\n"),
      fragment("b.md", "patch", "B."),
    ]);
    expect(notes).toContain("**Load unpacked**");
    expect(notes).toContain("**Updating from an earlier version:**");
    expect(notes).toContain("## Since 0.9.0\n\n- A.\n- B.\n\nNot measured: Edge.");
  });
});

describe("pull requests", () => {
  const same = { baseVersion: "0.13.0", headVersion: "0.13.0" };

  test("a build that changes needs an added fragment", () => {
    expect(pullRequestProblems({ ...same, changed: ["content.js"], added: [] })).toEqual([
      expect.stringContaining("The build changes (content.js)"),
    ]);
    expect(
      pullRequestProblems({ ...same, changed: ["content.js"], added: ["release-notes.d/x.md"] }),
    ).toEqual([]);
    expect(pullRequestProblems({ ...same, changed: [], added: [] })).toEqual([]);
  });

  test("a pull request that picks a VERSION is refused: the release sets it", () => {
    expect(
      pullRequestProblems({
        baseVersion: "0.13.0",
        headVersion: "0.14.0",
        changed: ["manifest.json"],
        added: ["release-notes.d/x.md"],
      }),
    ).toEqual([expect.stringContaining("the release sets it")]);
  });

  test("changedFiles names every file added, removed or changed", () => {
    const base = new Map([
      ["manifest.json", "a"],
      ["background-1.js", "b"],
      ["popup.js", "c"],
    ]);
    const head = new Map([
      ["manifest.json", "z"],
      ["background-2.js", "b"],
      ["popup.js", "c"],
    ]);
    expect(changedFiles(base, head)).toEqual([
      "background-1.js",
      "background-2.js",
      "manifest.json",
    ]);
  });
});
