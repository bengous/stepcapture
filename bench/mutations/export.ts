// The protections of what a popup says of an export while its zip builds: `bun run bench mutate bench/mutations/export.ts`.
// The headless flow holds the export at its second screenshot and opens the popup again once it is held (`holdExport` in
// `e2e/export.e2e.ts`), so each must turn the export check red however fast or loaded the machine is.
import type { Mutation } from "../mutation.ts";

export const mutations: readonly Mutation[] = [
  {
    // Red already at the first export, on "a cancelled save is reported cancelled": every export goes through that state.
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
