import { describe, expect, test } from "bun:test";

import { checkFolder } from "./folder.ts";

const reasonOf = (typed: string): string => {
  const checked = checkFolder(typed);
  return checked.ok ? "" : checked.reason;
};

describe("checkFolder", () => {
  test("keeps a relative path, joined by /", () => {
    expect(checkFolder("stepcapture")).toEqual({ ok: true, folder: "stepcapture" });
    expect(checkFolder(" recette\\lot 1 ")).toEqual({ ok: true, folder: "recette/lot 1" });
    expect(checkFolder("Recette état/été")).toEqual({ ok: true, folder: "Recette état/été" });
  });

  test("refuses a path that leaves Downloads", () => {
    expect(reasonOf("../ailleurs")).toContain("doit rester sous Téléchargements");
    expect(reasonOf("a/../../b")).toContain("doit rester sous Téléchargements");
    expect(reasonOf("./a")).toContain("« . »");
    expect(reasonOf("/home/x")).toContain("chemin relatif");
    expect(reasonOf("C:\\Exports")).toContain("chemin relatif");
  });

  test("refuses what Windows or Linux refuses in a name", () => {
    expect(reasonOf("rapport:final")).toContain("« : »");
    expect(reasonOf("a:b")).toContain("chemin relatif");
    expect(reasonOf("rapport?")).toContain("« ? »");
    expect(reasonOf("100%")).toContain("« % »");
    expect(reasonOf("a\u0001b")).toContain("invisible ou de contrôle");
    expect(reasonOf("fin.")).toContain("commence ou finit");
    expect(reasonOf("~/exports")).toContain("commence ou finit");
    expect(reasonOf(".stepcapture")).toContain("commence ou finit");
    expect(reasonOf("a/ b")).toContain("commence ou finit");
    expect(reasonOf("a\u00A0/b")).toContain("commence ou finit");
    expect(reasonOf("a\u200Bb")).toContain("invisible");
    expect(reasonOf("x.LNK")).toContain("extension");
    expect(reasonOf("x.{a}")).toContain("extension");
    expect(reasonOf("Desktop.ini")).toContain("réservé");
    expect(reasonOf("con")).toContain("réservé");
    expect(reasonOf("exports/LPT1.txt")).toContain("réservé");
    expect(reasonOf("a//b")).toContain("vide");
    expect(reasonOf("a/")).toContain("vide");
    expect(reasonOf("   ")).toBe("Le dossier est vide.");
    expect(reasonOf("x".repeat(121))).toContain("120 caractères");
  });

  test("accepts names that only look reserved", () => {
    expect(checkFolder("console").ok).toBe(true);
    expect(checkFolder("com10").ok).toBe(true);
    expect(checkFolder("a~b/x.lnk.txt/a\u00A0b").ok).toBe(true);
  });
});
