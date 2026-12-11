import { describe, expect, test } from "bun:test";

import { SessionSchema } from "./session.ts";

const base = {
  name: "Créer un employé",
  startedAt: "2026-12-02T09:15:30.000Z",
  maskValues: false,
  tabId: 1,
  steps: [],
};

describe("SessionSchema", () => {
  test("reads a recording under way with no end, and a stopped one with its end", () => {
    expect(SessionSchema.safeParse({ ...base, recording: true, endedAt: null }).success).toBe(true);
    expect(
      SessionSchema.safeParse({ ...base, recording: false, endedAt: "2026-12-02T09:17:00.000Z" })
        .success,
    ).toBe(true);
  });

  test("refuses a recording under way that has ended, or a stopped one without an end", () => {
    expect(
      SessionSchema.safeParse({ ...base, recording: true, endedAt: "2026-12-02T09:17:00.000Z" })
        .success,
    ).toBe(false);
    expect(SessionSchema.safeParse({ ...base, recording: false, endedAt: null }).success).toBe(
      false,
    );
  });
});
