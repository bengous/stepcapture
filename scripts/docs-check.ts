#!/usr/bin/env bun
// Checks that the docs still name what the tree holds: an agent acts on them without checking again.
// Usage: bun run docs:check   (exit code 1 and one line per problem when one is found)
//
// - a path written in backquotes (`src/mask/fold.ts`, `e2e/*.e2e.ts`) exists, or its pattern matches a file;
// - a name said to be in a file (`SHOT_SPACING_MS` in `src/screenshots/shots.ts`) is written in that file;
// - a link or an image of a doc's prose (`[Keys](recording.md#keys)`, `![demo](docs/demo.gif)`) reaches a tracked file,
//   and the heading its anchor names when it is a doc;
// - each rule's `paths:` matches a file, and AGENTS.md's table names each rule;
// - the agent instructions (AGENTS.md, CLAUDE.md, `.claude/`, `.agents/`) hold no issue or pull request number, no
//   version and no duration, as AGENTS.md's "Keeping these instructions true" asks.
import { readFileSync } from "node:fs";
import { basename, dirname, join, normalize } from "node:path";

/** Where a repository path written in a doc starts. */
const ROOTS = /^(?:src|e2e|bench|scripts|docs|\.github|\.claude|\.agents|release-notes\.d)\//u;

/** A path to fill in (`e2e/NAME.e2e.ts`, `<folder>`), not one to find. */
const PLACEHOLDER = /[<>{}]|\b(?:NAME|FOLDER|ID|N|SHA|BRANCH|FILE)\b/u;

/** Folders empty between two releases: a pattern under them may match nothing. */
const EMPTY_AT_TIMES = /^release-notes\.d\//u;

