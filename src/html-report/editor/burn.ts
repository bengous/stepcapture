// The screenshots with the areas the person hid painted over, in the image itself, on every step that shows that
// image: the page shows them so as soon as they are painted, prints them so (the PDF export), and saves them so, so
// that neither the file saved nor a PDF holds the pixels hidden. Until an image is painted, the area is drawn over it
// (`../mark-view.ts`); "Annuler" gives the image as it was opened back.
import { PAGE } from "../../theme/palette.ts";
import { areasFor } from "../hidden.ts";
import type { Areas } from "../hidden.ts";
import { reportShot } from "../shot.ts";
import type { ReportShot } from "../shot.ts";
import type { Story } from "../story.ts";
import type { PageData } from "./page-data.ts";

/** `src`, a screenshot as a data URL, with `areas` painted over; `areas` are in the pixels of an image of their size. */
async function painted(src: string, areas: Areas): Promise<string> {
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
  const across = image.naturalWidth / areas.width;
  const down = image.naturalHeight / areas.height;
  for (const area of areas.items) {
    context.fillRect(area.x * across, area.y * down, area.w * across, area.h * down);
  }
  return canvas.toDataURL(src.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png");
}

export interface Painter {
  /** Shows each screenshot painted for `story`, once painted, or as opened when nothing is hidden on it. */
  show: (story: Story) => void;
  /** Settles once the screenshots shown are those of the story shown last. */
  ready: () => Promise<unknown>;
  /** Each step's screenshot as the page saves it for `story`. */
  saved: (story: Story) => Promise<readonly (ReportShot | null)[]>;
}

export function painter({ shots, images, twins }: PageData): Painter {
  /** Each image painted, by the steps that show it and the areas hidden on it: painted once. */
  const done = new Map<string, Promise<string>>();
  /** The `src` of a step's screenshot for `story`: painted, as opened, or `null` for one that is a file. */
  const sourceOf = (story: Story, ref: number): Promise<string> | null => {
    const src = images[ref] ?? null;
    if (src === null) {
      return null;
    }
    const areas = areasFor(story, twins(ref));
    if (areas === undefined) {
      return Promise.resolve(src);
    }
    const key = `${twins(ref).join(" ")} ${JSON.stringify(areas)}`;
    const paint = done.get(key) ?? painted(src, areas);
    done.set(key, paint);
    return paint;
  };
  let shown: Promise<unknown> = Promise.resolve();
  let latest: Story | null = null;
  return {
    show: (story) => {
      latest = story;
      shown = Promise.all(
        images.map(async (_, ref) => {
          const src = await sourceOf(story, ref);
          const image = document.querySelector<HTMLImageElement>(`#shot-${String(ref + 1)} img`);
          if (src !== null && latest === story && image !== null && image.src !== src) {
            image.src = src;
          }
        }),
      );
    },
    ready: () => shown,
    saved: (story) =>
      Promise.all(
        shots.map(async (shot, ref) => {
          const src = await sourceOf(story, ref);
          return shot === null || src === null ? shot : reportShot(shot.file, src, shot.overlay);
        }),
      ),
  };
}
