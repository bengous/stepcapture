import { COPY_COMMAND, PICK_COMMAND } from "./commands.ts";

const VERSION = "0.21.10";

/** What the build derives from the service worker's code (`scripts/worker-file.ts`). */
export interface WorkerBuild {
  readonly file: string;
  /** The fourth part of the manifest version, which a browser limits to 65535. */
  readonly number: number;
}

export function manifestFor(worker: WorkerBuild): chrome.runtime.ManifestV3 {
  return {
    manifest_version: 3,
    name: "Stepcapture",
    version: `${VERSION}.${String(worker.number)}`,
    version_name: VERSION,
    // Fixes the extension ID to dfbdjffmipjbpnkljiabijmhmclgmdjn wherever the directory lives.
    key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA28Hd2ml2atGUC36Z4jcJ9KDjPOv9nt0Mfoqj/kIyBjmhejByaX39zQGvuOCy3VWLD5+9//pnM2RkPl6OIRsK+xrGlIZYzKmfNp7ZFux93lM+bNoyN58gFaSAN3+Jr3xk+EQoOWHWY8nQh14fDMhBrB+IkzLk99eCtemWVbUxwxcIo7dmQ9Zv6wJep9odxz8sxq7WimDZVbARvbiZzPFMz1aR/rpktY+PAgsRK0mGCK+hXaoUoBdaGvKM2LqRZkUGss8i6Wesa9Z01eNCX2XWLpKi1vsRuW6eM5iSdeAUYrRpHp1H8s1koMhuHe3uytDil3J8oNom0R1l5dE0Er2h0wIDAQAB",
    minimum_chrome_version: "126",
    description:
      "Record a manual browser test as steps an agent can read: element, XPath candidates, DOM around it, screenshot.",
    // `sidePanel`: the recording in Chrome's side panel (`popup.html?surface=panel`), which stays open while the tester works.
    permissions: ["storage", "unlimitedStorage", "tabs", "downloads", "sidePanel"],
    host_permissions: ["<all_urls>"],
    background: { service_worker: worker.file, type: "module" },
    content_scripts: [
      {
        matches: ["<all_urls>"],
        js: ["content.js"],
        all_frames: true,
        // A frame with no address of its own (about:blank, srcdoc), where an editor's frame types, is matched by the
        // page that made it.
        match_origin_as_fallback: true,
        run_at: "document_start",
      },
    ],
    action: { default_popup: "popup.html", default_title: "Stepcapture" },
    // The toolbar icon opens the popup or the side panel, as the settings choose (`src/worker/surface.ts`).
    side_panel: { default_path: "popup.html?surface=panel" },
    options_page: "options.html",
    commands: {
      _execute_action: {
        suggested_key: { default: "Alt+Shift+S" },
      },
      [PICK_COMMAND]: {
        suggested_key: { default: "Alt+Shift+E" },
        description: "Point at an element and write the expected result",
      },
      [COPY_COMMAND]: {
        suggested_key: { default: "Alt+Shift+F" },
        description: "Point at an element and copy its card for a conversation",
      },
    },
    content_security_policy: {
      extension_pages:
        "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'",
    },
  };
}
