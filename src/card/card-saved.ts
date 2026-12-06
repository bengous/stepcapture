// What the page says once the card files, which a page that refuses the clipboard gets, have each landed or not.
import type { PageMessage } from "../messages.ts";

type SavedFile = Extract<PageMessage, { type: "card-saved" }>["files"][number];

export const SAVING_CARD =
  "Copie impossible sur cette page. Enregistrement de la fiche en fichiers…";

const lastSeparator = (path: string): number =>
  Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
const nameOf = (path: string): string => path.slice(lastSeparator(path) + 1);
const folderOf = (path: string): string => path.slice(0, lastSeparator(path));

function why({ arrival }: SavedFile): string {
  if (arrival.state === "interrupted") {
    return arrival.error === "USER_CANCELED" ? "annulé" : `en échec (${arrival.error})`;
  }
  return "en cours";
}

/** Where the files that landed are: their folder when they share one, else each file's. */
function landedWhere(paths: readonly string[]): string {
  const folders = new Set(paths.map((path) => folderOf(path)));
  return folders.size === 1
    ? `dans ${[...folders].join("")}`
    : `: ${paths.map((path) => `${nameOf(path)} dans ${folderOf(path)}`).join(", ")}`;
}

export function cardSavedNotice(files: readonly SavedFile[]): string {
  const landed = files.flatMap(({ arrival }) =>
    arrival.state === "complete" ? [arrival.path] : [],
  );
  const missing = files
    .filter(({ arrival }) => arrival.state !== "complete")
    .map((file) => `${nameOf(file.file)} ${why(file)}`);
  if (missing.length === 0) {
    return `Copie impossible sur cette page. Fiche enregistrée ${landedWhere(landed)}.`;
  }
  if (landed.length === 0) {
    return `Copie impossible sur cette page, et la fiche n'est pas enregistrée : ${missing.join(", ")}.`;
  }
  const names = landed.map((path) => nameOf(path)).join(", ");
  return `Copie impossible sur cette page. Fiche incomplète : ${missing.join(", ")} ; ${names} enregistré ${landedWhere(landed)}.`;
}
