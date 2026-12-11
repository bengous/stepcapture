import { describe, expect, test } from "bun:test";

import { rememberValue } from "../mask/mask.ts";
import { rememberedAround, rememberedIn, shareRemembered } from "./frame-memory.ts";

describe("rememberedIn", () => {
  test("reads what the recorder of a frame remembers, a password staying one", () => {
    rememberValue("Puce-Cadre-44", false);
    rememberValue("Secret-Cadre-55", true);
    shareRemembered();
    const into = new Map([["secret-cadre-55", false]]);
    rememberedIn(globalThis as unknown as Window, into);
    expect(into.get("puce-cadre-44")).toBe(false);
    expect(into.get("secret-cadre-55")).toBe(true);
  });

  test("a value known as a password stays one when a frame remembers it typed in clear", () => {
    const into = new Map([["code-cadre-66", true]]);
    rememberedIn(
      { stepcaptureRemembered: () => [["code-cadre-66", false]] } as unknown as Window,
      into,
    );
    expect(into.get("code-cadre-66")).toBe(true);
  });

  test("reads nothing from a frame with no recorder, or one that answers something else", () => {
    const into = new Map<string, boolean>();
    rememberedIn({} as Window, into);
    rememberedIn(
      {
        stepcaptureRemembered: () => [[1, "x"], "y", [2, true], ["clef", "oui"]],
      } as unknown as Window,
      into,
    );
    rememberedIn(
      {
        get stepcaptureRemembered(): never {
          throw new Error("another origin");
        },
      } as unknown as Window,
      into,
    );
    expect(into.size).toBe(0);
  });
});

interface FakeView {
  parent: FakeView;
  frames: FakeView[];
  location: { href: string };
  stepcaptureRemembered?: () => [string, boolean][];
}

function view(remembered: [string, boolean][], frames: FakeView[] = []): FakeView {
  const made = {
    frames,
    location: { href: "https://app.example/" },
    stepcaptureRemembered: () => remembered,
  } as unknown as FakeView;
  made.parent = made;
  for (const frame of frames) {
    frame.parent = made;
  }
  return made;
}

/** A frame of another origin: its address and its memory cannot be read. */
function foreign(remembered: [string, boolean][]): FakeView {
  const made = view(remembered);
  Object.defineProperty(made, "location", {
    get: () => {
      throw new DOMException("Blocked a frame", "SecurityError");
    },
  });
  Object.defineProperty(made, "stepcaptureRemembered", {
    get: () => {
      throw new DOMException("Blocked a frame", "SecurityError");
    },
  });
  return made;
}

describe("rememberedAround", () => {
  test("reads the memories of the frames of its origin, up to the outermost and down to every one, not another origin's", () => {
    const editor = view([["texte-editeur", false]]);
    const nested = view([["texte-imbrique", false]]);
    const sibling = view([["texte-voisin", true]], [nested]);
    const ad = foreign([["pub-secrete", false]]);
    const page = view([["valeur-page", false]], [editor, sibling, ad]);
    for (const from of [page, editor, nested]) {
      const read = rememberedAround(from as unknown as Window);
      expect([...read.keys()].toSorted()).toEqual([
        "texte-editeur",
        "texte-imbrique",
        "texte-voisin",
        "valeur-page",
      ]);
      expect(read.get("texte-voisin")).toBe(true);
    }
  });

  test("reads a page whose frames hold each other to a bounded depth, and ends", () => {
    const looped = view([["texte-boucle", false]]);
    looped.frames.push(looped);
    expect([...rememberedAround(looped as unknown as Window).keys()]).toEqual(["texte-boucle"]);
  });

  test("a frame inside one of another origin reads its own memory only", () => {
    const inner = view([["texte-interne", false]]);
    const outer = foreign([["texte-externe", false]]);
    inner.parent = outer;
    expect([...rememberedAround(inner as unknown as Window).keys()]).toEqual(["texte-interne"]);
  });
});
