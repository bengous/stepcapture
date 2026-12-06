// What the tester types in a frame with no address of its own is a step, masked with the mask option, as in any other
// frame: on the kit's `/blank-frames` page, an editable body in a srcdoc frame (TinyMCE's classic mode), a blank frame
// in `designMode`, and a blank frame the page rewrites with `document.open()` after the recorder started in it
// (CKEditor 4), which erases the recorder's listeners. The page then repeats the first frame's text, and a preview
// frame repeats a name typed in the page: a click on either repeat is a step whose text masks the value typed in the
// other document. Recorded masked then not, in Playwright's Chromium with the unpacked extension; each step is read
// in storage.
// Usage: bun e2e/blank-frames.e2e.ts (after bun run build)
import { rm } from "node:fs/promises";

import { SessionSchema } from "../src/session.ts";
import type { Session } from "../src/session.ts";
import { launch, popupDriver, startApp } from "./kit.ts";

const NAME = "Nom-Secret-5772";
const SANDBOXED = "Isole-Secret-6610";
const DATA = "Donnees-Secret-7721";
const NOTES = [
  ["#srcdoc", "Srcdoc-Secret-3141"],
  ["#design", "Design-Secret-2718"],
  ["#written", "Ecrit-Secret-1618"],
] as const;

const { server, origin } = startApp();
const { context, worker, port, profile } = await launch({ headless: true });
const popup = popupDriver(worker, port);
const failures: string[] = [];

