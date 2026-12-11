import { describe, expect, test } from "bun:test";

import { turnsSpaced } from "./turns.ts";

describe("turnsSpaced", () => {
  test("serves the captures waiting by when they were asked for, not by when they came to wait", async () => {
    const slot = turnsSpaced(30);
    const served: string[] = [];
    const first = slot(100).then(() => served.push("first"));
    await Bun.sleep(5);
    // While the first holds the moment, two captures asked later come to wait, then one asked before them all.
    const later = slot(300).then(() => served.push("later"));
    const after = slot(200).then(() => served.push("after"));
    const retaken = slot(50).then(() => served.push("retaken"));
    await Promise.all([first, later, after, retaken]);
    expect(served).toEqual(["first", "retaken", "after", "later"]);
  });

  test("keeps the moments spaced", async () => {
    const slot = turnsSpaced(40);
    const at: number[] = [];
    await Promise.all([1, 2, 3].map((asked) => slot(asked).then(() => at.push(Date.now()))));
    const [first = 0, second = 0, third = 0] = at;
    expect(second - first).toBeGreaterThanOrEqual(35);
    expect(third - second).toBeGreaterThanOrEqual(35);
  });
});
