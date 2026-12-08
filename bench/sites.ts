// Third-party pages the verifiers recorded on again and again, and that the cloud session reaches (the hosts the
// `verify-stepcapture` skill lists). They change without notice, carry ads and generated ids: `compare` reads them
// against main recorded the same minute, never against a stored export.
import type { Page } from "playwright";

import { type Scenario, typeIn } from "./scenario.ts";

/** Shows `value` again as another library might: decomposed (NFD), in capitals without accents, in a title (#50). */
async function echo(page: Page, value: string): Promise<void> {
  await page.evaluate((shown) => {
    const decomposed = shown.normalize("NFD");
    const box = document.createElement("p");
    box.id = "bench-echo";
    box.style.cssText =
      "position:fixed;top:60px;right:20px;z-index:99999;background:#fff;color:#000;padding:6px;font:16px sans-serif";
    box.textContent = `Vu : ${decomposed} / ${decomposed.replaceAll(/\p{M}/gu, "").toUpperCase()}`;
    box.title = `Merci ${decomposed}`;
    document.body.append(box);
  }, value);
  await page.locator("#bench-echo").click();
}

export const siteScenarios: readonly Scenario[] = [
  {
    id: "demoqa-form",
    where: "site",
    start: "https://demoqa.com/automation-practice-form",
    catches:
      "A long form: accented values repeated in NFD and capitals, react-select by mouse and keyboard, the modal.",
    secrets: ["Hélène-Marié", "Dupré-Noël", "Chemin des Crêtes 12", "0791234567", "hd@example.org"],
    run: async ({ page, settled }) => {
      await typeIn(page.locator("#firstName"), "Hélène-Marié");
      await typeIn(page.locator("#lastName"), "Dupré-Noël");
      await typeIn(page.locator("#userEmail"), "hd@example.org");
      await page.locator("label[for=gender-radio-2]").click();
      await typeIn(page.locator("#userNumber"), "0791234567");
      await typeIn(page.locator("#currentAddress"), "Chemin des Crêtes 12");
      await settled();
      await page.locator("#state").click();
      await page.getByText("Rajasthan", { exact: true }).click();
      await settled();
      await page.locator("#city input").focus();
      await page.keyboard.press("ArrowDown");
      await Bun.sleep(400);
      await page.keyboard.press("Enter");
      await settled();
      await echo(page, "Hélène-Marié Dupré-Noël Chemin des Crêtes 12");
      await settled();
      await page.locator("#submit").click({ force: true });
      await settled();
      await page.locator(".modal-content td").first().click();
    },
  },
  {
    id: "mui-select",
    where: "site",
    start: "https://mui.com/material-ui/react-select/",
    catches:
      "MUI Select chosen with the mouse then with the keyboard (#43), data-value attributes (#45).",
    secrets: ["Twenty"],
    run: async ({ page, settled }) => {
      const box = page.locator("#demo-simple-select");
      await box.scrollIntoViewIfNeeded();
      await box.click();
      await page.locator("li[role=option]", { hasText: "Twenty" }).click();
      await settled();
      await box.focus();
      for (const key of ["Enter", "ArrowDown", "Enter"]) {
        await page.keyboard.press(key);
        await Bun.sleep(400);
      }
    },
  },
  {
    id: "mui-country",
    where: "site",
    start: "https://mui.com/material-ui/react-autocomplete/",
    catches:
      "MUI country autocomplete: the flag image's address named the country (#44), an accented echo.",
    secrets: ["Åland", /flagcdn\.com\/w20\/ax/u],
    run: async ({ page, settled }) => {
      const field = page.locator("#country-select-demo");
      await field.scrollIntoViewIfNeeded();
      await field.click();
      await field.pressSequentially("Åland", { delay: 60 });
      await Bun.sleep(800);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await settled();
      await echo(page, "Åland Islands");
    },
  },
  {
    id: "mui-grouped",
    where: "site",
    start: "https://mui.com/material-ui/react-autocomplete/",
    catches:
      "MUI autocomplete grouped by first letter: the group's heading scoped the chosen option's XPath and stood in " +
      "its DOM block (#46).",
    secrets: ["Amadeus", /normalize-space\(\), 'A'\)/u, />A<\/div><ul/u],
    run: async ({ page, settled }) => {
      const field = page.getByLabel("With categories").first();
      await field.scrollIntoViewIfNeeded();
      await field.click();
      await Bun.sleep(800);
      await page.getByRole("option", { name: "Amadeus", exact: true }).click();
      await settled();
      await field.click();
      await settled();
    },
  },
  {
    id: "angular-select",
    where: "site",
    start: "https://material.angular.dev/components/select/overview",
    catches: "Angular Material select, by mouse then keyboard; its panel sits in an overlay.",
    secrets: [],
    run: async ({ page, settled }) => {
      const select = page.locator("mat-select").first();
      await select.scrollIntoViewIfNeeded();
      await select.click();
      await page.locator("mat-option").nth(1).click();
      await settled();
      await select.focus();
      await page.keyboard.press("Space");
      await Bun.sleep(400);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
    },
  },
  {
    id: "angular-chips",
    where: "site",
    start: "https://material.angular.dev/components/chips/overview",
    catches: "Angular Material chips typed then Enter: the chip beside the field (#32).",
    secrets: ["Pamplemousse"],
    run: async ({ page, settled }) => {
      const field = page.locator("example-viewer input").first();
      await field.scrollIntoViewIfNeeded();
      await typeIn(field, "Pamplemousse");
      await page.keyboard.press("Enter");
      await settled();
      await page.locator("h3").nth(2).click();
    },
  },
  {
    id: "prosemirror",
    where: "site",
    start: "https://prosemirror.net/",
    catches: "A ProseMirror editor typed in, then a heading clicked.",
    secrets: ["Phrase secrète Valais-42"],
    run: async ({ page }) => {
      const editor = page.locator(".ProseMirror").first();
      await editor.scrollIntoViewIfNeeded();
      await editor.click();
      await page.keyboard.press("Control+End");
      await page.keyboard.type(" Phrase secrète Valais-42 ajoutée.", { delay: 20 });
      await page.locator("h1, h2").first().click();
    },
  },
  {
    id: "lexical",
    where: "site",
    start: "https://playground.lexical.dev/",
    catches:
      "The Lexical playground: a line typed, its debug view and an accented echo (#43, #50).",
    secrets: ["Été-Crème-Brûlée-7781"],
    run: async ({ page, settled }) => {
      const editor = page.locator("div.ContentEditable__root").first();
      await editor.waitFor({ timeout: 30_000 });
      await editor.locator("p").last().click();
      await page.keyboard.press("Control+End");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Été-Crème-Brûlée-7781", { delay: 15 });
      await settled();
      await echo(page, "Été-Crème-Brûlée-7781");
    },
  },
  {
    id: "the-internet",
    where: "site",
    start: "https://the-internet.herokuapp.com/login",
    catches: "A sign-in, then the page after it.",
    secrets: ["bench-user-4471", "bench-secret-9912"],
    run: async ({ page, act }) => {
      await typeIn(page.locator("#username"), "bench-user-4471");
      await typeIn(page.locator("#password"), "bench-secret-9912");
      await act("submit", page.locator("button[type=submit]"));
    },
  },
  {
    id: "demoqa-frame",
    where: "site",
    start: "https://demoqa.com/frames",
    catches:
      "A chip typed in a frame of the page's origin, added to demoqa's frame by script (#38).",
    secrets: ["Fraise-Cadre-44"],
    run: async ({ page, settled }) => {
      const frame = page.frameLocator("#frame1");
      await frame.locator("#sampleHeading").waitFor();
      await page.locator("#frame1").scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        const inner = document.querySelector<HTMLIFrameElement>("#frame1")?.contentDocument;
        const box = inner?.createElement("div");
        if (inner === undefined || inner === null || box === undefined) {
          return;
        }
        box.innerHTML =
          '<input id="tag" style="font-size:20px"> <span id="tags" style="font-size:20px"></span>';
        inner.body.prepend(box);
        inner.querySelector("#tag")?.addEventListener("keydown", (event) => {
          const field = event.target as HTMLInputElement;
          if ((event as KeyboardEvent).key === "Enter" && field.value !== "") {
            event.preventDefault();
            const chip = inner.createElement("b");
            chip.textContent = field.value;
            inner.querySelector("#tags")?.append(chip);
            field.value = "";
          }
        });
      });
      await typeIn(frame.locator("#tag"), "Fraise-Cadre-44");
      await page.keyboard.press("Enter");
      await settled();
      await page.locator("h1").first().click();
    },
  },
  {
    id: "demoqa-webtables",
    where: "site",
    start: "https://demoqa.com/webtables",
    catches:
      "A row added with typed values, then its edit and delete icons clicked (#39: `click path`).",
    secrets: ["Bramblewick", "Quenford"],
    run: async ({ page, act, settled }) => {
      await page.locator("#addNewRecordButton").click();
      await typeIn(page.locator("#firstName"), "Bramblewick");
      await typeIn(page.locator("#lastName"), "Quenford");
      await typeIn(page.locator("#userEmail"), "bq@example.org");
      await typeIn(page.locator("#age"), "47");
      await typeIn(page.locator("#salary"), "5100");
      await typeIn(page.locator("#department"), "Archives");
      await page.locator("#submit").click();
      await settled();
      await act("edit-row", page.locator("[id^=edit-record-4] svg path"));
      await page.keyboard.press("Escape");
      await act("delete-row", page.locator("[id^=delete-record-4] svg path"));
    },
  },
  {
    id: "mui-bars",
    where: "site",
    start: "https://mui.com/x/react-charts/bars/",
    catches: "Bars of a MUI X chart clicked: each must stay a click on its bar (#56, first round).",
    secrets: [],
    run: async ({ page, act }) => {
      const bars = page.locator(".MuiBarChart-element");
      await bars.first().scrollIntoViewIfNeeded();
      await act("bar-4", bars.nth(3));
      await act("bar-6", bars.nth(5));
    },
  },
];
