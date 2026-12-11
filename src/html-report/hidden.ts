// The areas the person hides on the screenshots. An area belongs to the image, not to the step it was drawn on: it is
// hidden on every step that shows the same image (its twins), those set aside too, and stays when that step is set
// aside, since the page keeps a step set aside with its screenshot. The page saves each image with its areas painted
// over (`editor/burn.ts`) and the story without them.
import { withHidden } from "./marks.ts";
import type { Area } from "./marks.ts";
import type { Story } from "./story.ts";

/** The steps that show the same screenshot as the step `ref`, itself among them. */
export type Twins = (ref: number) => readonly number[];

export const alone: Twins = (ref) => [ref];

/** An area hidden on an image, with its place among the story's, which takes it away. */
export interface ShownArea extends Area {
  readonly at: number;
}

/** The areas hidden on one image, in its pixels. */
export interface Areas {
  readonly width: number;
  readonly height: number;
  readonly items: readonly ShownArea[];
  /** How many steps show the image, set aside or not. */
  readonly on: number;
}

export function hide(
  story: Story,
  ref: number,
  size: { readonly width: number; readonly height: number },
  area: Area,
): Story {
  return { ...story, hidden: withHidden(story.hidden ?? [], ref, size, area) };
}

/** The story without its area hidden at `at`. */
export function unhide(story: Story, at: number): Story {
  const hidden = (story.hidden ?? []).filter((_, index) => index !== at);
  const { hidden: _gone, ...rest } = story;
  return hidden.length === 0 ? rest : { ...rest, hidden };
}

/** The areas hidden on the image the steps `refs` show; `undefined` for none. */
export function areasFor(story: Story, refs: readonly number[]): Areas | undefined {
  const items = (story.hidden ?? []).flatMap((one, at) =>
    refs.includes(one.ref) ? [{ kind: one.kind, x: one.x, y: one.y, w: one.w, h: one.h, at }] : [],
  );
  const first = (story.hidden ?? []).find((one) => refs.includes(one.ref));
  return first === undefined
    ? undefined
    : { width: first.width, height: first.height, items, on: refs.length };
}

/** The story as the page saves it: its images hold the areas painted over, which it draws no more. */
export function withoutHidden(story: Story): Story {
  const { hidden: _gone, ...rest } = story;
  return rest;
}