function check(name: string, passed: boolean, detail = ""): void {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || detail === "" ? "" : `\n${detail}`}`);
  if (!passed) {
    failures.push(name);
  }
}

async function session(): Promise<Session | null> {
  const stored: unknown = await worker.evaluate(async () => {
    const { session: recording } = await chrome.storage.local.get("session");
    return recording ?? null;
  });
  return SessionSchema.nullable().parse(stored);
}

/** The recording once no step has arrived for a while: each step waits for its screenshot. */
async function settled(): Promise<Session | null> {
  let count = -1;
  for (let quiet = 0; quiet < 3;) {
    await Bun.sleep(600);
    const now = (await session())?.steps.length ?? 0;
    quiet = now === count ? quiet + 1 : 0;
    count = now;
  }
  return session();
}

try {
  const app = await context.newPage();
  const page = `${origin}/blank-frames`;
  for (const maskValues of [true, false]) {
    const how = maskValues ? "masked" : "not masked";
    await app.goto(page);
    // The page rewrites its third frame 300 ms after it loads.
    await Bun.sleep(800);
    await app.bringToFront();
    await popup.open();
    await popup.run(`document.querySelector('#clear')?.click(), 1`);
    await popup.run(`document.querySelector('#mask').checked = ${String(maskValues)}, 1`);
    await popup.start(maskValues ? "Cadres masqués" : "Cadres");
    await popup.waitText("#summary", (text) => text.startsWith("Enregistre ·"));
    await settled();
    for (const [frame, note] of NOTES) {
      await app.frameLocator(frame).locator("body").click();
      await app.keyboard.type(note, { delay: 10 });
    }
    await app.getByRole("button", { name: "Envoyer" }).click();
    await settled();
    // The page's repeat of the first frame's text, then the preview frame's repeat of a name typed in the page.
    await app.locator("#echo").click();
    await app.getByLabel("Nom").fill(NAME);
    await app.frameLocator("#apercu").locator("p").click();
    // A recorder that throws, where main had none, is heard in every world of every frame.
    const thrown: string[] = [];
    for (const target of [app, ...app.frames().filter((frame) => frame !== app.mainFrame())]) {
      const cdp = await context.newCDPSession(target).catch(() => null);
      cdp?.on("Runtime.exceptionThrown", ({ exceptionDetails }) => {
        thrown.push(exceptionDetails.exception?.description ?? exceptionDetails.text);
      });
      await cdp?.send("Runtime.enable");
    }
    for (const [frame, typed] of [
      ["#sandboxed", SANDBOXED],
      ["#data", DATA],
    ] as const) {
      await app.frameLocator(frame).locator("body").click();
      await app.keyboard.type(typed, { delay: 10 });
    }
    await app.locator("#nom").click();
    const steps = (await settled())?.steps ?? [];
    // Each frame's click on its body is a step too, which may come before or after the fill of the frame left by it.
    const outside = steps
      .filter(({ kind, frameUrl }) => kind === "fill" && frameUrl !== null)
      .slice(-2);
    check(
      `${how}: a sandboxed frame and a data: frame make their fill step without an error, the data: frame's address cut to its type`,
      thrown.length === 0 &&
        outside
          .map(({ kind, frameUrl, url }) => `${kind} ${String(frameUrl)} ${url}`)
          .join(", ") === `fill about:srcdoc about:srcdoc, fill data:text/html data:text/html` &&
        !JSON.stringify(steps.map(({ url, frameUrl }) => [url, frameUrl])).includes(DATA),
      `${thrown.join("\n")}\n${steps.map(({ kind, frameUrl, target }) => `${kind} ${String(frameUrl)} ${target?.description.tag ?? ""}`).join(", ")}`,
    );
    const fills = steps.filter(({ kind }) => kind === "fill").slice(0, NOTES.length);
    const repeats = steps.filter(
      ({ kind, target }) => kind === "click" && target?.description.tag === "p",
    );
    const [inPage, inFrame] = [
      repeats.find(({ frameUrl }) => frameUrl === null),
      repeats.find(({ frameUrl }) => frameUrl === "about:srcdoc"),
    ];
    const textOf = (step: (typeof steps)[number] | undefined): string =>
      JSON.stringify([step?.target?.description, step?.target?.xpaths, step?.target?.block]);
    const [typedInFrame, typedInPage] = [NOTES[0][1], NAME];
    check(
      maskValues
        ? `${how}: a click on the page's repeat of a frame's text, and on a frame's repeat of the page's value, masks it`
        : `${how}: a click on the page's repeat of a frame's text, and on a frame's repeat of the page's value, reads it`,
      maskValues
        ? textOf(inPage).includes("••••") &&
            !textOf(inPage).includes(typedInFrame) &&
            textOf(inFrame).includes("••••") &&
            !textOf(inFrame).includes(typedInPage)
        : textOf(inPage).includes(typedInFrame) && textOf(inFrame).includes(typedInPage),
      `${textOf(inPage).slice(0, 300)}\n${textOf(inFrame).slice(0, 300)}`,
    );
    check(
      `${how}: the text typed in each frame with no address of its own is one fill step of its editor's body`,
      fills.length === NOTES.length &&
        fills.every(({ target }) => target?.description.tag === "body") &&
        steps.some(({ target }) => target?.description.name === "Envoyer"),
      steps
        .map(
          ({ kind, frameUrl, target }) =>
            `${kind} ${target?.description.tag ?? ""} ${String(frameUrl)}`,
        )
        .join("\n"),
    );
    check(
      `${how}: such a step is on the page that made the frame, in the frame its address names`,
      fills.every(({ url }) => url === page) &&
        fills.map(({ frameUrl }) => frameUrl).join(" ") === `about:srcdoc about:blank ${page}`,
      fills.map(({ url, frameUrl }) => `${url} ${String(frameUrl)}`).join("\n"),
    );
    const values = fills.map(({ target }) => target?.state.value);
    const stored = JSON.stringify(steps);
    check(
      maskValues
        ? `${how}: each value is masked, and none is in the recording`
        : `${how}: each value is kept as typed`,
      maskValues
        ? values.every((value) => value === "••••") &&
            [...NOTES.map(([, note]) => note), NAME, SANDBOXED, DATA].every(
              (typed) => !stored.includes(typed),
            )
        : values.join(" ") === NOTES.map(([, note]) => note).join(" "),
      JSON.stringify(values),
    );
    await popup.open();
    await popup.click("#stop");
    await popup.waitText("#summary", (text) => text.startsWith("Terminé ·"));
    await popup.click("#clear");
    await popup.waitText("#summary", () => true);
  }
} finally {
  await context.close();
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${String(failures.length)} check(s) failed.`);
  process.exit(1);
}
