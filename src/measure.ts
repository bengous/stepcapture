// Asks the frames of a tab where they show values, at the moment the tab is captured. One message reaches every
// frame: the top frame answers it, with the fields of the frames of its origin; each frame of another origin, which
// its parent cannot read, sends its own report (`fields`), awaited as long as a frame element named has none.
import { framesNamed } from "./covers.ts";
import type { Measured } from "./covers.ts";
import { FieldsReportSchema } from "./messages.ts";
import type { FieldsReport, PageMessage } from "./messages.ts";

// A recorder answers within milliseconds; one whose page is busy is not waited for longer than this.
const TOP_WAIT_MS = 1000;
const OTHERS_WAIT_MS = 500;

interface Round {
  readonly tabId: number;
  readonly others: FieldsReport[];
  heard: () => void;
}

const rounds = new Map<string, Round>();

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** A frame of another origin answered round `round`; nothing is answered back. */
export function heardFields(
  round: string,
  report: FieldsReport,
  sender: chrome.runtime.MessageSender,
): null {
  const waiting = rounds.get(round);
  if (waiting !== undefined && sender.tab?.id === waiting.tabId && sender.frameId !== 0) {
    waiting.others.push(report);
    waiting.heard();
  }
  return null;
}

/**
 * Where the frames of the tab show values now; `top` is `null` when the top frame did not answer. `sent` names the
 * fields sent with the step being captured, whose top frame says which the capture cannot show.
 */
export async function measure(
  tabId: number,
  sent?: (PageMessage & { type: "fields" })["sent"],
): Promise<Measured> {
  const id = crypto.randomUUID();
  const round: Round = { tabId, others: [], heard: () => {} };
  rounds.set(id, round);
  try {
    const message: PageMessage = {
      type: "fields",
      round: id,
      ...(sent === undefined ? {} : { sent }),
    };
    const answer: unknown = await Promise.race([
      chrome.tabs.sendMessage<PageMessage, unknown>(tabId, message).catch(() => null),
      sleep(TOP_WAIT_MS),
    ]);
    const parsed = FieldsReportSchema.safeParse(answer);
    const top = parsed.success ? parsed.data : null;
    const until = Date.now() + OTHERS_WAIT_MS;
    while (framesNamed({ top, others: round.others }) > round.others.length && Date.now() < until) {
      await new Promise<void>((resolve) => {
        round.heard = resolve;
        setTimeout(resolve, until - Date.now());
      });
    }
    return { top, others: [...round.others] };
  } finally {
    rounds.delete(id);
  }
}
