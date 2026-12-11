// A Bun macro (imported `with { type: "macro" }`): it runs when the bundler, or Bun's test runner, reads the module
// that imports it, and leaves there, as a literal, the data URL of each font file of `fonts/`. The service worker
// writes the report with no request, not even to the extension's own files: the fonts the report carries must be in
// its code.
import { readdirSync, readFileSync } from "node:fs";

/** Each `.woff2` file of `fonts/` by its name, as a data URL. */
export function fontDataUrls() {
  const folder = new URL("fonts/", import.meta.url);
  return Object.fromEntries(
    readdirSync(folder)
      .filter((file) => file.endsWith(".woff2"))
      .map((file) => [
        file,
        `data:font/woff2;base64,${readFileSync(new URL(file, folder)).toString("base64")}`,
      ]),
  );
}
