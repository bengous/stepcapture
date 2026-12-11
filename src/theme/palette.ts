// The theme of every screen Stepcapture draws: the popup, the settings page, the report, and what it shows in a page.
// A colour or a font changes here and nowhere else: `sheet.ts` writes these values as the CSS variables the
// stylesheets use, and the recorder and the element card take the page's colours from `PAGE`.
//
// Graphite and highlighter yellow: the yellow marks only the main button and the expected result, as a tester
// highlights a line of a test sheet. Every colour used as text reads at 4.5:1 at least on `paper` and `surface`
// (`palette.test.ts`).

/** The tokens of one scheme, light or dark. Each is a CSS variable of the same name in kebab case (`--accent-ink`). */
export interface Scheme {
  /** The page's background: the report, the settings page. */
  readonly paper: string;
  /** The popup, the settings' panel, a button. */
  readonly surface: string;
  /** A quiet background: a heading band, a code block, a hovered line. */
  readonly soft: string;
  /** Borders and rules. */
  readonly line: string;
  readonly ink: string;
  /** Secondary text. */
  readonly muted: string;
  /** The main button's fill, and the expected result's mark in the report's strip and timeline. */
  readonly accent: string;
  /** Text on `accent`. */
  readonly accentInk: string;
  /** The accent where it is text or a focus ring on `paper`: the yellow does not read there in the light scheme. */
  readonly accentText: string;
  /** A chosen option's background, under `accentText`. */
  readonly accentSoft: string;
  /** The recording under way. */
  readonly recording: string;
  /** Done, saved, exported; in the report, a value masked. */
  readonly ok: string;
  readonly okSoft: string;
  /** To know before going on; in the report, values left visible. */
  readonly warn: string;
  readonly warnSoft: string;
  /** An error. */
  readonly bad: string;
  /** One colour per kind of step, as text: the popup's list, the report's verbs, strip and index. */
  readonly navigate: string;
  readonly click: string;
  readonly fill: string;
  readonly select: string;
  readonly check: string;
  readonly submit: string;
  readonly expect: string;
  /** The band behind an expected result in the report. */
  readonly expectFill: string;
}

export const LIGHT: Scheme = {
  paper: "#ffffff",
  surface: "#ffffff",
  soft: "#f1f1ee",
  line: "#dcdcd6",
  ink: "#23252b",
  muted: "#5f636b",
  accent: "#ffd42a",
  accentInk: "#23252b",
  accentText: "#23252b",
  accentSoft: "#fff4c2",
  recording: "#c8262b",
  ok: "#2b7a4b",
  okSoft: "#e3f2e8",
  warn: "#8a5700",
  warnSoft: "#fbf0da",
  bad: "#c62828",
  navigate: "#646972",
  click: "#2457c5",
  fill: "#0f766e",
  select: "#6d3fc0",
  check: "#a34d00",
  submit: "#23252b",
  expect: "#7a5c00",
  expectFill: "#ffe45c",
};

export const DARK: Scheme = {
  paper: "#17181b",
  surface: "#1d1f23",
  soft: "#26282d",
  line: "#363940",
  ink: "#ececea",
  muted: "#a0a4ab",
  accent: "#ffd42a",
  accentInk: "#1d1f23",
  accentText: "#ffd42a",
  accentSoft: "#3a3214",
  recording: "#ff5c5c",
  ok: "#5cc48d",
  okSoft: "#16302a",
  warn: "#f0b357",
  warnSoft: "#3a2c14",
  bad: "#ff6b6b",
  navigate: "#a3a8b0",
  click: "#80a7ff",
  fill: "#4fc1b6",
  select: "#b9a0ff",
  check: "#f0a55a",
  submit: "#ececea",
  expect: "#ffd42a",
  expectFill: "#3a3214",
};

/**
 * The fonts shipped with the extension (`fonts/`, Latin subset, SIL Open Font License): the popup and the settings
 * page load them from the extension, the report carries them inside it. A character outside the subset, and any text
 * before a font has loaded, falls back to the system's.
 */
export const FONT_FILES = [
  { family: "IBM Plex Sans", weight: 400, file: "plex-sans-400.woff2" },
  { family: "IBM Plex Sans", weight: 600, file: "plex-sans-600.woff2" },
  { family: "IBM Plex Sans", weight: 700, file: "plex-sans-700.woff2" },
  { family: "IBM Plex Mono", weight: 400, file: "plex-mono-400.woff2" },
] as const;

export const SANS = `"IBM Plex Sans", "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif`;
export const MONO = `"IBM Plex Mono", "Cascadia Mono", Consolas, ui-monospace, "SF Mono", Menlo, monospace`;

/**
 * What Stepcapture draws in the recorded page and on its images, where no stylesheet of its own applies. Each must
 * show on any page, light or dark, and stay apart from the colours a page commonly uses: an end-to-end check counts
 * their pixels to prove they are gone before a capture.
 */
export const PAGE = {
  /** The border of the element pointed at while choosing an expected result or a card's element. */
  pointBorder: "#d9a800",
  /** Its wash, over the element. */
  pointFill: "rgba(255, 212, 42, 0.28)",
  /** The one message Stepcapture shows in a page. */
  noticeBackground: "#23252b",
  noticeText: "#ffffff",
  /**
   * The outline of an element on an image, and the thin line on each side of it that makes it show on any page: an
   * element card's element, a step's element on its framed screenshot whatever the step's kind, and the ring where a
   * click landed on a large element. The report draws the same over a clean screenshot.
   */
  highlight: "#ffd42a",
  highlightEdge: "#23252b",
  /**
   * What the person draws on a screenshot in the report, an arrow, a frame or a text: a red pen, apart from the yellow
   * that says where the step acted, with a white line under it that makes it show on a dark page. A text is written
   * white on the red.
   */
  annotation: "#d6312b",
  annotationEdge: "#ffffff",
  annotationText: "#ffffff",
  /**
   * An area of a screenshot the person hid in the report: painted over in the image the report saves, as a censor's
   * bar, and drawn the same over the image while the report is edited.
   */
  hiddenArea: "#23252b",
  /** The toolbar icon's badge when a shortcut did nothing. */
  badge: "#ffd42a",
  badgeText: "#23252b",
} as const;
