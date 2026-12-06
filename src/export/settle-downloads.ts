// Settles the followed downloads, the export and the card files, when the browser says one of them ended. A save
// dialog may have held it while the service worker was stopped: the event wakes the worker, which is why the
// listener is added as the worker starts.
import { settleCards } from "../card/card-files.ts";
import { exportState } from "./export.ts";

function settleDownloads(): void {
  Promise.all([exportState(), settleCards()]).catch((error: unknown) => {
    console.warn("stepcapture:", error);
  });
}

chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state !== undefined) {
    settleDownloads();
  }
});
chrome.runtime.onStartup.addListener(settleDownloads);
