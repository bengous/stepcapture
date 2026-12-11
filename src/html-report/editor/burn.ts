// The screenshots as the page saves them: an area the person hid is painted over in the image itself, on every step
// that shows that image, so that the file saved holds none of its pixels. While the page is open, the areas are drawn
// over the images as they were opened, which "Annuler" can still show again.
import { PAGE } from "../../theme/palette.ts";
import { areasOf } from "../marks.ts";
import type { Area } from "../marks.ts";
import { areasFor } from "../pieces.ts";
import { reportShot } from "../shot.ts";
import type { ReportShot } from "../shot.ts";
import type { Story } from "../story.ts";
import type { PageData } from "./page-data.ts";

/** `src`, a screenshot as a data URL, with `areas` painted over; `areas` are in the pixels of an image `size`. */
async function painted(
  src: string,
  areas: readonly Area[],
  size: { readonly width: number; readonly height: number },
): Promise<string> {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("The browser gave no canvas to paint the hidden areas on.");
  }
  context.drawImage(image, 0, 0);
  context.fillStyle = PAGE.hiddenArea;
  const across = image.naturalWidth / size.width;
  const down = image.naturalHeight / size.height;
  for (const area of areas) {
    context.fillRect(area.x * across, area.y * down, area.w * across, area.h * down);
  }
  return canvas.toDataURL(src.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png");
}

/** Each step's screenshot as the page saves it for `story`: those with areas hidden, painted over. */
export function savedShots(
  { shots, images, twins }: PageData,
  story: Story,
): Promise<readonly (ReportShot | null)[]> {
  const done = new Map<string, Promise<string>>();
  return Promise.all(
    shots.map(async (shot, ref) => {
      const src = images[ref] ?? null;
      const areas = areasFor(story, twins(ref));
      if (shot === null || src === null || areas === undefined) {
        return shot;
      }
      const key = twins(ref).join(" ");
      const paint = done.get(key) ?? painted(src, areasOf(areas), areas);
      done.set(key, paint);
      return reportShot(shot.file, await paint, shot.overlay);
    }),
  );
}
