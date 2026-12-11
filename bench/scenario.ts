// What a bench scenario is: a page, the gestures a tester makes there, and what the export must not show when values
// are masked. A trap page (`bench/traps/`) is served on the loopback and gives the same recording every run; a
// third-party site (`bench/sites.ts`) is the page as its owners serve it today.
import type { Locator } from "playwright";

import type { SiteTools } from "../e2e/site.ts";

/** A value the page must not show in a masked export, written as typed or chosen, or a pattern for its forms. */
export type Secret = string | RegExp;

export interface BenchTools extends SiteTools {
  /**
   * Tags `target` with `label`, acts on it (a click unless `how` says otherwise), waits for the steps the action
   * makes and evaluates each new step's XPath candidates on the live page: `xpaths.txt` in the run's folder says
   * whether the first one finds the element acted on, the way a replay would reach it (its centre).
   */
  readonly act: (
    label: string,
    target: Locator,
    how?: (target: Locator) => Promise<void>,
  ) => Promise<void>;
}

export interface Scenario {
  /** Short, unique, used on the command line: `bun run bench compare --only echo,options`. */
  readonly id: string;
  readonly where: "trap" | "site";
  /** A trap's path on the bench's server, or a site's address. */
  readonly start: string;
  /** What the scenario catches, in one sentence, with the PR or issue that found it. */
  readonly catches: string;
  /** The e2e check that already holds part of it, if any: the bench does not replace it. */
  readonly alsoIn?: string;
  /** Must not appear in steps.md, steps.json, the popup's lines or a card when values are masked. */
  readonly secrets: readonly Secret[];
  /**
   * May appear when masked: a limit `docs/masking.md` or `docs/limits.md` declares, with its reason. A trap's `leaks` check ignores these;
   * `compare` still says when the branch shows one that main did not.
   */
  readonly known?: readonly { readonly secret: Secret; readonly why: string }[];
  /** Must still appear when masked: what the mask has no reason to hide, so that hiding it is over-masking. */
  readonly visible?: readonly string[];
  /** The fewest steps a whole recording holds: fewer means the recorder stopped on the way (#49). */
  readonly minSteps?: number;
  readonly run: (tools: BenchTools) => Promise<void>;
}

/** Types `text` in `target` as a tester does, one key at a time. */
export async function typeIn(target: Locator, text: string, delay = 15): Promise<void> {
  await target.click();
  await target.page().keyboard.type(text, { delay });
}

/** Inserts `text` at once, as a paste or an input method does: for scripts a keyboard cannot type key by key. */
export async function insertIn(target: Locator, text: string): Promise<void> {
  await target.click();
  await target.page().keyboard.insertText(text);
}
