import { expect, test } from "bun:test";

import { exportFailed, exportLine } from "./export-line.ts";

const complete = {
  id: 3,
  file: "stepcapture/2026-12-08_test.zip",
  arrival: { state: "complete", path: "/home/t/Downloads/stepcapture/2026-12-08_test.zip" },
} as const;

test("an export written in the chosen folder names the folder and the file, not a path", () => {
  const written = { folder: "Tests", file: "2026-12-08_test.zip" };
  expect(exportLine(written)).toBe("Exporté dans le dossier « Tests » : 2026-12-08_test.zip");
  expect(exportFailed(written)).toBe(false);
});

test("an export sent under Downloads in place of the chosen folder says why and where it went", () => {
  const fallback = { ...complete, unreachable: { folder: "Tests", reason: "il n'existe plus" } };
  expect(exportLine(fallback)).toBe(
    "Le dossier « Tests » choisi dans les réglages n'a pas pu être écrit (il n'existe plus) : l'export va sous Téléchargements. Exporté : /home/t/Downloads/stepcapture/2026-12-08_test.zip",
  );
  expect(exportFailed(fallback)).toBe(true);
});

test("an export under Downloads with no folder chosen reads as before", () => {
  expect(exportLine(complete)).toBe("Exporté : /home/t/Downloads/stepcapture/2026-12-08_test.zip");
  expect(exportFailed(complete)).toBe(false);
  expect(exportLine(null)).toBe("");
  expect(exportLine("preparing")).toBe("Préparation de l'export…");
  expect(exportLine({ images: 12, of: 48 })).toBe("Préparation de l'export : image 12 sur 48…");
});
