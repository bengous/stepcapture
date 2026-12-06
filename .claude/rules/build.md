---
paths:
  - "scripts/build.ts"
  - "scripts/worker-file.ts"
  - "scripts/install-brave.ts"
  - "src/manifest.ts"
  - "src/commands.ts"
  - "src/zod.ts"
  - "package.json"
  - "e2e/worker-update.e2e.ts"
---

# Build, manifest and dependencies

- The build derives the service worker's file name and the fourth part of the manifest `version` from the worker's code (`scripts/worker-file.ts`). A browser registers a worker again only when the version differs from the one it registered, and keeps its code when the script URL is the same: an extension replaced in its folder would run its old worker under an unchanged file name, and none under a new name with an unchanged version. `e2e/worker-update.e2e.ts` holds both.
- zod compiles its parsers with `new Function` unless `z.config({ jitless: true })` ran first (`src/zod.ts`); it reaches its constructor through an alias `FORBIDDEN` cannot see, so only the end-to-end check that the service worker logs no CSP refusal proves it. A new runtime dependency is checked the same way, and must pass `FORBIDDEN`.
- A runtime dependency goes in `dependencies`, a tool in `devDependencies`: the Brave installer builds with the first only (`bun install --production`).
- The content script is one classic script (`iife`): a manifest content script cannot import, and a module it loaded from the extension would have to be web-accessible, which lets any page detect the extension.
- Chromium leaves some suggested keys unassigned with no error (`Alt+Shift+C`, `Alt+Shift+X`, `Alt+Shift+P` on a fresh profile): check a new command's key with `chrome.commands.getAll()` in a launched profile.
