// The protections of what a popup says of an export while its zip builds: `bun run bench mutate bench/mutations/export.ts`.
// The headless flow holds the export at its second screenshot (`holdExport` in `e2e/export.e2e.ts`), so each must turn
// its check red however fast the machine builds the zip.
import type { Mutation } from "../mutate.ts";

export const mutations: readonly Mutation[] = [
  {
    name: "a popup opened while the zip builds told nothing of it, as if no export were running",
    file: "src/export/export.ts",
    from: "      if (building) {\n        return followed;\n      }\n",
    to: "",
    checks: ["e2e:export"],
  },
  {
    name: "the screenshots read for the zip not counted for the popup",
    file: "src/export/export.ts",
    from: "await inTurn(() => store(progress));",
    to: "",
    checks: ["e2e:export"],
  },
];
