// Deleting a step of the recording, which keeps every screenshot the stored recording names in storage: the step leaves
// the recording before its screenshot leaves storage, so a write refused midway leaves the recording as it was, or
// without the step, and it still exports. A screenshot storage refuses to remove, or that a worker stopped in between
// did not get to remove, stays there, named by no step, until the recording is cleared or another one starts
// (`removeShots` in `./storage.ts`).

import { forgetExport } from "../export/export.ts";
import { load, messageOf, save, serial } from "./storage.ts";

/**
 * Deletes the step at `index`, and says what the tester is told when its screenshot stays in storage, `null` when it
 * does not. A refusal before the step is deleted rejects, with what the tester is told.
 */
export function deleteStep(index: number): Promise<string | null> {
  return serial(async () => {
    const session = await load();
    const removed = session?.steps[index];
    if (session === null || removed === undefined) {
      throw new Error(`No step ${String(index + 1)}.`);
    }
    try {
      // The last export's outcome is that of the recording with the step: it goes first, and a refusal keeps the step.
      await forgetExport();
      await save({ ...session, steps: session.steps.toSpliced(index, 1) });
    } catch (error) {
      throw new Error(`L'étape n'a pas été supprimée : ${messageOf(error)}`, { cause: error });
    }
    if (removed.shot === null) {
      return null;
    }
    try {
      await chrome.storage.local.remove(removed.shot);
      return null;
    } catch (error) {
      return `L'étape est supprimée, mais sa capture reste dans le navigateur jusqu'à ce que l'enregistrement soit effacé : ${messageOf(error)}`;
    }
  });
}
