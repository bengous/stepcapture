// What the popup says of the last export: written in the folder chosen on disk, or downloaded under Downloads, as the
// browser reports it, and why not in the chosen folder when it went under Downloads in its place.
import type { Downloaded } from "../export/export.ts";
import type { Replies } from "../messages.ts";

const AGAIN = "L'enregistrement est conservé : « Valider et exporter » le relance.";
export const PREPARING = "Préparation de l'export…";

/** What became of a download, as the browser says: a dialog may hold it, and the tester may cancel it. */
function downloadLine({ file, arrival }: Downloaded): string {
  switch (arrival.state) {
    case "saving":
      return `Export en cours vers Téléchargements/${file} : le navigateur peut demander où l'enregistrer.`;
    case "complete":
      return `Exporté : ${arrival.path}`;
    case "interrupted":
      return arrival.error === "USER_CANCELED"
        ? `Export annulé : le fichier n'a pas été enregistré. ${AGAIN}`
        : `L'export a échoué (${arrival.error}) : le fichier n'a pas été enregistré. ${AGAIN}`;
    default: {
      const unknown: never = arrival;
      throw new Error(`Unknown download state: ${JSON.stringify(unknown)}`);
    }
  }
}

/** What became of the last export: written in the folder chosen on disk, or downloaded, and why not in that folder. */
export function exportLine(followed: Replies["export-state"]): string {
  if (followed === null) {
    return "";
  }
  if (followed === "preparing") {
    return PREPARING;
  }
  if ("images" in followed) {
    return `Préparation de l'export : image ${String(followed.images)} sur ${String(followed.of)}…`;
  }
  if (!("id" in followed)) {
    return `Exporté dans le dossier « ${followed.folder} » : ${followed.file}`;
  }
  const line = downloadLine(followed);
  return followed.unreachable === undefined
    ? line
    : `Le dossier « ${followed.unreachable.folder} » choisi dans les réglages n'a pas pu être écrit (${followed.unreachable.reason}) : l'export va sous Téléchargements. ${line}`;
}

export const exportFailed = (followed: Replies["export-state"]): boolean =>
  followed !== null &&
  followed !== "preparing" &&
  "id" in followed &&
  (followed.arrival.state === "interrupted" || followed.unreachable !== undefined);
