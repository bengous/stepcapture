import { describe, expect, test } from "bun:test";

import { rememberValue } from "../mask/mask.ts";
import { rememberedIn, shareRemembered } from "./frame-memory.ts";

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

  test("reads nothing from a frame with no recorder, or one that answers something else", () => {
    const into = new Map<string, boolean>();
    rememberedIn({} as Window, into);
    rememberedIn({ stepcaptureRemembered: () => [[1, "x"], "y"] } as unknown as Window, into);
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
