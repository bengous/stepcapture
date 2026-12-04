import { describe, expect, test } from "bun:test";

import { isEcho } from "./mask.ts";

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
