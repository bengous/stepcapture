import { checks, recordingOf, until } from "./checks.ts";
// The card that asks an expected result on a page that works against it: what the tester types goes to the card and
// nowhere else (Tab, a page that takes the focus back, a page's own modal dialog), an event the page makes does
// nothing in it, an element the page redraws or removes is the one pointed at, the card follows a scroll, opens without
// closing the page's menu, and is cancelled by a navigation, a new pointing or the end of the recording; the step waits
// for the page to be drawn without it. On the kit's pages, in Playwright's Chromium with the unpacked extension.
// Usage: bun e2e/expect-card-page.e2e.ts (after bun run build).
import { expectCardOpen, heardByPage, launch, listenAsPage, popupDriver, startApp } from "./kit.ts";
import { partOf } from "./widget-kit.ts";

const { server, origin } = startApp();
const { context, worker, port } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const { check, finish } = checks();
const { session, stepCount } = recordingOf(worker);

const app = await context.newPage();
const cdp = await context.newCDPSession(app);
await app.goto(`${origin}/done`);
await app.bringToFront();
await popup.open();
await popup.start("Page qui résiste");
await until("the first step", async () => (await stepCount()) >= 1);
await listenAsPage(app);

const pointingShown = (): Promise<boolean> =>
  app.evaluate(() => document.querySelector("[data-stepcapture-notice]") !== null);
// The popup stays open after it starts the recording: its button is pressed there the first time.
let popupOpen = true;

/** Points at `selector` from the popup and waits for the card. */
async function pointAt(selector: string): Promise<boolean> {
  if (!popupOpen) {
    await popup.open();
  }
  popupOpen = false;
  await popup.click("#pick");
  await until("pointing", pointingShown);
  await app.locator(selector).click();
  return until(`the card on ${selector}`, () => expectCardOpen(app));
}

/**
 * Empties what the page heard, once the card pointing at `selector` is drawn and the mouse, still where it clicked, has
 * been moved there again: the card drawn under the mouse makes the browser tell the page the mouse left its element,
 * which it does at the frame that draws the card, however late that is. After an explicit move nothing is left to tell.
 */
async function heardOnceDrawn(selector: string): Promise<void> {
  await app.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
  const box = await app.locator(selector).boundingBox();
  await app.mouse.move(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  );
  await heardByPage(app);
}

/** Types `note` and Enter in the card, and returns the step it made, or `null`. */
async function answer(note: string): Promise<{ note: string; ok: boolean; step: unknown }> {
  const count = await stepCount();
  await app.keyboard.type(note);
  await app.keyboard.press("Enter");
  const ok = await until("the expected result", async () => (await stepCount()) > count);
  const step = (await session())?.steps[count];
  return { note: step?.note ?? "", ok, step };
}

const lastNote = async (): Promise<string> => (await session())?.steps.at(-1)?.note ?? "";

// Everything typed for the card reaches it, and the page hears none of it: keys, text, Tab and Shift+Tab, which go
// round the field, Annuler and Ajouter.
await pointAt(".toast");
await heardOnceDrawn(".toast");
await app.keyboard.type("Le message");
for (const key of ["Tab", "Tab", "Tab", "Tab", "Shift+Tab"]) {
  await app.keyboard.press(key);
}
await app.keyboard.type(" s'affiche");
const heard = await heardByPage(app);
const focus = await app.evaluate(() => document.activeElement?.tagName ?? "");
check(
  "the page hears nothing typed in the card, Tab included, and the focus stays in the card",
  heard.length === 0 && focus === "STEPCAPTURE-EXPECT",
  `${heard.join(", ")} · focus on ${focus}`,
);
await app.keyboard.press("Enter");
await until("the step", async () => (await lastNote()) !== "");
check("and it all makes the note", (await lastNote()) === "Le message s'affiche", await lastNote());

// Tab goes from the field to the card's own Annuler, whose Space cancels: no step.
const beforeTab = await stepCount();
await pointAt("header");
await app.keyboard.type("Annulé");
await app.keyboard.press("Tab");
await app.keyboard.press("Space");
const tabbedOpen = await until("the card closed", async () => !(await expectCardOpen(app)), 20);
await Bun.sleep(300);
check(
  "Tab goes from the field to the card's Annuler, whose Space cancels it and adds no step",
  tabbedOpen && (await stepCount()) === beforeTab,
  `closed ${String(tabbedOpen)} · ${String((await stepCount()) - beforeTab)} step(s)`,
);

