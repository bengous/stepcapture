import { PICK_COMMAND } from "./messages.ts";

export const manifest = {
  manifest_version: 3,
  name: "Stepcapture",
  version: "0.3.2",
  // Fixes the extension ID to dfbdjffmipjbpnkljiabijmhmclgmdjn wherever the directory lives.
  key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA28Hd2ml2atGUC36Z4jcJ9KDjPOv9nt0Mfoqj/kIyBjmhejByaX39zQGvuOCy3VWLD5+9//pnM2RkPl6OIRsK+xrGlIZYzKmfNp7ZFux93lM+bNoyN58gFaSAN3+Jr3xk+EQoOWHWY8nQh14fDMhBrB+IkzLk99eCtemWVbUxwxcIo7dmQ9Zv6wJep9odxz8sxq7WimDZVbARvbiZzPFMz1aR/rpktY+PAgsRK0mGCK+hXaoUoBdaGvKM2LqRZkUGss8i6Wesa9Z01eNCX2XWLpKi1vsRuW6eM5iSdeAUYrRpHp1H8s1koMhuHe3uytDil3J8oNom0R1l5dE0Er2h0wIDAQAB",
  minimum_chrome_version: "126",
  description:
    "Record a manual browser test as steps an agent can read: element, XPath candidates, DOM around it, screenshot.",
  permissions: ["storage", "unlimitedStorage", "tabs", "downloads"],
  host_permissions: ["<all_urls>"],
  background: { service_worker: "background.js", type: "module" },
  content_scripts: [
    {
      matches: ["<all_urls>"],
      js: ["content.js"],
      all_frames: true,
      run_at: "document_start",
    },
  ],
  action: { default_popup: "popup.html", default_title: "Stepcapture" },
  commands: {
    _execute_action: {
      suggested_key: { default: "Alt+Shift+S" },
    },
    [PICK_COMMAND]: {
      suggested_key: { default: "Alt+Shift+E" },
      description: "Point at an element and write the expected result",
    },
  },
  content_security_policy: {
    extension_pages:
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'",
  },
} satisfies chrome.runtime.ManifestV3;
