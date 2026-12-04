// A capture redrawn in the service worker: decoded, cut, drawn on and encoded again. A step's JPEG and an element
// card's image both go through it.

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
