import { describe, expect, test } from "bun:test";

import { quoted } from "../element/describe.ts";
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
  rememberValue("\u200BChat\u2060-message-6601", false);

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

  test("finds a value whatever invisible characters it was typed or is shown with", () => {
    expect(
      hidingRepeats(true, () =>
        withoutRepeats("Re: Chat-message-6601 / Cha\u200Bt-mes\uFEFFsage-6601 / Jean\u200B Dupont"),
      ),
    ).toBe("Re: •••• / •••• / ••••");
    expect(hidingRepeats(true, () => withoutRepeats("\u200B\u200B\u200B\u200B"))).toBe(
      "\u200B\u200B\u200B\u200B",
    );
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

describe("withoutRepeats, a value the page writes in another form", () => {
  rememberValue("Café-Crème-1004", false);
  rememberValue("ｆｕｌｌ-ｗｉｄｔｈ-2002", false);
  rememberValue("Œuvre ﬁnale 3003", false);
  // Four characters as typed, two once its accents are dropped: below the floor.
  rememberValue("éé", false);

  test("finds a value typed with precomposed accents where the page decomposes them (NFD), and the other way round", () => {
    const nfd = "Voir Café-Crème-1004".normalize("NFD");
    expect(hidingRepeats(true, () => withoutRepeats(nfd))).toBe("Voir ••••");
    expect(hidingRepeats(true, () => withoutRepeats(`${nfd}́!`))).toBe("Voir ••••!");
    rememberValue("Zoé-Décomposé-5005".normalize("NFD"), false);
    expect(hidingRepeats(true, () => withoutRepeats("Merci Zoé-Décomposé-5005"))).toBe(
      "Merci ••••",
    );
  });

  test("finds it without its accents, in capitals, in full-width letters, with ligatures and a non-breaking space", () => {
    expect(hidingRepeats(true, () => withoutRepeats("Titre: CAFE-CREME-1004."))).toBe(
      "Titre: ••••.",
    );
    expect(
      hidingRepeats(true, () => withoutRepeats("full-width-2002 / ＣＡＦÉ-ＣＲÈＭＥ-１００４")),
    ).toBe("•••• / ••••");
    expect(hidingRepeats(true, () => withoutRepeats("Œuvre finale 3003"))).toBe("••••");
    expect(hidingRepeats(true, () => withoutRepeats("Œuvre ﬁnale​ 3003, fin"))).toBe("••••, fin");
  });

  test("leaves the text around a match as the page wrote it", () => {
    const around = "Résumé: été ﬃ café-crème-1004 ﬀ, Noël".normalize("NFD");
    const shown = hidingRepeats(true, () => withoutRepeats(around));
    expect(shown).toBe(`${"Résumé: été ﬃ".normalize("NFD")} •••• ${"ﬀ, Noël".normalize("NFD")}`);
  });

  test("the floor counts the value once folded", () => {
    expect(hidingRepeats(true, () => withoutRepeats("Idée, ee, éé"))).toBe("Idée, ee, éé");
  });
});

describe("withoutRepeats, scripts whose combining marks are letters", () => {
  rememberValue("दिल्ली", false);
  rememberValue("สุดา", false);
  rememberValue("שָׁלוֹם רב", false);
  rememberValue("Nguyễn Thị", false);
  rememberValue("ガラス窓口", false);
  // Six characters as typed, three letters without the vowel signs: the floor counts what was typed, and a value whose
  // letters alone are under it is looked for with its vowel signs.
  rememberValue("بَيْتٌ", false);
  rememberValue("مَدْرَسَة", false);

  test("a Devanagari or Thai vowel sign is part of the word: the value is remembered and found", () => {
    expect(hidingRepeats(true, () => withoutRepeats("नई दिल्ली शहर"))).toBe("नई •••• शहर");
    expect(hidingRepeats(true, () => withoutRepeats("คุณสุดา"))).toBe("คุณ••••");
    // Without its vowel signs it is another word.
    expect(hidingRepeats(true, () => withoutRepeats("दलल सดา"))).toBe("दलल सดา");
  });

  test("Hebrew points and Vietnamese stacked accents are dropped, Japanese voicing marks kept", () => {
    expect(hidingRepeats(true, () => withoutRepeats("שלום רב!"))).toBe("••••!");
    expect(hidingRepeats(true, () => withoutRepeats("Mme NGUYEN THI"))).toBe("Mme ••••");
    expect(hidingRepeats(true, () => withoutRepeats("カラス窓口"))).toBe("カラス窓口");
    expect(hidingRepeats(true, () => withoutRepeats("في بَيْتٌ"))).toBe("في ••••");
    expect(hidingRepeats(true, () => withoutRepeats("في مدرسة"))).toBe("في ••••");
  });

  test("a value of fewer letters than the floor without its marks is not looked for as those letters", () => {
    expect(hidingRepeats(true, () => withoutRepeats("في بيت"))).toBe("في بيت");
  });
});
