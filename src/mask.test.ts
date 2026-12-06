import { describe, expect, test } from "bun:test";

import { quoted } from "./describe.ts";
import {
  hidingRepeats,
  isEcho,
  REPEAT_FLOOR,
  rememberValue,
  showsRepeat,
  withoutRepeats,
} from "./mask.ts";

describe("isEcho", () => {
  test("the attributes a page fills from a control's value", () => {
    for (const name of [
      "value",
      "ng-reflect-model",
      "ng-reflect-value",
      "ng-reflect-value-indicator-text",
      "ng-reflect-ng-model",
      "aria-valuenow",
      "aria-valuetext",
    ]) {
      expect([name, isEcho(name)]).toEqual([name, true]);
    }
  });

  test("not the bindings that name or configure a control", () => {
    for (const name of [
      "name",
      "ng-reflect-name",
      "ng-reflect-form",
      "ng-reflect-id",
      "ng-reflect-type",
      "ng-reflect-placeholder",
      "ng-reflect-modelling",
      "aria-valuemax",
      "aria-label",
      "data-value-id",
      "placeholder",
    ]) {
      expect([name, isEcho(name)]).toEqual([name, false]);
    }
  });
});

describe("withoutRepeats", () => {
  rememberValue("Zq7-name-7707", false);
  rememberValue("Pw (secret) [1]+$^.*?{x}|\\/", true);
  rememberValue("Jean  Dupont", false);
  rememberValue("Bob", false);

  test("masks nothing outside hidingRepeats", () => {
    expect(withoutRepeats("Hi Zq7-name-7707")).toBe("Hi Zq7-name-7707");
  });

  test("masks every remembered value with the mask option, whatever its case and spacing", () => {
    expect(
      hidingRepeats(true, () =>
        withoutRepeats("Hi ZQ7-NAME-7707, jean\n dupont, Pw (secret) [1]+$^.*?{x}|\\/"),
      ),
    ).toBe("Hi ••••, ••••, ••••");
  });

  test("masks only the passwords without the mask option", () => {
    expect(
      hidingRepeats(false, () => withoutRepeats("Zq7-name-7707 Pw (secret) [1]+$^.*?{x}|\\/")),
    ).toBe("Zq7-name-7707 ••••");
  });

  test("keeps a value shorter than the floor, which would mask ordinary words", () => {
    expect(REPEAT_FLOOR).toBe(4);
    expect(hidingRepeats(true, () => withoutRepeats("Bob, Bobby"))).toBe("Bob, Bobby");
  });

  test("quoted, which every text of a step goes through, masks before a cut", () => {
    expect(hidingRepeats(true, () => quoted("  Hi   Zq7-name-7707 "))).toBe("Hi ••••");
    expect(showsRepeat("//h2[normalize-space()='Hi Zq7-name-7707']")).toBe(false);
    expect(
      hidingRepeats(true, () => showsRepeat("//h2[normalize-space()='Hi Zq7-name-7707']")),
    ).toBe(true);
  });
});
