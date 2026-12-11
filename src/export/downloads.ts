// The downloads Stepcapture starts, followed until the browser says where each one landed or why it did not. A
// browser set to ask where to save each file (`PromptForDownloadLocation`) holds a download on its dialog for as long
// as the tester leaves it open, longer than the service worker lives: what is followed is kept in storage, and the
// browser's download events wake the worker to settle it.
import { z } from "../zod.ts";

const ArrivalSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("saving") }),
  /** `path` is the file as written, which the tester may have chosen in a save dialog. */
  z.object({ state: z.literal("complete"), path: z.string() }),
  /** `error` is the browser's interrupt reason, `USER_CANCELED` for a dialog cancelled. */
  z.object({ state: z.literal("interrupted"), error: z.string() }),
]);
type Arrival = z.infer<typeof ArrivalSchema>;

/** One download: `file` is the path asked for under Downloads. */
export const FollowedSchema = z.object({ id: z.int(), file: z.string(), arrival: ArrivalSchema });
export type Followed = z.infer<typeof FollowedSchema>;

/** Gone from the browser's download list (the tester cleared it) before Stepcapture saw it end. */
const NOT_LISTED = "NOT_LISTED";

let turn: Promise<unknown> = Promise.resolve();

/** Runs the reads and writes of followed downloads one after another: download events arrive in bursts. */
export function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const run = turn.then(task);
  turn = run.catch(() => {
    // The caller of `inTurn` reads the failure: the turn only waits for it to end.
  });
  return run;
}

/** Starts a download into Downloads, without asking unless the browser is set to ask for every download. */
export async function startDownload(file: string, url: string): Promise<Followed> {
  const id = await chrome.downloads.download({
    url,
    filename: file,
    saveAs: false,
    conflictAction: "overwrite",
  });
  return { id, file, arrival: { state: "saving" } };
}

function arrivalOf(item: chrome.downloads.DownloadItem | undefined): Arrival {
  if (item === undefined) {
    return { state: "interrupted", error: NOT_LISTED };
  }
  switch (item.state) {
    case "complete":
      return { state: "complete", path: item.filename };
    case "interrupted":
      return { state: "interrupted", error: item.error ?? "UNKNOWN" };
    default:
      return { state: "saving" };
  }
}

/** The download as the browser now has it; one already settled is kept as it was. */
export async function settled<T extends Followed>(followed: T): Promise<T> {
  if (followed.arrival.state !== "saving") {
    return followed;
  }
  const [item] = await chrome.downloads.search({ id: followed.id });
  return { ...followed, arrival: arrivalOf(item) };
}

export function isSaving({ arrival }: Followed): boolean {
  return arrival.state === "saving";
}
