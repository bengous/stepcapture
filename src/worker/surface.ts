// What the toolbar icon opens, as the settings choose where the recording shows: Chrome's side panel, or the popup
// (with the widget too, which appears in the page once a recording starts). The manifest names both; the icon opens the
// side panel only once its popup is taken off. Set as the service worker starts, and as the settings change.
import { DEFAULT_SETTINGS } from "../settings/defaults.ts";
import type { Surface } from "../settings/defaults.ts";
import { loadSettings } from "../settings/settings.ts";

const POPUP_PAGE = "popup.html";

async function applySurface(surface: Surface): Promise<void> {
  const panel = surface === "panel";
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: panel });
  await chrome.action.setPopup({ popup: panel ? "" : POPUP_PAGE });
}

/** Applies the surface the settings hold, the default one when they do not read. */
function applySettingsSurface(): void {
  loadSettings()
    .then(
      (settings) => settings.surface,
      () => DEFAULT_SETTINGS.surface,
    )
    .then(applySurface)
    .catch((error: unknown) => {
      console.warn("stepcapture: the toolbar icon could not be set:", error);
    });
}

applySettingsSurface();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && "settings" in changes) {
    applySettingsSurface();
  }
});
