// The recorded tab as the service worker follows it: the step its page opens with, and whether it is still there.
import type { NavigationDraft, Session } from "../export/session.ts";
import { load, save, serial } from "./storage.ts";

/** The step of a page the recorded tab shows, as it opens or as recording starts on it. */
export function navigation(tab: Pick<chrome.tabs.Tab, "url" | "title">): NavigationDraft {
  return {
    kind: "navigate",
    url: tab.url ?? "",
    title: tab.title ?? "",
    frameUrl: null,
    target: null,
    note: "",
  };
}

export function tabExists(tabId: number): Promise<boolean> {
  return chrome.tabs.get(tabId).then(
    () => true,
    () => false,
  );
}

/** The recording, ended first when its tab is gone: nothing reaches it then, and a tab id does not outlive the browser. */
export async function endIfTabGone(): Promise<Session | null> {
  const read = await load();
  // An export holds `serial` while its zip builds, and a popup opened meanwhile must still show the recording.
  if (read === null || !read.recording) {
    return read;
  }
  return serial(async () => {
    const session = await load();
    if (session === null || !session.recording || (await tabExists(session.tabId))) {
      return session;
    }
    const ended: Session = { ...session, recording: false, endedAt: new Date().toISOString() };
    await save(ended);
    return ended;
  });
}
