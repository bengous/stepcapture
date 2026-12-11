// A capture redrawn in the service worker: decoded, cut, drawn on and encoded again. A step's JPEG, its covered
// fields and an element card's image all go through it.
import type { Highlight } from "../export/session.ts";
import { PAGE } from "../theme/palette.ts";
import type { Covers } from "./covers.ts";
import {
  FRAME_EDGE_PX,
  FRAME_LINE_PX,
  RING_RADIUS_PX,
  frameBox,
  isFramed,
  showsRing,
} from "./highlight.ts";
import { pngOf } from "./png.ts";

export interface Region {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export type ImageType = "image/png" | "image/jpeg";

/** The quality a JPEG is encoded at: a step's screenshot, and its framed copy encoded again from it. */
export const JPEG_QUALITY = 0.9;

export interface Redraw<T extends ImageType> {
  readonly type: T;
  readonly quality?: number;
  /** The part of the capture kept, in its pixels; all of it by default. */
  readonly region?: Region;
  readonly draw?: (context: OffscreenCanvasRenderingContext2D) => void;
  /**
   * A PNG written by `png.ts` rather than the canvas: markedly lighter, but slower to write, so for the images an
   * export adds, not for a capture a step waits on.
   */
  readonly compact?: boolean;
}

function bytesOf(dataUrl: string): Uint8Array<ArrayBuffer> {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  return Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0);
}

function base64Of(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let at = 0; at < bytes.length; at += 0x80_00) {
    chunks.push(String.fromCodePoint(...bytes.subarray(at, at + 0x80_00)));
  }
  return btoa(chunks.join(""));
}

/** A capture, PNG or JPEG, redrawn as `plan` says once the capture's size is known. */
export async function redrawn<T extends ImageType>(
  image: string,
  plan: (size: { readonly width: number; readonly height: number }) => Redraw<T>,
): Promise<`data:${T};base64,${string}`> {
  const type = image.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png";
  const bitmap = await createImageBitmap(new Blob([bytesOf(image)], { type }));
  const {
    type: encoded,
    quality,
    draw,
    compact = false,
    region = { left: 0, top: 0, width: bitmap.width, height: bitmap.height },
  } = plan(bitmap);
  const canvas = new OffscreenCanvas(region.width, region.height);
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("no 2D canvas to redraw the capture");
  }
  context.drawImage(
    bitmap,
    region.left,
    region.top,
    region.width,
    region.height,
    0,
    0,
    region.width,
    region.height,
  );
  bitmap.close();
  draw?.(context);
  if (compact && encoded === "image/png") {
    const { data } = context.getImageData(0, 0, region.width, region.height);
    return `data:${encoded};base64,${base64Of(await pngOf(data, region.width, region.height))}`;
  }
  const blob = await canvas.convertToBlob(
    quality === undefined ? { type: encoded } : { type: encoded, quality },
  );
  return `data:${encoded};base64,${base64Of(new Uint8Array(await blob.arrayBuffer()))}`;
}

const COVER_FILL = "#dee2e6";
const COVER_EDGE = "#868e96";
// Light enough that no part of a cover reads as typed text, dots included.
const COVER_DOTS = "#868e96";
const COVER_DOTS_TEXT = "••••";

/**
 * Draws a cover on each part of the capture that `covers` names: a grey box with `••••`, the mark the export gives a
 * masked value. `scale` turns the page's CSS pixels into the capture's; `origin` is where the drawing starts in the
 * capture, in its pixels, when only a region of it is kept. Each box is widened to whole pixels and one more.
 */
export function coverDrawing(
  covers: Covers,
  scale: number,
  origin?: { readonly left: number; readonly top: number },
): (context: OffscreenCanvasRenderingContext2D) => void {
  const from = origin ?? { left: 0, top: 0 };
  return (context) => {
    for (const rect of covers.rects) {
      const left = Math.floor(rect.left * scale - from.left) - 1;
      const top = Math.floor(rect.top * scale - from.top) - 1;
      const width = Math.ceil((rect.left + rect.width) * scale - from.left) + 1 - left;
      const height = Math.ceil((rect.top + rect.height) * scale - from.top) + 1 - top;
      context.fillStyle = COVER_FILL;
      context.fillRect(left, top, width, height);
      context.strokeStyle = COVER_EDGE;
      context.lineWidth = Math.max(1, Math.round(scale));
      context.strokeRect(left + 0.5, top + 0.5, width - 1, height - 1);
      const size = Math.min(height * 0.6, 14 * scale);
      if (size >= 6 && width >= size * 3) {
        context.fillStyle = COVER_DOTS;
        context.font = `${String(Math.round(size))}px sans-serif`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(COVER_DOTS_TEXT, left + width / 2, top + height / 2, width - 4);
      }
    }
  };
}

/**
 * Strokes `trace` (a rectangle or a path) in the outline's yellow with a graphite line on each side, as an element
 * card's element and a step's frame are drawn; `scale` turns CSS pixels into the image's.
 */
export function outlined(
  context: OffscreenCanvasRenderingContext2D,
  trace: (context: OffscreenCanvasRenderingContext2D) => void,
  scale: number,
): void {
  for (const [colour, width] of [
    [PAGE.highlightEdge, FRAME_LINE_PX + 2 * FRAME_EDGE_PX],
    [PAGE.highlight, FRAME_LINE_PX],
  ] as const) {
    context.strokeStyle = colour;
    context.lineWidth = width * scale;
    context.beginPath();
    trace(context);
    context.stroke();
  }
}

/**
 * Draws the frame around the step's element, dashed when another element covers it, and the ring where the click
 * landed on a large element (`highlight.ts`). `scale` turns the top frame's CSS pixels into the capture's.
 */
export function highlightDrawing(
  highlight: Highlight,
  scale: number,
): (context: OffscreenCanvasRenderingContext2D) => void {
  return (context) => {
    if (!isFramed(highlight)) {
      return;
    }
    const box = frameBox(highlight.box);
    context.lineJoin = "round";
    context.setLineDash(highlight.seen === "covered" ? [8 * scale, 5 * scale] : []);
    outlined(
      context,
      (path) => path.rect(box.left * scale, box.top * scale, box.width * scale, box.height * scale),
      scale,
    );
    context.setLineDash([]);
    const { point } = highlight;
    if (showsRing(highlight) && point !== null) {
      outlined(
        context,
        (path) =>
          path.arc(point.x * scale, point.y * scale, RING_RADIUS_PX * scale, 0, 2 * Math.PI),
        scale,
      );
    }
  };
}
