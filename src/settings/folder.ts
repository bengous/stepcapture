// The export folder a tester chooses, under the browser's Downloads folder: `chrome.downloads` writes nowhere else.
// The reasons are shown on the settings page as they are, in its language.

// What Chromium's downloads API answers "Invalid filename" to, as measured name by name (`e2e/settings.e2e.ts`
// replays the table): Windows' reserved names, the shell's own files and extensions, and characters a name cannot hold.
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$|^(?:desktop\.ini|thumbs\.db)$/iu;
const SHELL_EXTENSION = /\.(?:lnk|local|url|scf|\{[^}]*\})$/iu;
const REFUSED_CHARACTERS = /[<>:"|?*%]/u;
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Noncharacter_Code_Point}]/u;
const MAX_LENGTH = 120;

export type FolderCheck =
  | { readonly ok: true; readonly folder: string }
  | { readonly ok: false; readonly reason: string };

function segmentProblem(segment: string): string | null {
  if (segment === "") {
    return "Un nom de dossier est vide (deux « / » de suite, ou un « / » au début ou à la fin).";
  }
  if (segment === "." || segment === "..") {
    return `« ${segment} » ne peut pas être un dossier : le chemin doit rester sous Téléchargements.`;
  }
  const refused = REFUSED_CHARACTERS.exec(segment);
  if (refused !== null) {
    return `« ${segment} » contient « ${refused[0]} », que Windows refuse ou que le navigateur remplace dans un nom de dossier.`;
  }
  if (INVISIBLE.test(segment)) {
    return `« ${segment} » contient un caractère invisible ou de contrôle, que le navigateur refuse.`;
  }
  if (/^[\s.~]|[\s.~]$/u.test(segment)) {
    return `« ${segment} » commence ou finit par une espace, un point ou un « ~ », que le navigateur refuse.`;
  }
  if (RESERVED.test(segment)) {
    return `« ${segment} » est un nom réservé par Windows.`;
  }
  if (SHELL_EXTENSION.test(segment)) {
    return `« ${segment} » finit par une extension que Windows exécute (raccourci, lien), que le navigateur refuse.`;
  }
  return null;
}

/** The folder as `chrome.downloads` takes it, segments joined by `/`, or why it is refused. */
export function checkFolder(typed: string): FolderCheck {
  const folder = typed.trim().replaceAll("\\", "/");
  if (folder === "") {
    return { ok: false, reason: "Le dossier est vide." };
  }
  if (folder.startsWith("/") || /^[a-z]:/iu.test(folder)) {
    return {
      ok: false,
      reason:
        "Le dossier doit être un chemin relatif, sous Téléchargements, sans « / » ni lecteur au début.",
    };
  }
  if (folder.length > MAX_LENGTH) {
    return { ok: false, reason: `Le chemin dépasse ${String(MAX_LENGTH)} caractères.` };
  }
  for (const segment of folder.split("/")) {
    const reason = segmentProblem(segment);
    if (reason !== null) {
      return { ok: false, reason };
    }
  }
  return { ok: true, folder };
}
