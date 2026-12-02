// The asking side of `messages.ts`, apart from it: the recorder runs in every frame of every page and stays free of
// the schemas only the service worker needs.
import type { Answer, Replies, RequestOf, RequestType } from "./messages.ts";

/** Asks the service worker and gives its reply, or throws the error it answered with. */
export async function ask<K extends RequestType>(message: RequestOf<K>): Promise<Replies[K]> {
  const reply = await chrome.runtime.sendMessage<RequestOf<K>, Answer<K>>(message);
  if (!reply.ok) {
    throw new Error(reply.error);
  }
  return reply.result;
}
