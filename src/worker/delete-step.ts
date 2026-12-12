// Deleting a step of the recording, which keeps every screenshot the stored recording names in storage: the step leaves
// the recording before its screenshot leaves storage, so a write refused midway leaves the recording as it was, or
// without the step, and it still exports. A screenshot storage refuses to remove stays there, named by no step, until
// the recording is cleared or another one starts (`removeShots` in `./storage.ts`); the tester is told so.

import { forgetExport } from "../export/export.ts";
import { load, save, serial } from "./storage.ts";

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Deletes the step at `index`; what it says when storage refuses is for the tester, in the popup or the side panel. */
export function deleteStep(index: number): Promise<void> {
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
      throw new Error(`L'étape n'a pas été supprimée : ${reasonOf(error)}`, { cause: error });
    }
    if (removed.shot === null) {
      return;
    }
    await chrome.storage.local.remove(removed.shot).catch((error: unknown) => {
      throw new Error(
        `L'étape est supprimée, mais sa capture reste dans le navigateur jusqu'à ce que l'enregistrement soit effacé : ${reasonOf(error)}`,
        { cause: error },
      );
    });
  });
}
