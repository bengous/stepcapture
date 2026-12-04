import { describe, expect, test } from "bun:test";

import type { Attribute } from "./describe.ts";
import { isEcho, MASK, maskedEchoes } from "./mask.ts";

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

describe("maskedEchoes", () => {
  const field: readonly Attribute[] = [
    ["type", "password"],
    ["name", "pwd"],
    ["ng-reflect-name", "pwd"],
    ["ng-reflect-model", "Hunter2-SECRET-abcdefghijklmno"],
    ["value", "Hunter2"],
    ["aria-valuetext", ""],
  ];

  test("masks each echo, keeps its name, and leaves an empty one and every other attribute", () => {
    expect(maskedEchoes(field, true)).toEqual([
      ["type", "password"],
      ["name", "pwd"],
      ["ng-reflect-name", "pwd"],
      ["ng-reflect-model", MASK],
      ["value", MASK],
      ["aria-valuetext", ""],
    ]);
  });

  test("changes nothing when the value is not masked", () => {
    expect(maskedEchoes(field, false)).toEqual(field);
  });
});
