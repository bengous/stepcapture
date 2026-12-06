// What the popup and the settings page ask as they open, with a bound. A page that asks before the service worker
// listens is refused ("Receiving end does not exist") and is asked again; past the bound the page says the extension
// does not answer. In Brave, after the extension changed on disk at browser start, no page reached the worker
// until the browser restarted (measured; reloading the page did not help), hence the advice to restart.
import { ask, NoAnswerError } from "../ask.ts";
import type { Replies, RequestOf, RequestType } from "../messages.ts";

const ATTEMPTS = 3;
const WAIT_MS = 1500;

export const NO_ANSWER =
  "L'extension ne répond pas. Réessayez ; si rien ne change, fermez puis rouvrez le navigateur.";

/** The answer to a request that changes nothing, asked again while the worker does not answer. */
export async function askAtLoad<K extends RequestType>(message: RequestOf<K>): Promise<Replies[K]> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await ask(message, { waitMs: WAIT_MS });
    } catch (error) {
      if (!(error instanceof NoAnswerError) || attempt >= ATTEMPTS) {
        throw error;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 300);
      });
    }
  }
}