// Enter while an input method composes a character confirms the character, not the card.
const composing = await stepCount();
await pointAt(".toast");
await app.keyboard.type("Message ");
await cdp.send("Input.imeSetComposition", { text: "か", selectionStart: 1, selectionEnd: 1 });
for (const type of ["keyDown", "keyUp"] as const) {
  await cdp.send("Input.dispatchKeyEvent", {
    type,
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 229,
  });
}
await Bun.sleep(300);
const stillOpen = (await expectCardOpen(app)) && (await stepCount()) === composing;
await cdp.send("Input.insertText", { text: "か" });
await app.keyboard.press("Enter");
await until("the step", async () => (await stepCount()) > composing);
check(
  "Enter while a character is composed leaves the card open; the next Enter adds the note with it",
  stillOpen && (await lastNote()) === "Message か",
  `${String(stillOpen)} · ${await lastNote()}`,
);

// An event the page dispatches at the card does nothing there: Esc, Enter, a click outside.
const beforeMade = await stepCount();
await pointAt("caption");
await app.keyboard.type("Rien");
await app.evaluate(() => {
  const host = document.querySelector("stepcapture-expect");
  for (const key of ["Escape", "Enter"]) {
    host?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, composed: true }));
  }
  host?.dispatchEvent(
    new MouseEvent("click", { clientX: 2, clientY: 2, bubbles: true, composed: true }),
  );
});
await Bun.sleep(300);
check(
  "an event the page makes neither closes the card nor adds the step",
  (await expectCardOpen(app)) && (await stepCount()) === beforeMade,
);
await app.keyboard.press("Escape");

// A page's own modal dialog makes the rest of the page inert: the card goes above it and takes the keyboard.
await app.evaluate(() => {
  const dialog = document.createElement("dialog");
  dialog.innerHTML = '<p id="saved">Dossier enregistré</p><button type="button">Fermer</button>';
  document.body.append(dialog);
  dialog.showModal();
});
check("on a page's modal dialog the card opens", await pointAt("#saved"));
const inDialog = await answer("La confirmation s'affiche");
check(
  "and takes what is typed",
  inDialog.ok && inDialog.note === "La confirmation s'affiche",
  inDialog.note,
);
await app.evaluate(() => {
  document.querySelector("dialog")?.remove();
});

// A page that takes the focus back again and again, to its own field.
await app.evaluate(() => {
  const field = document.createElement("input");
  field.id = "steal";
  document.body.prepend(field);
  const loop = setInterval(() => {
    field.focus();
  }, 60);
  const page = globalThis as unknown as { stopStealing: () => void; focused: number };
  page.focused = 0;
  field.addEventListener("focus", () => {
    page.focused += 1;
  });
  page.stopStealing = () => {
    clearInterval(loop);
  };
});
await pointAt(".toast");
// The card is a modal: the rest of the page is inert, and the page's `focus()` does not even reach its field.
await app.evaluate(() => {
  (globalThis as unknown as { focused: number }).focused = 0;
});
await Bun.sleep(300);
const focusedMeanwhile = await app.evaluate(
  () => (globalThis as unknown as { focused: number }).focused,
);
check(
  "a page that takes the focus back cannot even focus its field while the card is open",
  focusedMeanwhile === 0,
  `${String(focusedMeanwhile)} focus event(s) on the page's field`,
);
const stolen = await answer("Le message reste");
const inPageField = await app.evaluate(
  () => document.querySelector<HTMLInputElement>("#steal")?.value ?? "",
);
check(
  "a page that takes the focus back does not get what is typed for the card",
  stolen.ok && stolen.note === "Le message reste" && inPageField === "",
  `${stolen.note} · page field "${inPageField}"`,
);

// A menu the page shows as a popover, in a shadow root, which another modal dialog would close: it stays open, its
// item pointed at. The card is then no modal, and the page, still taking the focus back, is not inert.
await app.evaluate(() => {
  const host = document.createElement("div");
  host.id = "menu-host";
  const menu = document.createElement("div");
  menu.popover = "auto";
  menu.innerHTML = '<button type="button" id="item">Exporter en PDF</button>';
  host.attachShadow({ mode: "open" }).append(menu);
  document.body.append(host);
  menu.showPopover();
});
await pointAt("#item");
const menuOpen = await app.evaluate(
  () => document.querySelector("#menu-host")?.shadowRoot?.querySelector(":popover-open") !== null,
);
const inMenu = await answer("L'export est proposé");
check("the card leaves the page's open menu open", menuOpen);
check(
  "and takes what is typed, though the page takes the focus back",
  inMenu.ok && inMenu.note === "L'export est proposé",
  inMenu.note,
);
await app.evaluate(() => {
  (globalThis as unknown as { stopStealing: () => void }).stopStealing();
  document.querySelector("#menu-host")?.remove();
});

