import { describe, expect, test } from "bun:test";

import type { Step } from "../export/session.ts";
import { isArrival, phasesOf } from "./phases.ts";

const open = (path: string): Step => ({
  kind: "navigate",
  at: "",
  url: `https://shop.test${path}`,
  title: "",
  frameUrl: null,
  target: null,
  note: "",
  shot: null,
  shotError: "none",
  highlight: null,
});

function act(kind: Exclude<Step["kind"], "navigate">, path: string, openingTag = "<button>"): Step {
  return {
    kind,
    at: "",
    url: `https://shop.test${path}`,
    title: "",
    frameUrl: null,
    note: kind === "expect" ? "Le panier compte 1 article" : "",
    shot: null,
    shotError: "none",
    highlight: null,
    target: {
      description: {
        tag: "input",
        role: "",
        name: "",
        label: "",
        text: "",
        heading: "",
        openingTag,
      },
      xpaths: [],
      block: { container: "", html: "" },
      context: [],
      state: { text: "", value: null, checked: null, disabled: false, visible: true },
    },
  };
}

const signIn = [
  open("/"),
  act("fill", "/", '<input id="user-name">'),
  act("fill", "/", '<input type="password" id="password">'),
  act("click", "/"),
];

describe("phasesOf", () => {
  test("a sign-in page sets the scene, what follows is done, an expected result is checked", () => {
    const steps = [
      ...signIn,
      open("/inventory"),
      act("click", "/inventory"),
      act("expect", "/inventory"),
    ];
    expect(phasesOf(steps)).toEqual(["given", "given", "given", "given", "when", "when", "then"]);
  });

  test("without a password, only the first step sets the scene", () => {
    const steps = [open("/"), act("fill", "/"), act("click", "/")];
    expect(phasesOf(steps)).toEqual(["given", "when", "when"]);
  });

  test("a recording that ends on its sign-in page has no scene to set beyond its first step", () => {
    expect(phasesOf(signIn)).toEqual(["given", "when", "when", "when"]);
  });

  test("a page opened again on the same address ends the first page", () => {
    const steps = [
      open("/"),
      act("fill", "/", '<input type="password">'),
      open("/"),
      act("click", "/"),
    ];
    expect(phasesOf(steps)).toEqual(["given", "given", "when", "when"]);
  });

  test("no steps, no phases", () => {
    expect(phasesOf([])).toEqual([]);
  });
});

describe("isArrival", () => {
  test("a page opened by the click before it is where that click led", () => {
    const steps = [...signIn, open("/inventory"), open("/about")];
    expect(isArrival(steps, 4)).toBe(true);
    expect(isArrival(steps, 5)).toBe(false);
    expect(isArrival(steps, 0)).toBe(false);
    expect(isArrival(steps, 3)).toBe(false);
  });
});
