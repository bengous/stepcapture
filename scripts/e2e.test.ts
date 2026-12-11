import { describe, expect, test } from "bun:test";

import { endedLine } from "../e2e/checks.ts";
import { verdict } from "./e2e.ts";

const lines = (...all: string[]): string => `${all.join("\n")}\n`;

describe("the verdict on a run of an e2e file", () => {
  test("green: exit 0, ok lines, and finish's count of them", () => {
    expect(verdict(0, lines("ok   one", "ok   two", "", endedLine(2, 0)))).toBe("");
  });

  test("red on its exit code", () => {
    expect(verdict(1, lines("ok   one", "FAIL two", endedLine(1, 1)))).toBe("exit code 1");
  });

  test("red on a FAIL line under exit code 0, as a broken finish would answer", () => {
    expect(verdict(0, lines("ok   one", "FAIL two", endedLine(1, 1)))).toContain("FAIL line");
  });

  test("red when no check ran", () => {
    expect(verdict(0, lines("Browser: Chromium", endedLine(0, 0)))).toBe("no check ran");
  });

  test("red when the file ended before finish", () => {
    expect(verdict(0, lines("ok   one", "ok   two"))).toContain("before `finish`");
  });

  test("red when finish's count is not the lines printed", () => {
    expect(verdict(0, lines("ok   one", endedLine(2, 0)))).toContain("printed 1 ok");
    expect(verdict(0, lines("ok   one", endedLine(1, 0), endedLine(1, 0)))).toContain(
      "printed 1 ok",
    );
  });
});
