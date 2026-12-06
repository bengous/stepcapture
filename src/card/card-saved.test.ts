import { describe, expect, test } from "bun:test";

import { cardSavedNotice } from "./card-saved.ts";

const MD = "stepcapture/2026-12-04_09-26-53_element-button-archiver/element.md";
const PNG = "stepcapture/2026-12-04_09-26-53_element-button-archiver/element.png";
const FOLDER =
  "/home/testeur/Téléchargements/stepcapture/2026-12-04_09-26-53_element-button-archiver";

describe("cardSavedNotice", () => {
  test("names the folder both files landed in, as the browser wrote it", () => {
    expect(
      cardSavedNotice([
        { file: MD, arrival: { state: "complete", path: `${FOLDER}/element.md` } },
        { file: PNG, arrival: { state: "complete", path: `${FOLDER}/element.png` } },
      ]),
    ).toBe(`Copie impossible sur cette page. Fiche enregistrée dans ${FOLDER}.`);
  });

  test("says which file did not arrive, and where the other one did", () => {
    expect(
      cardSavedNotice([
        {
          file: MD,
          arrival: { state: "complete", path: "C:\\Users\\t\\Desktop\\element.md" },
        },
        { file: PNG, arrival: { state: "interrupted", error: "USER_CANCELED" } },
      ]),
    ).toBe(
      "Copie impossible sur cette page. Fiche incomplète : element.png annulé ; element.md enregistré dans C:\\Users\\t\\Desktop.",
    );
  });

  test("says when neither arrived, and why each failed", () => {
    expect(
      cardSavedNotice([
        { file: MD, arrival: { state: "interrupted", error: "USER_CANCELED" } },
        { file: PNG, arrival: { state: "interrupted", error: "FILE_NO_SPACE" } },
      ]),
    ).toBe(
      "Copie impossible sur cette page, et la fiche n'est pas enregistrée : element.md annulé, element.png en échec (FILE_NO_SPACE).",
    );
  });

  test("gives the reason the browser refused to start a file", () => {
    expect(
      cardSavedNotice([
        { file: MD, arrival: { state: "complete", path: `${FOLDER}/element.md` } },
        { file: PNG, arrival: { state: "interrupted", error: "Invalid URL." } },
      ]),
    ).toBe(
      `Copie impossible sur cette page. Fiche incomplète : element.png en échec (Invalid URL.) ; element.md enregistré dans ${FOLDER}.`,
    );
  });

  test("names each folder when the tester saved the files apart", () => {
    expect(
      cardSavedNotice([
        { file: MD, arrival: { state: "complete", path: "/a/element.md" } },
        { file: PNG, arrival: { state: "complete", path: "/b/element.png" } },
      ]),
    ).toBe(
      "Copie impossible sur cette page. Fiche enregistrée : element.md dans /a, element.png dans /b.",
    );
  });
});
