// Reads a screenshot the way a check needs it: is something written in this part of the page?
import type { Page } from "playwright";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type Test = "ink" | "cover";

/**
 * How many pixels of a screenshot are as dark as typed text, inside `box` (in page pixels); -1 without a screenshot
 * or a box. `page` only lends its canvas.
 */
export function inkIn(page: Page, dataUrl: string | null, box: Box | null): Promise<number> {
  return pixelsIn(page, dataUrl, box, "ink");
}

/** How many pixels inside `box` have the fill of the cover drawn on a masked value (`coverDrawing` in `src/canvas.ts`). */
export function coveredIn(page: Page, dataUrl: string | null, box: Box | null): Promise<number> {
  return pixelsIn(page, dataUrl, box, "cover");
}

function pixelsIn(
  page: Page,
  dataUrl: string | null,
  box: Box | null,
  test: Test,
): Promise<number> {
  if (dataUrl === null || box === null) {
    return Promise.resolve(-1);
  }
  return page.evaluate(
    async ({ url, x, y, width, height, test: kind }) => {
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
      let found = 0;
      for (let index = 0; index < data.length; index += 4) {
        const [red, green, blue] = [
          data[index] ?? 255,
          data[index + 1] ?? 255,
          data[index + 2] ?? 255,
        ];
        // The cover's fill is #dee2e6, a JPEG's within a few levels of it.
        const hit =
          kind === "ink"
            ? Math.max(red, green, blue) < 80
            : Math.abs(red - 0xde) + Math.abs(green - 0xe2) + Math.abs(blue - 0xe6) < 12;
        found += hit ? 1 : 0;
      }
      return found;
    },
    { url: dataUrl, ...box, test },
  );
}
