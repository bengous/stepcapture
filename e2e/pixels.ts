// Reads a screenshot the way a check needs it: is something written in this part of the page?
import type { Page } from "playwright";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * How many pixels of a screenshot are as dark as typed text, inside `box` (in page pixels); -1 without a screenshot
 * or a box. `page` only lends its canvas.
 */
export function inkIn(page: Page, dataUrl: string | null, box: Box | null): Promise<number> {
  if (dataUrl === null || box === null) {
    return Promise.resolve(-1);
  }
  return page.evaluate(
    async ({ url, x, y, width, height }) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = image.naturalWidth / innerWidth;
      const drawing = new OffscreenCanvas(image.naturalWidth, image.naturalHeight).getContext("2d");
      if (drawing === null) {
        return -1;
      }
      drawing.drawImage(image, 0, 0);
      const inset = 4;
      const { data } = drawing.getImageData(
        (x + inset) * scale,
        (y + inset) * scale,
        (width - 2 * inset) * scale,
        (height - 2 * inset) * scale,
      );
      let dark = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (Math.max(data[index] ?? 255, data[index + 1] ?? 255, data[index + 2] ?? 255) < 80) {
          dark += 1;
        }
      }
      return dark;
    },
    { url: dataUrl, ...box },
  );
}
