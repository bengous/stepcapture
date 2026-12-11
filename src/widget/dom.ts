// Where the widget lives in the page: a closed shadow root under `<html>`, out of reach of the page's style, scripts
// and text. Its stylesheet is a constructed one, which a page's style policy does not refuse as it refuses a `<style>`.
import { WIDGET_CSS } from "./style.ts";

export const host = document.createElement("stepcapture-widget");
export const root = host.attachShadow({ mode: "closed" });
/** The widget itself, which moves in the viewport; the host stays an empty point at its top left corner. */
export const box = document.createElement("div");
box.className = "w";
box.setAttribute("role", "region");
box.setAttribute("aria-label", "Stepcapture");
root.append(box);

/** Gives the widget its stylesheet, once, as it first shows: the recorder runs in every frame, the widget in few. */
export function dress(): void {
  if (root.adoptedStyleSheets.length === 0) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(WIDGET_CSS);
    root.adoptedStyleSheets = [sheet];
  }
}

/**
 * Sets the host's own style, important so that no rule of the page moves it or shows it otherwise. `scale` undoes the
 * browser's zoom on the tab, so that the widget keeps its size on the screen: it draws everything in it, its moves too.
 */
export function hostStyle(visible: boolean, scale: number): void {
  const rules: Readonly<Record<string, string>> = {
    all: "initial",
    position: "fixed",
    left: "0",
    top: "0",
    width: "0",
    height: "0",
    overflow: "visible",
    "z-index": "2147483647",
    "pointer-events": "none",
    zoom: String(scale),
    visibility: visible ? "visible" : "hidden",
  };
  for (const [name, value] of Object.entries(rules)) {
    host.style.setProperty(name, value, "important");
  }
}
hostStyle(false, 1);

/** Whether the widget is on the screen: in the page, and not taken off. */
export const onScreen = (): boolean =>
  host.isConnected && host.style.getPropertyValue("visibility") === "visible";
