// A capture redrawn in the service worker: decoded, cut, drawn on and encoded again. A step's JPEG, its covered
// fields and an element card's image all go through it.
import type { Covers } from "./covers.ts";

export interface Region {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export type ImageType = "image/png" | "image/jpeg";

export interface Redraw<T extends ImageType> {
  readonly type: T;
  readonly quality?: number;
  /** The part of the capture kept, in its pixels; all of it by default. */
  readonly region?: Region;
  readonly draw?: (context: OffscreenCanvasRenderingContext2D) => void;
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

/** A PNG capture redrawn as `plan` says once the capture's size is known. */
export async function redrawn<T extends ImageType>(
  png: string,
  plan: (size: { readonly width: number; readonly height: number }) => Redraw<T>,
): Promise<`data:${T};base64,${string}`> {
  const bitmap = await createImageBitmap(new Blob([bytesOf(png)], { type: "image/png" }));
  const {
    type,
    quality,
    draw,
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
  const blob = await canvas.convertToBlob(quality === undefined ? { type } : { type, quality });
  return `data:${type};base64,${base64Of(new Uint8Array(await blob.arrayBuffer()))}`;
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

// Two captures of one page drawn alike differ by nothing; a channel may still differ by this much.
const SAME_LEVELS = 2;

/** The pixels of `png` inside `region`, in its pixels, widened to whole pixels; `null` for an empty region. */
function pixelsOf(bitmap: ImageBitmap, region: Region): Uint8ClampedArray | null {
  const left = Math.max(0, Math.floor(region.left));
  const top = Math.max(0, Math.floor(region.top));
  const width = Math.min(bitmap.width, Math.ceil(region.left + region.width)) - left;
  const height = Math.min(bitmap.height, Math.ceil(region.top + region.height)) - top;
  if (width <= 0 || height <= 0) {
    return null;
  }
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (context === null) {
    throw new Error("no 2D canvas to read the capture");
  }
  context.drawImage(bitmap, left, top, width, height, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

/**
 * Whether two PNG captures of the same size draw each part `parts` names alike, in CSS pixels of a viewport
 * `viewportWidth` wide. A part outside the captures, or captures of different sizes, are never alike.
 */
export async function drawnAlike(
  one: string,
  other: string,
  parts: readonly Region[],
  viewportWidth: number,
): Promise<boolean[]> {
  const [first, second] = await Promise.all(
    [one, other].map((png) => createImageBitmap(new Blob([bytesOf(png)], { type: "image/png" }))),
  );
  try {
    if (
      first === undefined ||
      second === undefined ||
      first.width !== second.width ||
      first.height !== second.height
    ) {
      return parts.map(() => false);
    }
    const scale = first.width / viewportWidth;
    return parts.map((part) => {
      const region = {
        left: part.left * scale - 1,
        top: part.top * scale - 1,
        width: part.width * scale + 2,
        height: part.height * scale + 2,
      };
      const these = pixelsOf(first, region);
      const those = pixelsOf(second, region);
      return (
        these !== null &&
        those !== null &&
        these.length === those.length &&
        these.every((level, index) => Math.abs(level - (those[index] ?? -999)) <= SAME_LEVELS)
      );
    });
  } finally {
    first?.close();
    second?.close();
  }
}