/** `name` in `file`, `name` (`file`), `name` apart (`file`): a file said, a few words on, to hold the name. */
const NAME_IN_FILE =
  /`([A-Za-z_$][\w$.]*)`[^`\n]{0,10}?(?:in|of|\() ?`([^`\s]+\.(?:ts|css|html|yml|json))`/gu;

/** An issue or pull request number, a version, a duration. */
const STALE = [
  /(?<![\w&/`])#\d+\b/u,
  /\b(?:PR|pull request|issue) #?\d+\b/iu,
  /\bv?\d+\.\d+\.\d+\b/u,
  /\b\d+(?:[.,]\d+)?\s?(?:ms|s|sec|seconds?|min|minutes?|h|hours?)\b/u,
];

const isAgentDoc = (doc: string): boolean =>
  doc === "AGENTS.md" ||
  doc === "CLAUDE.md" ||
  doc.startsWith(".claude/") ||
  doc.startsWith(".agents/");

/** The places where the docs among `tracked` name what is not in it; `read` gives a tracked file's text. */
export function problems(
  tracked: readonly string[],
  read: (path: string) => string,
): readonly string[] {
  const tree = treeOf(tracked);
  const docs = tracked.filter((file) => file.endsWith(".md") && !EMPTY_AT_TIMES.test(file));
  return [
    ...docs.flatMap((doc) => {
      const text = read(doc);
      return [
        ...pathProblems(doc, text, tree),
        ...nameProblems(doc, text, tracked, read),
        ...linkProblems(doc, text, tree, read),
        ...(isAgentDoc(doc) ? staleProblems(doc, text) : []),
      ];
    }),
    ...ruleProblems(tracked, read, tree),
  ];
}

interface Tree {
  readonly exists: (path: string) => boolean;
  readonly matches: (pattern: string) => boolean;
}

function treeOf(tracked: readonly string[]): Tree {
  const paths = new Set([...tracked, ...tracked.flatMap((file) => ancestors(file))]);
  return {
    exists: (path) => paths.has(path),
    matches: (pattern) => {
      const glob = new Bun.Glob(pattern);
      return EMPTY_AT_TIMES.test(pattern) || tracked.some((file) => glob.match(file));
    },
  };
}

/** The repository paths `text` writes in backquotes that `tree` does not hold. */
function pathProblems(doc: string, text: string, tree: Tree): string[] {
  const found: string[] = [];
  for (const [, written = ""] of text.matchAll(/`([^`\s]+)`/gu)) {
    const path = written.replace(/[:#].*$/u, "").replace(/\/$/u, "");
    if (!ROOTS.test(path) || PLACEHOLDER.test(path)) {
      continue;
    }
    if (path.includes("*") ? !tree.matches(path) : !tree.exists(path)) {
      found.push(
        `${doc}: \`${written}\` ${path.includes("*") ? "matches no file" : "does not exist"}`,
      );
    }
  }
  return found;
}

/** A link or an image in Markdown: `[text](target)` or `![text](target "title")`. */
const LINK = /!?\[[^\]\n]*\]\(([^)\s]+)(?:\s+"[^"\n]*")?\)/gu;

/** `text` without its fenced blocks, where a heading or a link is an example. */
const unfenced = (text: string): string => text.replaceAll(/^```[^\n]*\n[\s\S]*?^```/gmu, "");

/** `text` without its fenced blocks and code spans, where a link is an example and not a link. */
const prose = (text: string): string => unfenced(text).replaceAll(/`[^`\n]*`/gu, "");

/** The anchors GitHub gives the headings of `text`: lower case, punctuation dropped, spaces as hyphens. */
function anchorsOf(text: string): ReadonlySet<string> {
  return new Set(
    unfenced(text)
      .split("\n")
      .filter((line) => /^#{1,6} /u.test(line))
      .map((line) =>
        line
          .replace(/^#+ /u, "")
          .trim()
          .toLowerCase()
          .replaceAll(/[^\p{L}\p{N}\s_-]/gu, "")
          .replaceAll(" ", "-"),
      ),
  );
}

/** The links and images of `doc`'s prose whose file the tree does not hold, or whose doc has no such heading. */
function linkProblems(
  doc: string,
  text: string,
  tree: Tree,
  read: (path: string) => string,
): string[] {
  const found: string[] = [];
  for (const [, target = ""] of prose(text).matchAll(LINK)) {
    if (/^[a-z]+:/u.test(target)) {
      continue;
    }
    const [path = "", anchor] = target.split("#");
    const file = path === "" ? doc : normalize(join(dirname(doc), path));
    if (!tree.exists(file)) {
      found.push(`${doc}: the link \`${target}\` reaches no file`);
    } else if (anchor !== undefined && file.endsWith(".md") && !anchorsOf(read(file)).has(anchor)) {
      found.push(`${doc}: the link \`${target}\` names no heading of \`${file}\``);
    }
  }
  return found;
}

/** The names `text` says are in a file that the file does not write. */
function nameProblems(
  doc: string,
  text: string,
  tracked: readonly string[],
  read: (path: string) => string,
): string[] {
  const found: string[] = [];
  for (const [, name = "", file = ""] of text.matchAll(NAME_IN_FILE)) {
    const candidates = whereIs(file, doc, tracked);
    if (candidates.length === 0) {
      found.push(`${doc}: \`${file}\` does not exist`);
    } else if (!candidates.some((one) => holds(read(one), name))) {
      found.push(`${doc}: \`${name}\` is not in \`${candidates.join("`, `")}\``);
    }
  }
  return found;
}

/** The numbers, versions and durations of an agent doc's lines. */
function staleProblems(doc: string, text: string): string[] {
  return text.split("\n").flatMap((line, index) =>
    STALE.map((pattern) => pattern.exec(line))
      .filter((stale) => stale !== null)
      .map((stale) => `${doc}:${String(index + 1)}: \`${stale[0]}\` goes stale in agent docs`),
  );
}

/** The rules whose `paths:` match nothing, and the rules AGENTS.md's table and `.claude/rules/` do not share. */
function ruleProblems(
  tracked: readonly string[],
  read: (path: string) => string,
  tree: Tree,
): string[] {
  const agents = tree.exists("AGENTS.md") ? read("AGENTS.md") : "";
  const table = new Set(
    [...agents.matchAll(/^\| `([\w-]+\.md)` \|/gmu)].map(([, rule = ""]) => rule),
  );
  const rules = tracked.filter((file) => /^\.claude\/rules\/[^/]+\.md$/u.test(file));
  return [
    ...rules.flatMap((rule) => [
      ...[...(read(rule).split("---")[1] ?? "").matchAll(/^\s*-\s*"([^"]+)"/gmu)]
        .map(([, pattern = ""]) => pattern)
        .filter((pattern) => !tree.matches(pattern))
        .map((pattern) => `${rule}: its paths "${pattern}" match no file`),
      ...(table.has(basename(rule))
        ? []
        : [`AGENTS.md: the rule \`${basename(rule)}\` is not in its table`]),
    ]),
    ...[...table]
      .filter((rule) => !tree.exists(`.claude/rules/${rule}`))
      .map((rule) => `AGENTS.md: the rule \`${rule}\` of its table is not under .claude/rules/`),
  ];
}

function ancestors(file: string): string[] {
  const parts = file.split("/").slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

/** The tracked files `file` can name from `doc`: itself, beside the doc, or a file of that name anywhere. */
function whereIs(file: string, doc: string, tracked: readonly string[]): readonly string[] {
  for (const path of [file, normalize(join(dirname(doc), file))]) {
    if (tracked.includes(path)) {
      return [path];
    }
  }
  return file.includes("/") ? [] : tracked.filter((one) => basename(one) === file);
}

/** Whether `code` writes each part of `name` (`PAGE.noticeBackground`) as a word. */
function holds(code: string, name: string): boolean {
  return name
    .split(".")
    .filter((part) => part !== "")
    .every((part) =>
      new RegExp(`(?<![\\w$])${part.replaceAll("$", "\\$")}(?![\\w$])`, "u").test(code),
    );
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..");
  const tracked = Bun.spawnSync(["git", "ls-files"], { cwd: root })
    .stdout.toString()
    .split("\n")
    .filter((file) => file !== "");
  const found = problems(tracked, (path) => readFileSync(join(root, path), "utf8"));
  for (const problem of found) {
    console.error(problem);
  }
  if (found.length > 0) {
    console.error(
      `\n${String(found.length)} place(s) where the docs no longer name what the tree holds.`,
    );
    process.exit(1);
  }
  console.log("The docs name what the tree holds.");
}
