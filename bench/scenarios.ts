// Every bench scenario, the trap pages' first, and how a command line names a set of them.
import type { Scenario } from "./scenario.ts";
import { siteScenarios } from "./sites.ts";
import { trapScenarios } from "./traps/index.ts";

export const scenarios: readonly Scenario[] = [...trapScenarios, ...siteScenarios];

/**
 * The scenarios `only` names: `traps`, `sites`, `all`, or ids separated by commas (`echo,options,mui-select`).
 * Throws on an id that names none, with the list.
 */
export function chosen(only: string): readonly Scenario[] {
  if (only === "all") {
    return scenarios;
  }
  if (only === "traps") {
    return trapScenarios;
  }
  if (only === "sites") {
    return siteScenarios;
  }
  const ids = only.split(",").filter((id) => id !== "");
  const unknown = ids.filter((id) => !scenarios.some((one) => one.id === id));
  if (unknown.length > 0) {
    throw new Error(
      `No scenario ${unknown.join(", ")}. Known: ${scenarios.map(({ id }) => id).join(", ")}.`,
    );
  }
  return scenarios.filter(({ id }) => ids.includes(id));
}
