import { describe, expect, test } from "bun:test";

import { copies, significant, WINDOW } from "./duplication.ts";

/** A function of `WINDOW` lines that say something, each different. */
const BODY = Array.from(
  { length: WINDOW },
  (_, at) => `  const step${String(at)} = read(${String(at)});`,
);

const found = (files: Record<string, string>) =>
  copies(Object.entries(files).map(([file, code]) => significant(file, code)));

describe("duplication", () => {
  test("a run of lines written in two files is a copy, each of its lines counted at both places", () => {
    const code = ["function a() {", ...BODY, "}"].join("\n");
    const result = found({
      "e2e/a.ts": code,
      "e2e/b.ts": code.replace("function a", "function b"),
    });
    expect(result.lines).toBe(2 * WINDOW);
    expect(result.groups).toEqual([["e2e/a.ts:2-7", "e2e/b.ts:2-7"]]);
  });

  test("a run shorter than the window is not a copy", () => {
    const code = BODY.slice(1).join("\n");
    expect(found({ "e2e/a.ts": code, "e2e/b.ts": code }).lines).toBe(0);
  });

  test("the same lines, spaced or indented otherwise, are a copy", () => {
    const spaced = BODY.map((line) => `    ${line.replaceAll(" = ", "   =   ")}`).join("\n");
    expect(found({ "e2e/a.ts": BODY.join("\n"), "e2e/b.ts": spaced }).lines).toBe(2 * WINDOW);
  });

  test("imports, comments, blank lines, closing punctuation and a word alone are not compared", () => {
    const noise = [
      'import { a } from "./a.ts";',
      "import {",
      "  b,",
      "  c,",
      '} from "./b.ts";',
      'export { d } from "./d.ts";',
      "// the same comment",
      "/**",
      " * a block of comment",
      " */",
      "",
      "});",
      "  null,",
      "  document,",
      "]",
    ].join("\n");
    expect(significant("e2e/a.ts", noise)).toEqual([]);
    expect(found({ "e2e/a.ts": noise, "e2e/b.ts": noise }).lines).toBe(0);
  });

  test("a copy inside one file counts too", () => {
    const code = [...BODY, "other();", ...BODY].join("\n");
    expect(found({ "e2e/a.ts": code }).lines).toBe(2 * WINDOW);
  });
});
