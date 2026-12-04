// The export folder a tester chooses, under the browser's Downloads folder: `chrome.downloads` writes nowhere else.
// The reasons are shown on the settings page as they are, in its language.

const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/iu;
// oxlint-disable-next-line no-control-regex -- control characters are exactly what Windows refuses in a name
const REFUSED_CHARACTERS = /[<>:"|?*\u0000-\u001F]/u;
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
    const shown = refused[0] < " " ? "un caractère de contrôle" : `« ${refused[0]} »`;
    return `« ${segment} » contient ${shown}, que Windows refuse dans un nom de dossier.`;
  }
  if (/[. ]$/u.test(segment)) {
    return `« ${segment} » finit par un point ou une espace, que Windows retire du nom.`;
  }
  if (RESERVED.test(segment)) {
    return `« ${segment} » est un nom réservé par Windows.`;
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
