// The asking side of `messages.ts`, apart from it: the recorder runs in every frame of every page and stays free of
// the schemas only the service worker needs.
import type { Answer, Replies, RequestOf, RequestType } from "./messages.ts";

/** The service worker gave no answer: the message did not reach it, or nothing came back in time. */
export class NoAnswerError extends Error {}

/**
 * Asks the service worker and gives its reply, or throws the error it answered with. With `waitMs`, an answer that
 * has not come by then is a `NoAnswerError`, as is a message that could not be delivered.
 */
export async function ask<K extends RequestType>(
  message: RequestOf<K>,
  { waitMs }: { readonly waitMs?: number } = {},
): Promise<Replies[K]> {
  let reply: Answer<K> | undefined;
  try {
    const sending = chrome.runtime.sendMessage<RequestOf<K>, Answer<K> | undefined>(message);
    reply =
      waitMs === undefined
        ? await sending
        : await Promise.race([
            sending,
            new Promise<undefined>((resolve) => {
              setTimeout(resolve, waitMs);
            }),
          ]);
  } catch (error) {
    throw new NoAnswerError(error instanceof Error ? error.message : String(error));
  }
  if (reply === undefined) {
    throw new NoAnswerError(`No answer to ${message.type}.`);
  }
  if (!reply.ok) {
    throw new Error(reply.error);
  }
  return reply.result;
}
