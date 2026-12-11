// Where the widget lives in the page: a closed shadow root under `<html>` (`closedHost`), out of reach of the page's
// style, scripts and text.
import { closedHost, hostStyle as styleHost } from "../recorder/in-page.ts";
import { WIDGET_CSS } from "./style.ts";

export const { host, root, dress } = closedHost("stepcapture-widget", WIDGET_CSS);
/** The widget itself, which moves in the viewport; the host stays an empty point at its top left corner. */
export const box = document.createElement("div");
box.className = "w surface";
box.setAttribute("role", "region");
box.setAttribute("aria-label", "Stepcapture");
root.append(box);

/**
 * Sets the host's own style. `scale` undoes the browser's zoom on the tab, so that the widget keeps its size on the
 * screen: it draws everything in it, its moves too.
 */
export function hostStyle(visible: boolean, scale: number): void {
  styleHost(host, {
    position: "fixed",
    left: "0",
    top: "0",
    width: "0",
    height: "0",
    overflow: "visible",
    "pointer-events": "none",
    zoom: String(scale),
    visibility: visible ? "visible" : "hidden",
  });
}
hostStyle(false, 1);

/** Whether the widget is on the screen: in the page, and not taken off. */
export const onScreen = (): boolean =>
  host.isConnected && host.style.getPropertyValue("visibility") === "visible";
