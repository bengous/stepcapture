import { describe, expect, test } from "bun:test";

import type { Session, Step } from "../export/session.ts";
import { FONT_FILES } from "../theme/palette.ts";
import { htmlText } from "./html.ts";
import { sessionHtml } from "./render.ts";
import { reportShot } from "./shot.ts";
import { duration, elapsed } from "./step.ts";

const HOSTILE = `</script><img src=x onerror="alert(1)">`;
const PNG = "data:image/png;base64,iVBORw0KGgo=";

const target = (
  overrides: Partial<Extract<Step, { readonly target: object }>["target"]["state"]>,
  name: string,
): Extract<Step, { readonly target: object }>["target"] => ({
  description: {
    tag: "input",
    role: "textbox",
    name,
    label: name,
    text: "",
    heading: "Nouveau dossier",
    openingTag: `<input name="${HOSTILE}">`,
  },
  xpaths: [
    { xpath: "//input[@name='nom']", basis: "name", matches: 1 },
    { xpath: "//input", basis: "path", matches: 3 },
  ],
  block: { container: "<form>", html: `<form><input data-stepcapture-target=""></form>` },
  context: [
    { kind: "dialog", role: "dialog", name: "Créer", heading: "" },
    {
      kind: "table",
      caption: "Dossiers",
      column: { index: 2, header: "Statut" },
      row: { index: 5, of: 42, cells: [{ header: "N°", text: "2024-118" }] },
    },
  ],
  state: { text: "", value: null, checked: null, disabled: false, visible: true, ...overrides },
});

const SESSION: Session = {
  name: HOSTILE,
  startedAt: "2026-12-02T09:15:30.000Z",
  endedAt: "2026-12-02T09:17:00.000Z",
  maskValues: true,
  tabId: 1,
  recording: false,
  steps: [
    {
      kind: "navigate",
      at: "2026-12-02T09:15:30.000Z",
      url: "https://app.test/dossiers?x=1",
      title: "Dossiers",
      frameUrl: null,
      target: null,
      note: "",
      shot: "shot:a",
      shotError: null,
      highlight: null,
    },
    {
      kind: "fill",
      at: "2026-12-02T09:16:42.000Z",
      url: "https://app.test/dossiers",
      title: "Dossiers",
      frameUrl: "https://frame.test/inner",
      target: target({ value: "••••" }, "Nom"),
      note: "",
      shot: null,
      shotError: "the recorded tab was not the visible one",
      highlight: null,
    },
    {
      kind: "check",
      at: "2026-12-02T09:16:50.000Z",
      url: "https://app.test/dossiers",
      title: "Dossiers",
      frameUrl: null,
      target: target({ checked: false }, "Urgent"),
      note: "",
      shot: "shot:c",
      shotError: null,
      highlight: null,
    },
    {
      kind: "expect",
      at: "2026-12-02T09:17:00.000Z",
      url: "https://app.test/dossiers",
      title: "Dossiers",
      frameUrl: null,
      target: target({ text: "Enregistré" }, ""),
      note: "Un message confirme l'enregistrement",
      shot: "shot:d",
      shotError: null,
      highlight: null,
    },
  ],
};

const JSON_TEXT = JSON.stringify({ ...SESSION, steps: [] });

/** The markup without the layout the formatter gives the templates: spaces between tags, and `/>`. */
const flat = (markup: string): string =>
  markup
    .replaceAll(/\s+/gu, " ")
    .replaceAll(/\s*\/?>/gu, ">")
    .replaceAll(/>\s+/gu, ">")
    .replaceAll(/\s+</gu, "<");

/** The page's script, whose text holds the templates' markup: a test of what the page shows leaves it out. */
const SCRIPT = /<script id="stepcapture-editor">(.*?)<\/script>/su;

const withoutScript = (markup: string): string => markup.replace(SCRIPT, "");

function has(markup: string, expected: string): void {
  expect(markup).toContain(flat(expected));
}

function render(linked = false): string {
  const shots = SESSION.steps.map((step, index) =>
    step.shot === null ? null : reportShot(`step-0${String(index + 1)}.png`, linked ? null : PNG),
  );
  return htmlText(
    sessionHtml({ session: SESSION, shots, json: JSON_TEXT, version: "1.2.3", timeZone: "UTC" }),
  );
}

/** The tools a page offers to draw on its screenshots. */
const tools = (markup: string): string[] =>
  [...markup.matchAll(/data-action="tool" data-tool="(\w+)"/gu)].map((found) => found[1] ?? "");

