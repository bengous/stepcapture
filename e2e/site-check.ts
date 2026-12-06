// Recordings on third-party pages, as a check and as the worked example of `record` (`e2e/site.ts`): the sign-in
// page of the-internet.herokuapp.com, values masked, with a made-up user name and password so that the page itself
// never shows them; then saucedemo's shop, signed in with its demo password, which is known to have leaked. It says whether a session reaches a third-party page with the extension loaded, records there
// and gets its export; what is checked is what the extension wrote, which a change of the page leaves standing.
// The screenshots are counted, not read: `e2e/shot-mask.e2e.ts` reads where the values are covered, on the kit's pages.
// Not part of `bun run check`: it needs the network, and the page belongs to others.
// Usage: bun run verify:site [folder for the export, kept; a temporary one otherwise, removed]
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { z } from "zod";

import { record } from "./site.ts";

/** An exported `steps.json` as far as this check reads it. */
const ExportSchema = z.object({
  maskValues: z.boolean(),
  steps: z.array(
    z.object({
      kind: z.string(),
      shot: z.string().nullable(),
      target: z.object({ description: z.object({ label: z.string() }) }).nullable(),
    }),
  ),
});

const USER = "site-check-user-4471";
const PASSWORD = "site-check-secret-9912";
const START = "https://the-internet.herokuapp.com/login";
const SHOP = "https://www.saucedemo.com/";

const asked = process.argv[2];
const out =
  asked === undefined ? await mkdtemp(join(tmpdir(), "stepcapture-site-")) : resolve(asked);
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

try {
  let card = "";
  await record({
    mask: true,
    out,
    startUrl: START,
    name: "Connexion",
    scenario: async ({ page, settled, copyCard }) => {
      await page.locator("#username").click();
      await page.keyboard.type(USER, { delay: 20 });
      await page.locator("#password").click();
      await page.keyboard.type(PASSWORD, { delay: 20 });
      await settled();
      card = await copyCard(page.locator("#username"), "username");
      await page.locator("button[type=submit]").click();
      await page.waitForLoadState("domcontentloaded");
    },
  });

  const markdown = await readFile(join(out, "steps.md"), "utf8");
  const json = await readFile(join(out, "steps.json"), "utf8");
  const session = ExportSchema.safeParse(JSON.parse(json));
  const steps = session.success ? session.data.steps : [];
  const kinds = steps.map(({ kind }) => kind).join(" ");
  check(
    "steps.json is a recording that says its values are masked",
    session.success && session.data.maskValues,
    json.slice(0, 300),
  );
  check(
    "the recording opens on the page, holds the two typed fields and the click",
    kinds.startsWith("navigate fill fill click"),
    kinds,
  );
  check(
    "the two fields are named by the page's labels",
    steps[1]?.target?.description.label === "Username" &&
      steps[2]?.target?.description.label === "Password",
    JSON.stringify([steps[1]?.target?.description, steps[2]?.target?.description]),
  );
  check(
    "neither typed value is in steps.md or steps.json",
    ![markdown, json].some((text) => text.includes(USER) || text.includes(PASSWORD)),
  );
  const images = (await readdir(out)).filter((name) => /\.(png|jpe?g)$/u.test(name));
  check(
    "every step has its screenshot",
    steps.length > 0 && steps.every(({ shot }) => shot !== null && images.includes(shot)),
    `${String(steps.length)} steps, images ${images.join(",")}`,
  );
  check(
    "the card of the user name field was copied, without the typed value",
    card.startsWith("## Element:") && !card.includes(USER),
    card.slice(0, 200),
  );
  check(
    "the popup listed each step",
    (await readFile(join(out, "popup-lines.txt"), "utf8")).split("\n").length >= steps.length - 1,
  );
  console.log(
    `\n${String(steps.length)} steps on ${START}${asked === undefined ? "" : `, the export in ${out}`}`,
  );

  // A sign-in with a password known to have leaked: Chromium's warning then takes the page's input unless the
  // test profile turns it off (`e2e/kit.ts`), and no click after it reaches the page or the recorder (issue #40).
  const shop = join(out, "saucedemo");
  let added = false;
  await record({
    mask: false,
    out: shop,
    startUrl: SHOP,
    name: "Panier",
    scenario: async ({ page, settled }) => {
      await page.locator("#user-name").click();
      await page.keyboard.type("standard_user", { delay: 20 });
      await page.locator("#password").click();
      await page.keyboard.type("secret_sauce", { delay: 20 });
      await page.locator("#login-button").click();
      await page.waitForURL(/inventory/u);
      await settled();
      await page.locator("#add-to-cart-sauce-labs-backpack").click();
      added = await page
        .locator("#remove-sauce-labs-backpack")
        .waitFor({ timeout: 5000 })
        .then(() => true)
        .catch(() => false);
    },
  });
  const shopSteps = ExportSchema.safeParse(
    JSON.parse(await readFile(join(shop, "steps.json"), "utf8")),
  );
  const shopKinds = (shopSteps.success ? shopSteps.data.steps : [])
    .map(({ kind }) => kind)
    .join(" ");
  check(
    "after signing in with a leaked demo password, the page and the recorder still hear a click",
    added && shopKinds === "navigate fill fill click navigate click",
    `button changed: ${String(added)}; ${shopKinds}`,
  );
} finally {
  if (asked === undefined) {
    await rm(out, { recursive: true, force: true });
  }
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
