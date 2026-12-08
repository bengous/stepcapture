// Every trap page and its scenario. A new leak found by hand becomes a page here (or a case on one), with the
// values it must hide as `secrets`: from then on `bun run bench leaks` and `compare` look for it on every change.
import type { Scenario } from "../scenario.ts";
import * as drawn from "./drawn.ts";
import * as echo from "./echo.ts";
import * as frames from "./frames.ts";
import * as icons from "./icons.ts";
import * as long from "./long.ts";
import * as options from "./options.ts";
import * as shadow from "./shadow.ts";
import type { TrapPage } from "./style.ts";
import * as transitions from "./transitions.ts";
import * as unicode from "./unicode.ts";

const modules = [echo, unicode, options, shadow, frames, transitions, drawn, icons, long];

export const pages: ReadonlyMap<string, TrapPage> = new Map(
  modules.flatMap((module) => module.pages),
);

export const trapScenarios: readonly Scenario[] = modules.flatMap((module) => module.scenarios);
