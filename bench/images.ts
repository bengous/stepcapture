// The screenshots' question: is anything less covered than on main? A cover is the grey `#dee2e6` the extension
// draws over a masked value (`coverDrawing` in `src/screenshots/canvas.ts`). Two images are compared pixel by pixel
// in Chromium's canvas, which reads PNG and JPEG alike: no image library to install.
import { readFile, writeFile } from "node:fs/promises";

import { type Browser, chromium, type Page } from "playwright";

export interface Covers {
  /** The images differ in size: nothing else is measured. */
  readonly sizeDiffers: boolean;
  /** Cover pixels in base, in head. */
  readonly base: number;
  readonly head: number;
  /** Covered in base and not in head, more than 3 px from any cover in head. */
  readonly lost: number;
  /** Covered in head and not in base. */
  readonly gained: number;
  /**
   * Lost pixels as dark as text in head: a cover lost over an empty field (captured an instant earlier, before the
   * next value was typed in it) has none.
   */
  readonly ink: number;
  /** Pixels whose coverage differs between two recordings of base: what the page itself varies. */
  readonly noise: number;
  /** Where the lost pixels are: x, y, width, height in image pixels, or null. */
  readonly box: readonly [number, number, number, number] | null;
}

export interface Reader {
  /** Compares two step images (a third, base's second run, for the noise); writes `mark`, lost pixels tinted red. */
  readonly covers: (
    base: string,
    head: string,
    again: string | null,
    mark: string,
  ) => Promise<Covers>;
  readonly close: () => Promise<void>;
}

const dataUrl = async (path: string): Promise<string> =>
  `data:image/${path.endsWith(".png") ? "png" : "jpeg"};base64,${(await readFile(path)).toString("base64")}`;

function measure(
  page: Page,
  images: { a: string; b: string; c: string | null },
): Promise<Covers & { mark: string }> {
  return page.evaluate(async ({ a, b, c }) => {
    // The page runs this function alone: what it calls is declared inside it.
    // oxlint-disable-next-line unicorn/consistent-function-scoping
    const load = async (src: string): Promise<ImageData> => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
      const drawing = canvas.getContext("2d");
      if (drawing === null) {
        throw new Error("no 2d context");
      }
      drawing.drawImage(image, 0, 0);
      return drawing.getImageData(0, 0, canvas.width, canvas.height);
    };
    const [first, second, third] = [
      await load(a),
      await load(b),
      c === null ? null : await load(c),
    ];
    const none = { base: 0, head: 0, lost: 0, gained: 0, noise: 0, ink: 0, box: null, mark: "" };
    if (first.width !== second.width || first.height !== second.height) {
      return { sizeDiffers: true, ...none };
    }
    // oxlint-disable-next-line unicorn/consistent-function-scoping
    const grey = (data: Uint8ClampedArray, at: number): boolean =>
      Math.abs((data[at] ?? 0) - 0xde) +
        Math.abs((data[at + 1] ?? 0) - 0xe2) +
        Math.abs((data[at + 2] ?? 0) - 0xe6) <
      12;
    let [base, head, gained, noise] = [0, 0, 0, 0];
    const width = first.width;
    const headGrey = new Uint8Array(first.data.length / 4);
    const lostAt: number[] = [];
    for (let at = 0; at < first.data.length; at += 4) {
      const inBase = grey(first.data, at);
      const inHead = grey(second.data, at);
      headGrey[at / 4] = inHead ? 1 : 0;
      base += inBase ? 1 : 0;
      head += inHead ? 1 : 0;
      gained += !inBase && inHead ? 1 : 0;
      if (third !== null && third.width === first.width && third.height === first.height) {
        noise += inBase === grey(third.data, at) ? 0 : 1;
      }
      if (inBase && !inHead) {
        lostAt.push(at / 4);
      }
    }
    // A cover moved by a pixel or its dots drawn otherwise loses pixels beside a cover: only those far from any
    // cover in head count, as an uncovered value would be.
    const near = (pixel: number): boolean => {
      const [x, y] = [pixel % width, Math.floor(pixel / width)];
      for (let dy = -3; dy <= 3; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
          if (headGrey[(y + dy) * width + x + dx] === 1) {
            return true;
          }
        }
      }
      return false;
    };
    let [lost, ink] = [0, 0];
    let [left, top, right, bottom] = [Infinity, Infinity, -1, -1];
    const marked = new ImageData(new Uint8ClampedArray(second.data), second.width, second.height);
    for (const pixel of lostAt.filter((one) => !near(one))) {
      lost += 1;
      const at = pixel * 4;
      ink +=
        Math.max(second.data[at] ?? 255, second.data[at + 1] ?? 255, second.data[at + 2] ?? 255) <
        110
          ? 1
          : 0;
      const [x, y] = [pixel % width, Math.floor(pixel / width)];
      [left, top, right, bottom] = [
        Math.min(left, x),
        Math.min(top, y),
        Math.max(right, x),
        Math.max(bottom, y),
      ];
      // Tinted, not painted over: what the head image shows there stays readable, dark red on pink.
      const [red, green, blue] = [
        second.data[at] ?? 0,
        second.data[at + 1] ?? 0,
        second.data[at + 2] ?? 0,
      ];
      marked.data.set([Math.min(255, red + 120), green / 2, blue / 2, 255], at);
    }
    let mark = "";
    if (lost > 0) {
      const canvas = new OffscreenCanvas(second.width, second.height);
      canvas.getContext("2d")?.putImageData(marked, 0, 0);
      const blob = await canvas.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (const byte of bytes) {
        binary += String.fromCodePoint(byte);
      }
      mark = btoa(binary);
    }
    return {
      sizeDiffers: false,
      base,
      head,
      lost,
      gained,
      noise,
      ink,
      box: right < 0 ? null : ([left, top, right - left + 1, bottom - top + 1] as const),
      mark,
    };
  }, images);
}

export async function imageReader(): Promise<Reader> {
  const browser: Browser = await chromium.launch();
  const page = await browser.newPage();
  return {
    covers: async (base, head, again, markPath) => {
      const { mark, ...covers } = await measure(page, {
        a: await dataUrl(base),
        b: await dataUrl(head),
        c: again === null ? null : await dataUrl(again),
      });
      if (mark !== "") {
        await writeFile(markPath, Buffer.from(mark, "base64"));
      }
      return covers;
    },
    close: () => browser.close(),
  };
}

/** Whether `covers` says head shows something base covered, beyond what base varies by itself. */
export function lessCovered(covers: Covers): boolean {
  return (
    !covers.sizeDiffers && covers.lost > 200 && covers.ink >= 20 && covers.lost > 2 * covers.noise
  );
}