// A modal the page opens while the card is open (a session about to end, a newsletter) goes under the card.
await pointAt("caption");
await app.evaluate(() => {
  const dialog = document.createElement("dialog");
  dialog.innerHTML =
    '<input id="late" aria-label="Courriel" autofocus><button type="button">OK</button>';
  document.body.append(dialog);
  dialog.showModal();
});
const late = await answer("Le tableau des dossiers s'affiche");
const inLate = await app.evaluate(
  () => document.querySelector<HTMLInputElement>("#late")?.value ?? "",
);
check(
  "a modal the page opens while the card is open goes under it: what is typed is the card's",
  late.ok && late.note === "Le tableau des dossiers s'affiche" && inLate === "",
  `${late.note} · page dialog "${inLate}"`,
);
await app.evaluate(() => {
  document.querySelector("dialog")?.remove();
});

// A page that takes the card out: the next key says so, and no step is added.
const removed = await stepCount();
await pointAt(".toast");
await app.evaluate(() => {
  document.querySelector("stepcapture-expect")?.remove();
});
await app.keyboard.type("Perdu");
const said = await app.evaluate(
  () => document.querySelector("[data-stepcapture-notice]")?.textContent ?? "",
);
await Bun.sleep(300);
check(
  "a page that takes the card out: the next key says the expected result is not added, and none is",
  said.startsWith("La page a repris le clavier") && (await stepCount()) === removed,
  said,
);

// Once the card says it lost the keyboard it is closed: what the tester types next is the page's again.
const pageField = await app.evaluate(() => {
  const input = document.createElement("input");
  input.id = "after-lost";
  document.body.append(input);
  input.focus();
  return document.activeElement === input;
});
await heardByPage(app);
await app.keyboard.type("Dubois");
const heardAfterLost = await heardByPage(app);
const typedInPage = await app.evaluate(
  () => document.querySelector<HTMLInputElement>("#after-lost")?.value ?? "",
);
check(
  "and the card is closed: what is typed next is the page's, heard and in its field",
  pageField && typedInPage === "Dubois" && heardAfterLost.includes("keydown"),
  `${typedInPage} · ${heardAfterLost.join(", ")}`,
);
await app.evaluate(() => {
  document.querySelector("#after-lost")?.remove();
});

// A page that blurs the card: the next key takes the keyboard back, the page does not hear it, and its character is
// the note's. The browser tells the document that the card's field took the caret by a `selectionchange` sent later,
// which can come after the blur: sent here once blurred, as late as it can be.
await pointAt(".toast");
await app.evaluate(() => {
  (document.activeElement as HTMLElement | null)?.blur();
});
await heardByPage(app);
await app.evaluate(() => {
  document.dispatchEvent(new Event("selectionchange"));
});
await app.keyboard.type("secret");
// Raising the card again under a still mouse makes the page see the mouse leave its element: that is all it may hear.
const heardBlurred = (await heardByPage(app)).filter((type) => !/^(pointer|mouse)/u.test(type));
const blurred = await answer("");
check(
  "a page that blurs the card: a selectionchange sent after the blur is not heard",
  !heardBlurred.includes("selectionchange"),
  heardBlurred.join(", "),
);
check(
  "a page that blurs the card: the page hears none of the keys and the note is whole",
  blurred.ok && blurred.note === "secret" && heardBlurred.length === 0,
  `${blurred.note} · ${heardBlurred.join(", ")}`,
);

// A key event the page makes on its own element while the card is open is the page's: its listener hears it, and the
// card stays open with the keyboard.
await pointAt(".toast");
const ownKey = await app.evaluate(() => {
  const toast = document.querySelector<HTMLElement>(".toast");
  let got = false;
  toast?.addEventListener("keydown", () => {
    got = true;
  });
  toast?.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true, composed: true }));
  return got;
});
const ownKeyNote = await answer("Le message reste");
check(
  "a key event the page makes is heard by the page, and the card keeps the keyboard",
  ownKey && ownKeyNote.ok && ownKeyNote.note === "Le message reste",
  `${ownKey} · ${ownKeyNote.note}`,
);

