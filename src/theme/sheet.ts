// The theme as CSS: the variables of `palette.ts`, light and dark, and the fonts' faces. The build writes it as
// `dist/theme.css` for the popup and the settings page, with the fonts as files of the extension; the report writes it
// into its own page, with the fonts inside it as data URLs.
import { DARK, FONT_FILES, LIGHT, MONO, PAGE, SANS, type Scheme } from "./palette.ts";

const kebab = (name: string): string =>
  name.replaceAll(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);

function variables(scheme: Scheme): string {
  return Object.entries(scheme)
    .map(([name, value]) => `  --${kebab(name)}: ${String(value)};`)
    .join("\n");
}

/** The stylesheet, each font file named where it is found by `fontUrl`. */
export function themeSheet(fontUrl: (file: string) => string): string {
  const faces = FONT_FILES.map(
    ({ family, weight, file }) =>
      `@font-face {\n  font-family: "${family}";\n  font-style: normal;\n  font-weight: ${String(weight)};\n  font-display: block;\n  src: url("${fontUrl(file)}") format("woff2");\n}`,
  );
  return [
    "/* Stepcapture's theme, written from src/theme/palette.ts: change a colour or a font there. */",
    ...faces,
    // The frame around a step's element, and an area the person hid, are drawn on a screenshot, the same in light and
    // dark.
    `:root {\n${variables(LIGHT)}\n  --highlight: ${PAGE.highlight};\n  --highlight-edge: ${PAGE.highlightEdge};\n  --hidden-area: ${PAGE.hiddenArea};\n  --annotation: ${PAGE.annotation};\n  --annotation-edge: ${PAGE.annotationEdge};\n  --annotation-text: ${PAGE.annotationText};\n  --sans: ${SANS};\n  --mono: ${MONO};\n  color-scheme: light dark;\n}`,
    `@media (prefers-color-scheme: dark) {\n  :root {\n${variables(DARK).replaceAll(/^/gmu, "  ")}\n  }\n}`,
    "",
  ].join("\n");
}
