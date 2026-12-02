// Serves the local application the checks record, for a check by hand in a real browser, until stopped.
// Usage: bun run demo-app
import { startApp } from "./kit.ts";

const { origin } = startApp();
console.log(`${origin}/form`);
