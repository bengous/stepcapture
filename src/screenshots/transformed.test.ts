import { describe, expect, test } from "bun:test";

import { turnsBy, turnsStyle } from "./transformed.ts";

function style(properties: Record<string, string>): Parameters<typeof turnsStyle>[0] {
  return {
    transform: properties["transform"] ?? "none",
    getPropertyValue: (name: string) => properties[name] ?? "",
  };
}

describe("turnsBy", () => {
  test("no transform, or one that only moves, keeps the frame as laid out", () => {
    expect(turnsBy("none")).toBe(false);
    expect(turnsBy("matrix(1, 0, 0, 1, 12, 4)")).toBe(false);
    expect(turnsBy("matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 0, 1)")).toBe(false);
    // A full turn, as Chromium computes it.
    expect(turnsBy("matrix(1, -2.44929e-16, 2.44929e-16, 1, 0, 0)")).toBe(false);
  });

  test("a mirror, a half turn, a scale, a skew or a perspective does more", () => {
    expect(turnsBy("matrix(-1, 0, 0, 1, 0, 0)")).toBe(true);
    expect(turnsBy("matrix(-1, 1.22465e-16, -1.22465e-16, -1, 0, 0)")).toBe(true);
    expect(turnsBy("matrix(1, 0, 0, -1, 0, 0)")).toBe(true);
    expect(turnsBy("matrix(0.8, 0, 0, 0.8, 0, 0)")).toBe(true);
    expect(turnsBy("matrix(1, 0, 0.5, 1, 0, 0)")).toBe(true);
    expect(turnsBy("matrix3d(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)")).toBe(true);
    expect(turnsBy("matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -0.002, 0, 0, 0, 1)")).toBe(true);
  });

  test("a value it cannot read counts as one that turns", () => {
    expect(turnsBy("rotate(180deg)")).toBe(true);
    expect(turnsBy("matrix(1, 0, 0)")).toBe(true);
    expect(turnsBy("matrix(1, 0, 0, NaN, 0, 0)")).toBe(true);
  });
});

describe("turnsStyle", () => {
  test("the rotate and scale properties, which transform does not show, and a motion path turn", () => {
    expect(turnsStyle(style({}))).toBe(false);
    expect(turnsStyle(style({ rotate: "none", scale: "none", "offset-path": "none" }))).toBe(false);
    expect(turnsStyle(style({ rotate: "180deg" }))).toBe(true);
    expect(turnsStyle(style({ rotate: "x 180deg" }))).toBe(true);
    expect(turnsStyle(style({ rotate: "10deg" }))).toBe(true);
    expect(turnsStyle(style({ rotate: "0.5turn" }))).toBe(true);
    expect(turnsStyle(style({ scale: "-1 1" }))).toBe(true);
    expect(turnsStyle(style({ scale: "1 1 -1" }))).toBe(true);
    expect(turnsStyle(style({ "offset-path": 'path("M 0 0 L 100 100")' }))).toBe(true);
    expect(turnsStyle(style({ transform: "matrix(-1, 0, 0, 1, 0, 0)" }))).toBe(true);
  });

  test("a turn of nothing or a scale of one keeps the frame as laid out", () => {
    expect(turnsStyle(style({ rotate: "0deg" }))).toBe(false);
    expect(turnsStyle(style({ rotate: "0 0 1 0deg" }))).toBe(false);
    expect(turnsStyle(style({ scale: "1" }))).toBe(false);
    expect(turnsStyle(style({ scale: "1 1 1" }))).toBe(false);
  });
});