// The page redraws the element while the tester writes: the step is the element as it was pointed at, framed.
await pointAt(".badge");
await app.evaluate(() => {
  const badge = document.querySelector(".badge");
  badge?.replaceWith(badge.cloneNode(true));
});
const redrawn = await answer("Le dossier est en attente");
const redrawnStep = redrawn.step as
  | {
      target: { description: { text: string }; state: { visible: boolean } };
      highlight: { seen: string } | null;
    }
  | undefined;
check(
  "an element the page redraws meanwhile is the visible element pointed at, framed on its screenshot",
  redrawnStep?.target.description.text === "En attente" &&
    redrawnStep.target.state.visible &&
    redrawnStep.highlight?.seen === "visible",
  JSON.stringify({ state: redrawnStep?.target.state, highlight: redrawnStep?.highlight?.seen }),
);

// The card follows the element as the page scrolls.
await app.evaluate(() => {
  document.body.style.minHeight = "3000px";
});
await pointAt("caption");
const atFirst = await partOf(cdp, "class", "expect-card");
await app.evaluate(() => {
  scrollBy(0, 120);
});
await Bun.sleep(300);
const scrolled = await partOf(cdp, "class", "expect-card");
check(
  "the card follows the element as the page scrolls",
  atFirst !== null && scrolled !== null && Math.abs(atFirst.y - scrolled.y - 120) <= 2,
  JSON.stringify({ before: atFirst?.y, after: scrolled?.y }),
);
await app.keyboard.press("Escape");
await app.evaluate(() => {
  scrollTo(0, 0);
});

// It is cancelled, and adds no expected result, when the page changes its address (a step of its own), when a new
// pointing starts, when the recording ends.
const expects = async (): Promise<number> =>
  (await session())?.steps.filter((step) => step.kind === "expect").length ?? 0;
const cancels = await expects();
await pointAt("caption");
await app.evaluate(() => {
  history.pushState(null, "", "#ailleurs");
});
check(
  "the page changing its address closes the card",
  await until("the card to close", async () => !(await expectCardOpen(app))),
);
// Another element than the last: a click where the last pointing chose, soon after, ends its gesture (`GESTURE_MS`).
await pointAt(".toast");
await popup.open();
await popup.click("#pick");
check(
  "a new pointing closes the card",
  await until("the card to close", async () => !(await expectCardOpen(app))),
);
await until("pointing", pointingShown);
await app.keyboard.press("Escape");
check("neither adds an expected result", (await expects()) === cancels);

// The step waits until the page is drawn without the card: on a page that takes a long time to draw each frame, the
// service worker has heard of no step yet a moment after Enter. Its capture, which waits on the page too, would hide
// that in the stored steps.
await worker.evaluate(() => {
  const listener = globalThis as unknown as { stepHeard: boolean };
  listener.stepHeard = false;
  chrome.runtime.onMessage.addListener((message: { type?: string }) => {
    if (message.type === "step") {
      listener.stepHeard = true;
    }
  });
});
const stepHeard = (): Promise<boolean> =>
  worker.evaluate(() => (globalThis as unknown as { stepHeard: boolean }).stepHeard);
const slow = await stepCount();
await pointAt("caption");
await app.keyboard.type("Tableau des dossiers");
await app.evaluate(() => {
  const state = globalThis as unknown as { slowFrames: boolean };
  state.slowFrames = true;
  // From a timer, so that this call returns before the page is busy.
  setTimeout(() => {
    const frame = (): void => {
      const busyUntil = performance.now() + 400;
      while (performance.now() < busyUntil) {
        // Keeps the page busy for the whole frame.
      }
      if (state.slowFrames) {
        requestAnimationFrame(frame);
      }
    };
    requestAnimationFrame(frame);
  }, 0);
});
await Bun.sleep(500);
await app.keyboard.press("Enter");
await Bun.sleep(250);
const tooSoon = await stepHeard();
await app.evaluate(() => {
  (globalThis as unknown as { slowFrames: boolean }).slowFrames = false;
});
check(
  "on a page slow to draw, the step waits for the page drawn without the card, then comes",
  !tooSoon && (await until("the step", async () => (await stepCount()) > slow)),
  `sent within 250 ms: ${String(tooSoon)}`,
);

// The end of the recording closes the card.
await pointAt("caption");
await popup.open();
await popup.click("#stop");
check(
  "the end of the recording closes the card",
  await until("the card to close", async () => !(await expectCardOpen(app))),
);

await context.close();
await server.stop(true);
finish();
