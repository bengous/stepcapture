// What a release is made of: the fragments under release-notes.d/, the version they lead to, the notes testers read,
// and the checks a release and a pull request must pass. Pure: `scripts/release.ts` reads git and the disk.

export const FRAGMENTS = "release-notes.d";

export type Bump = "minor" | "patch";

export interface Fragment {
  readonly file: string;
  readonly bump: Bump;
  readonly changes: readonly string[];
  readonly notMeasured: string | undefined;
}

type Semver = readonly [number, number, number];

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/u;
const FRONT_MATTER = /^---\nbump: (minor|patch)\n---\n/u;
const NOT_MEASURED = "Not measured: ";
const VERSION_LINE = /^const VERSION = "(\d+\.\d+\.\d+)";$/mu;
const FRAGMENT_FILE = /^release-notes\.d\/[^/]+\.md$/u;

function semver(version: string): Semver {
  const parts = SEMVER.exec(version);
  if (parts === null) {
    throw new Error(`${version} is not a version of the form 1.2.3.`);
  }
  return [Number(parts[1]), Number(parts[2]), Number(parts[3])];
}

function compare(left: string, right: string): number {
  const [a, b] = [semver(left), semver(right)];
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * The fragments among the files under release-notes.d/: `<name>.md` at its top. Refuses any other file there, which
 * the release would leave unread.
 */
export function fragmentFiles(files: readonly string[]): string[] {
  const stray = files.filter((file) => !FRAGMENT_FILE.test(file));
  if (stray.length > 0) {
    throw new Error(
      `${stray.join(", ")}: ${FRAGMENTS}/ holds only fragments, named <name>.md at its top.`,
    );
  }
  return files.toSorted();
}

/**
 * A fragment's text: front matter naming its bump, then list items (`- `, continued on lines indented by two spaces),
 * and at most one `Not measured: ` line, continued the same way.
 */
export function parseFragment(file: string, text: string): Fragment {
  const front = FRONT_MATTER.exec(text.replaceAll("\r\n", "\n"));
  if (front === null) {
    throw new Error(
      `${file} does not start with its front matter: ---, bump: minor or bump: patch, ---.`,
    );
  }
  const changes: string[] = [];
  let notMeasured: string | undefined;
  let continuing: "change" | "notMeasured" | undefined;
  const lines = text.replaceAll("\r\n", "\n").slice(front[0].length).split("\n");
  for (const [index, line] of lines.entries()) {
    const last = changes.at(-1);
    if (line.trim() === "") {
      continue;
    }
    if (line.startsWith("- ")) {
      changes.push(line);
      continuing = "change";
    } else if (line.startsWith("  ") && continuing === "change" && last !== undefined) {
      changes[changes.length - 1] = `${last}\n${line}`;
    } else if (line.startsWith("  ") && continuing === "notMeasured") {
      notMeasured = `${notMeasured ?? ""} ${line.trim()}`;
    } else if (line.startsWith(NOT_MEASURED) && notMeasured === undefined) {
      notMeasured = line.slice(NOT_MEASURED.length);
      continuing = "notMeasured";
    } else {
      throw new Error(
        `${file}, line ${String(index + 4)}: a fragment holds list items ("- ") and one "${NOT_MEASURED}" line, not: ${line}`,
      );
    }
  }
  if (changes.length === 0) {
    throw new Error(`${file} names no change: write one list item per change a tester sees.`);
  }
  return { file, bump: front[1] === "minor" ? "minor" : "patch", changes, notMeasured };
}

export function sourceVersion(manifestSource: string): string {
  const found = VERSION_LINE.exec(manifestSource);
  if (found?.[1] === undefined) {
    throw new Error('src/manifest.ts holds no line `const VERSION = "1.2.3";`.');
  }
  return found[1];
}

export function withVersion(manifestSource: string, version: string): string {
  semver(version);
  sourceVersion(manifestSource);
  return manifestSource.replace(VERSION_LINE, `const VERSION = "${version}";`);
}

/**
 * The version a release of these fragments publishes: `VERSION` itself while no tag names it, else `VERSION` raised
 * by the largest bump the fragments ask for. Refused when its tag exists or a tag names a later version.
 */
export function releaseVersion(
  source: string,
  tags: readonly string[],
  fragments: readonly Fragment[],
): string {
  if (fragments.length === 0) {
    throw new Error(`No fragment under ${FRAGMENTS}/: a release needs at least one.`);
  }
  const released = releasedVersions(tags);
  const [major, minor, patch] = semver(source);
  const raised = fragments.some((fragment) => fragment.bump === "minor")
    ? `${String(major)}.${String(minor + 1)}.0`
    : `${String(major)}.${String(minor)}.${String(patch + 1)}`;
  const next = released.includes(source) ? raised : source;
  if (released.includes(next)) {
    throw new Error(`The tag v${next} exists already: a release never publishes a version twice.`);
  }
  const latest = released.at(-1);
  if (latest !== undefined && compare(next, latest) <= 0) {
    throw new Error(
      `v${next} would come after v${latest}, a later version: VERSION is behind the tags.`,
    );
  }
  return next;
}

/** The versions the `v1.2.3` tags name, oldest first; other tags are left out. */
export function releasedVersions(tags: readonly string[]): string[] {
  return tags
    .filter((tag) => /^v\d+\.\d+\.\d+$/u.test(tag))
    .map((tag) => tag.slice(1))
    .toSorted(compare);
}

export function releaseNotes(previous: string | undefined, fragments: readonly Fragment[]): string {
  const changes = fragments.flatMap((fragment) => fragment.changes);
  const notMeasured = fragments.flatMap((fragment) =>
    fragment.notMeasured === undefined ? [] : [fragment.notMeasured],
  );
  return [
    "The extension as a browser loads it. Extract the zip to a folder that stays in place (the browser reads it at each launch), then in `chrome://extensions` or `edge://extensions` turn on developer mode, choose **Load unpacked** and pick the extracted folder, the one that holds `manifest.json`.",
    "**Updating from an earlier version:** export or clear a recording in progress first, since one stored by an earlier version may no longer read; then replace the folder's contents with this zip's files, and close and reopen the browser.",
    "Built from `main` with `bun run build`: readable JavaScript, HTML and CSS, nothing minified.",
    previous === undefined ? "## Changes" : `## Since ${previous}`,
    changes.join("\n"),
    ...(notMeasured.length === 0 ? [] : [`Not measured: ${notMeasured.join(" ")}`]),
  ].join("\n\n");
}

/**
 * Refuses a built `manifest.json` that is not the release of `version`: its `version_name` is `version`, and its
 * `version` is `version` followed by the build number.
 */
export function checkManifest(manifestJson: string, version: string): void {
  const manifest: unknown = JSON.parse(manifestJson);
  if (typeof manifest !== "object" || manifest === null) {
    throw new Error("manifest.json is not an object.");
  }
  const named = "version_name" in manifest ? manifest.version_name : undefined;
  const full = "version" in manifest ? manifest.version : undefined;
  if (
    named !== version ||
    typeof full !== "string" ||
    !new RegExp(`^${version.replaceAll(".", "\\.")}\\.\\d+$`, "u").test(full)
  ) {
    throw new Error(
      `The zip's manifest.json is version ${String(full)} named ${String(named)}, not the release of ${version}.`,
    );
  }
}

export function changedFiles(
  base: ReadonlyMap<string, string>,
  head: ReadonlyMap<string, string>,
): string[] {
  const paths = new Set([...base.keys(), ...head.keys()]);
  return [...paths].filter((path) => base.get(path) !== head.get(path)).toSorted();
}

export interface PullRequest {
  readonly baseVersion: string;
  readonly headVersion: string;
  readonly changed: readonly string[];
  readonly added: readonly string[];
}

/**
 * What stops a pull request: a `VERSION` it changes, since the release chooses it, or a build it changes with no
 * fragment to tell testers. Empty when it may merge.
 */
export function pullRequestProblems(pr: PullRequest): string[] {
  const problems: string[] = [];
  if (pr.baseVersion !== pr.headVersion) {
    problems.push(
      `VERSION goes from ${pr.baseVersion} to ${pr.headVersion} in src/manifest.ts: the release sets it, a pull request leaves it.`,
    );
  }
  if (pr.changed.length > 0 && pr.added.length === 0) {
    problems.push(
      `The build changes (${pr.changed.join(", ")}) and no fragment is added under ${FRAGMENTS}/: add one that tells testers what changes for them.`,
    );
  }
  return problems;
}