describe("sessionHtml", () => {
  const whole = render();
  const page = flat(withoutScript(whole));

  test("forbids every load but its own images and fonts, and runs its own script only", () => {
    const script = SCRIPT.exec(whole)?.[1] ?? "";
    expect(script).toContain("stepcapture-story");
    const hash = new Bun.CryptoHasher("sha256").update(script).digest("base64");
    has(
      page,
      `<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; script-src &#39;sha256-${hash}&#39;; img-src data:; font-src data:; style-src &#39;unsafe-inline&#39;; base-uri &#39;none&#39;; form-action &#39;none&#39;">`,
    );
    const urls = [...page.matchAll(/url\("([^"]*)"\)/gu)].map((match) => match[1] ?? "");
    expect(urls).toHaveLength(FONT_FILES.length);
    for (const url of urls) {
      expect(url).toMatch(/^data:font\/woff2;base64,d09GMg/u);
    }
    const sources = [...page.matchAll(/\b(?:src|href)="([^"]*)"/gu)].map((match) => match[1]);
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) {
      expect(source).toMatch(/^(?:#(?:step|shot)-\d+|data:image\/png;base64,)/u);
    }
    expect(page).not.toMatch(/<script(?! type="application\/json")/u);
    expect(page).not.toMatch(/<(?:link|iframe|object|embed)\b/u);
  });

  test("writes what a page holds as text, never as markup", () => {
    expect(page).not.toContain("<img src=x");
    expect(page).not.toContain(`onerror="alert`);
    has(page, "&lt;/script&gt;&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  test("holds the data of steps.json inside it", () => {
    const data = /<script type="application\/json" id="stepcapture-steps">(.*?)<\/script>/su.exec(
      page,
    )?.[1];
    expect(JSON.parse(data ?? "")).toEqual(JSON.parse(JSON_TEXT));
  });

  test("says what was masked, and the date and length of the recording", () => {
    has(page, "Valeurs saisies masquées.");
    has(
      page,
      'Testé le mercredi 2 décembre 2026 à 09:15, en 1 min 30 s. <span class="counted">4 étapes.</span>',
    );
    has(page, "est remplacé par ••••");
    has(page, "le libellé d&#39;une case cochée");
  });

  test("gives each step its number, its verb, its time since the start, and its screenshot or why none", () => {
    has(page, '<article class="step" id="step-2" data-kind="fill" data-phase="when" data-ref="1">');
    has(page, '<span class="action">Ouvrir la page</span>');
    has(page, '<span class="action">Saisir</span> <span class="what">« Nom »</span>');
    has(page, '<span class="action">Décocher</span>');
    has(page, '<span class="elapsed" title="depuis le début">+1:12</span>');
    has(page, `<img src="${PNG}" alt="Capture après l&#39;étape 1"`);
    has(page, "Pas de capture : the recorded tab was not the visible one");
    has(page, "<dt>Page intégrée</dt><dd>https://frame.test/inner</dd>");
    expect(page.match(/<article /gu)).toHaveLength(4);
  });

  test("names what each title is: the page's, the step's, a part's", () => {
    has(page, "<dt>Titre de la page</dt><dd>Dossiers</dd>");
    has(page, 'aria-label="Titre de l&#39;étape"');
    has(page, "＋ titre de partie ici");
    expect(page).not.toMatch(/<dt>(Titre|Cadre)<\/dt>|＋ titre ici/u);
  });

  test("says in one quiet line that a recording without the mask keeps the values", () => {
    const clear = flat(
      withoutScript(
        htmlText(
          sessionHtml({
            session: { ...SESSION, maskValues: false },
            shots: [],
            json: JSON_TEXT,
            version: "1.2.3",
            timeZone: "UTC",
          }),
        ),
      ),
    );
    has(clear, '<p class="clear">Valeurs telles que saisies, mots de passe masqués.</p>');
    expect(clear).not.toContain('<p class="mask">');
    expect(page).not.toContain('<p class="clear">');
  });

  test("keys the strip's colours to the kinds of step held, with their counts", () => {
    has(
      page,
      '<ul class="key"><li data-kind="navigate"><span class="swatch"></span>Ouvrir une page <span class="count">1</span></li><li data-kind="fill">',
    );
    has(
      page,
      '<li data-kind="check"><span class="swatch"></span>Cocher ou décocher <span class="count">1</span></li>',
    );
  });

  test("names an embedded image's file only when the image is beside the page", () => {
    expect(page).not.toContain("<figcaption>step-01.png</figcaption>");
    has(flat(render(true)), "<figcaption>step-01.png</figcaption>");
  });

  test("titles a check by the result the tester expected, with the element checked under it", () => {
    has(
      page,
      `<h2 class="headline expected read-only"><span class="expected-label">Attendu</span> Un message confirme l&#39;enregistrement</h2>`,
    );
    has(page, `<p class="checked-on"><span class="action">Vérifier</span>`);
    has(
      page,
      `<span class="index-action">Vérifier</span><span class="index-what">Un message confirme`,
    );
  });

  test("shows the value typed beside the step's action and in the index, as the recording holds it", () => {
    has(page, `<span class="role">textbox</span> <span class="typed">→ ••••</span></h2>`);
    has(page, `<span class="index-what">Nom <span class="typed">→ ••••</span></span>`);
  });

  test("limits each field to what a story keeps, and says what a phase holds only while editing", () => {
    has(page, `data-field="title" rows="1" maxlength="300"`);
    has(page, `data-field="comment" rows="2" maxlength="10000"`);
    has(page, `<span class="phase-hint edit-only">`);
  });

  test("writes an expected result, the state found, the context and the candidates", () => {
    has(page, "visible, activé, texte <q>Enregistré</q>");
    has(page, "Dans le dialogue « Créer »");
    has(page, "Dans le tableau « Dossiers », ligne 5 sur 42, colonne « Statut »");
    has(
      page,
      `<td><code>//input[@name=&#39;nom&#39;]</code></td><td class="matches">1</td><td>attribut name</td>`,
    );
    has(page, '<tr class="several">');
  });

  test("shows the files beside it when the screenshots are not inside it, and lets the page load them", () => {
    const linked = flat(withoutScript(render(true)));
    has(linked, "img-src data: &#39;self&#39;;");
    has(linked, '<img src="step-01.png"');
    has(linked, "Les captures ne sont pas incluses dans ce fichier");
    expect(page).not.toContain("Les captures ne sont pas incluses dans ce fichier");
  });

  test("offers the tools that draw on a screenshot while editing, hiding an area only in an image inside it", () => {
    expect(new Set(tools(page))).toEqual(new Set(["arrow", "box", "label", "hide"]));
    expect(new Set(tools(flat(withoutScript(render(true)))))).toEqual(
      new Set(["arrow", "box", "label"]),
    );
    has(page, '<div class="mark-tools edit-only">');
    expect(page).not.toContain('class="marks"');
  });
});

describe("duration", () => {
  test("says seconds, minutes or hours", () => {
    expect(duration(20)).toBe("20 s");
    expect(duration(245)).toBe("4 min 05 s");
    expect(duration(3725)).toBe("1 h 02 min");
  });
});

describe("elapsed", () => {
  test("counts from the start, in minutes or hours", () => {
    expect(elapsed("2026-12-02T09:00:00Z", "2026-12-02T09:00:05Z")).toBe("+0:05");
    expect(elapsed("2026-12-02T09:00:00Z", "2026-12-02T10:02:03Z")).toBe("+1:02:03");
    expect(elapsed("2026-12-02T09:00:00Z", "")).toBeNull();
    expect(elapsed("2026-12-02T09:00:00Z", "2026-12-02T08:00:00Z")).toBeNull();
  });
});

const VIEW = { width: 1000, height: 500 };
const framedSession = (highlight: Step["highlight"]): Session => {
  const first = SESSION.steps[1];
  if (first === undefined) {
    throw new Error("no step");
  }
  return { ...SESSION, steps: [{ ...first, shot: "shot:b", shotError: null, highlight }] };
};
const page = (session: Session, overlay: Step["highlight"]): string =>
  flat(
    withoutScript(
      htmlText(
        sessionHtml({
          session,
          shots: [reportShot("step-01.png", PNG, overlay)],
          json: JSON_TEXT,
          version: "1.2.3",
          timeZone: "UTC",
        }),
      ),
    ),
  );

describe("the frame over a screenshot", () => {
  test("draws the frame and the ring over the image as taken, with a switch that hides them", () => {
    const highlight = {
      seen: "visible" as const,
      box: { left: 100, top: 100, width: 200, height: 100 },
      point: { x: 150, y: 120 },
      viewport: VIEW,
    };
    const shown = page(framedSession(highlight), highlight);
    has(shown, '<input type="checkbox" id="frames" checked>');
    has(shown, "Montrer l&#39;élément de chaque étape sur les captures");
    has(shown, 'class="frame" style="left: 9.5%; top: 19%; width: 21%; height: 22%"');
    has(shown, 'class="ring" style="left: 15%; top: 24%"');
  });

  test("dashes a covered element, and says so under the image", () => {
    const highlight = {
      seen: "covered" as const,
      box: { left: 0, top: 0, width: 20, height: 20 },
      point: null,
      viewport: VIEW,
    };
    const shown = page(framedSession(highlight), highlight);
    has(shown, 'class="frame covered"');
    expect(shown).not.toContain('class="ring"');
    has(shown, "Cadre en pointillé");
  });

  test("draws nothing over an image already framed, and has no switch then", () => {
    const highlight = {
      seen: "visible" as const,
      box: { left: 0, top: 0, width: 20, height: 20 },
      point: null,
      viewport: VIEW,
    };
    const shown = page(framedSession(highlight), null);
    expect(shown).not.toContain('id="frames"');
    expect(shown).not.toContain('class="frame');
  });

  test("says why a step has no frame", () => {
    const gone = { seen: "gone" as const, box: null, point: null, viewport: VIEW };
    has(
      page(framedSession(gone), null),
      "Pas de cadre : l&#39;élément n&#39;était plus à l&#39;écran",
    );
  });
});
