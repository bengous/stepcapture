// What a person changes in the report, kept apart from the recording: the steps' order, the ones set aside, the
// parts' titles, and for a step its title, its comment and its phase. The recording (`steps.json`) is never changed:
// the report shows the recording through its story, and a story nobody touched is the recording as it was.
//
// The service worker writes the page with the story the recording gives (`storyOf`); the page's script (`editor/`)
// changes it and writes the page again with it inside. Neither reads it with zod: the page's script carries no zod,
// so `readStory` takes what it can of a story read back from a page and leaves the rest.
import type { Step } from "../export/session.ts";

/** Where a step sits in a test written as "Given … When … Then …". */
export type Phase = "given" | "when" | "then";

export const PHASES: readonly Phase[] = ["given", "when", "then"];

/** A step of the recording, by its index in `steps.json`, with what the person wrote of it. */
export interface StoryStep {
  readonly type: "step";
  readonly ref: number;
  /** The person's own title, shown in place of the recorded action. */
  readonly title?: string;
  /** The person's comment; the step's own `note` (the tester's words while recording) stays as it is. */
  readonly comment?: string;
  /** The phase the person chose; absent, the phase is the guessed one (`guessPhases`). */
  readonly phase?: Phase;
}

/** A title the person put between steps, which starts a part. */
export interface StorySection {
  readonly type: "section";
  readonly id: string;
  readonly title: string;
}

export type StoryItem = StoryStep | StorySection;

export interface Story {
  /** The scenario's name as the person wrote it; `null` keeps the recorded one. */
  readonly title: string | null;
  /** What the scenario checks, in the person's words. */
  readonly summary: string;
  /** The parts and the steps shown, in the person's order. */
  readonly items: readonly StoryItem[];
  /** The steps set aside, by their index in `steps.json`, in the order they were set aside. */
  readonly removed: readonly number[];
}

/** The story of a recording nobody changed: every step, in the order the tester acted. */
export function storyOf(steps: readonly unknown[]): Story {
  return {
    title: null,
    summary: "",
    items: steps.map((_, ref) => ({ type: "step", ref })),
    removed: [],
  };
}

/** Whether the story shows the recording as it was. */
export function isUntouched(story: Story, stepCount: number): boolean {
  return (
    story.title === null &&
    story.summary === "" &&
    story.removed.length === 0 &&
    story.items.length === stepCount &&
    story.items.every(
      (item, at) =>
        item.type === "step" &&
        item.ref === at &&
        item.title === undefined &&
        item.comment === undefined &&
        item.phase === undefined,
    )
  );
}

const text = (value: unknown, limit: number): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.slice(0, limit) : undefined;

/** The longest title, comment and part's id a story keeps, whatever a page edited by hand holds: its fields say so. */
export const TITLE_LIMIT = 300;
export const COMMENT_LIMIT = 10_000;
const SECTION_ID_LIMIT = 40;

/** One item of a story read back, or `null` when it is not one; `isRef` says whether a step may still come. */
function readItem(entry: unknown, isRef: (ref: unknown) => ref is number): StoryItem | null {
  if (typeof entry !== "object" || entry === null) {
    return null;
  }
  // Each key is read as unknown and checked before it is kept.
  const item = entry as Record<string, unknown>;
  if (item["type"] === "section") {
    const id = text(item["id"], SECTION_ID_LIMIT);
    const title = text(item["title"], TITLE_LIMIT);
    return id === undefined || title === undefined ? null : { type: "section", id, title };
  }
  if (item["type"] !== "step" || !isRef(item["ref"])) {
    return null;
  }
  const title = text(item["title"], TITLE_LIMIT);
  const comment = text(item["comment"], COMMENT_LIMIT);
  const phase = PHASES.find((one) => one === item["phase"]);
  return {
    type: "step",
    ref: item["ref"],
    ...(title === undefined ? {} : { title }),
    ...(comment === undefined ? {} : { comment }),
    ...(phase === undefined ? {} : { phase }),
  };
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/**
 * A story read back from a page, for a recording of `stepCount` steps. What is not a story's is left out, a step or
 * a part that comes twice too; a step that is neither shown nor set aside is shown at the end, so that no step of the
 * recording is lost.
 */
export function readStory(value: unknown, stepCount: number): Story {
  const raw = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const seen = new Set<number>();
  const isRef = (ref: unknown): ref is number =>
    typeof ref === "number" &&
    Number.isInteger(ref) &&
    ref >= 0 &&
    ref < stepCount &&
    !seen.has(ref);
  const items: StoryItem[] = [];
  const sections = new Set<string>();
  for (const entry of listOf(raw["items"])) {
    const item = readItem(entry, isRef);
    if (item?.type === "step") {
      seen.add(item.ref);
      items.push(item);
    } else if (item?.type === "section" && !sections.has(item.id)) {
      sections.add(item.id);
      items.push(item);
    }
  }
  const removed: number[] = [];
  for (const ref of listOf(raw["removed"])) {
    if (isRef(ref)) {
      seen.add(ref);
      removed.push(ref);
    }
  }
  for (let ref = 0; ref < stepCount; ref += 1) {
    if (!seen.has(ref)) {
      items.push({ type: "step", ref });
    }
  }
  return {
    title: text(raw["title"], TITLE_LIMIT) ?? null,
    summary: text(raw["summary"], COMMENT_LIMIT) ?? "",
    items,
    removed,
  };
}

/** The steps shown, in order. */
export function shownSteps(story: Story): readonly StoryStep[] {
  return story.items.filter((item): item is StoryStep => item.type === "step");
}

/** The page a URL shows, without its query or fragment: a sign-in page with a `?redirect=` is still that page. */
function pageOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

const isPassword = (step: Step): boolean =>
  step.kind === "fill" && /\btype\s*=\s*["']?password\b/iu.test(step.target.description.openingTag);

/**
 * The phase each shown step takes when the person chose none: an expected result is a "then"; the opening of the
 * first page is a "given", and so is every step on the first page when a password is typed there and the scenario
 * goes on elsewhere (a sign-in prepares the test); the rest is a "when".
 */
export function guessPhases(story: Story, steps: readonly Step[]): ReadonlyMap<number, Phase> {
  const order = shownSteps(story).map(({ ref }) => ref);
  const first = order[0] === undefined ? undefined : steps[order[0]];
  const firstPage: number[] = [];
  for (const ref of order) {
    const step = steps[ref];
    if (
      step === undefined ||
      first === undefined ||
      pageOf(step.url) !== pageOf(first.url) ||
      (step.kind === "navigate" && firstPage.length > 0)
    ) {
      break;
    }
    firstPage.push(ref);
  }
  const signIn =
    order.length > firstPage.length &&
    firstPage.some((ref) => steps[ref] !== undefined && isPassword(steps[ref]));
  const guessed = new Map<number, Phase>();
  for (const [at, ref] of order.entries()) {
    const step = steps[ref];
    if (step?.kind === "expect") {
      guessed.set(ref, "then");
    } else if ((at === 0 && step?.kind === "navigate") || (signIn && firstPage.includes(ref))) {
      guessed.set(ref, "given");
    } else {
      guessed.set(ref, "when");
    }
  }
  return guessed;
}

/** Each shown step's phase: the person's, else the guessed one. */
export function phasesOf(story: Story, steps: readonly Step[]): ReadonlyMap<number, Phase> {
  const guessed = guessPhases(story, steps);
  return new Map(
    shownSteps(story).map(({ ref, phase }) => [ref, phase ?? guessed.get(ref) ?? "when"]),
  );
}

/**
 * A page opened right after a click or a submit, under no title of the person's: the result of that action rather
 * than an action of its own, which the report shows as one quiet line.
 */
export function isArrival(story: Story, steps: readonly Step[], index: number): boolean {
  const item = story.items[index];
  if (item?.type !== "step" || item.title !== undefined || steps[item.ref]?.kind !== "navigate") {
    return false;
  }
  for (let at = index - 1; at >= 0; at -= 1) {
    const before = story.items[at];
    if (before?.type === "step") {
      const kind = steps[before.ref]?.kind;
      return kind === "click" || kind === "submit";
    }
  }
  return false;
}

// ─── Changes: each gives a new story and leaves the one it was given as it was. ───

const withItems = (story: Story, items: readonly StoryItem[]): Story => ({ ...story, items });

/** Moves the item at `from` so that it sits before the item now at `to` (`items.length` for the end). */
export function moveItem(story: Story, from: number, to: number): Story {
  const item = story.items[from];
  if (item === undefined || to < 0 || to > story.items.length || to === from || to === from + 1) {
    return story;
  }
  const items = story.items.filter((_, at) => at !== from);
  items.splice(to > from ? to - 1 : to, 0, item);
  return withItems(story, items);
}

/** Takes the item at `index` out: a step is set aside, a title is dropped. */
export function removeItem(story: Story, index: number): Story {
  const item = story.items[index];
  if (item === undefined) {
    return story;
  }
  return {
    ...story,
    items: story.items.filter((_, at) => at !== index),
    removed: item.type === "step" ? [...story.removed, item.ref] : story.removed,
  };
}

/** Shows a step set aside again, right after the shown step recorded last before it (first, when none). */
export function restoreStep(story: Story, ref: number): Story {
  if (!story.removed.includes(ref)) {
    return story;
  }
  let at = 0;
  let closest = -1;
  for (const [index, item] of story.items.entries()) {
    if (item.type === "step" && item.ref < ref && item.ref > closest) {
      closest = item.ref;
      at = index + 1;
    }
  }
  const items = [...story.items];
  items.splice(at, 0, { type: "step", ref });
  return { ...story, items, removed: story.removed.filter((one) => one !== ref) };
}

/** Puts a new part's title before the item at `index`. */
export function addSection(story: Story, index: number, id: string, title: string): Story {
  const items = [...story.items];
  items.splice(Math.max(0, Math.min(index, items.length)), 0, { type: "section", id, title });
  return withItems(story, items);
}

/** One title per page the steps visit, before the first step on it; the titles already there are dropped. */
export function splitByPage(
  story: Story,
  steps: readonly Step[],
  titleOf: (step: Step) => string,
): Story {
  const items: StoryItem[] = [];
  let page: string | null = null;
  for (const item of shownSteps(story)) {
    const step = steps[item.ref];
    const path = step === undefined ? "" : pageOf(step.url);
    if (step !== undefined && path !== page) {
      page = path;
      items.push({ type: "section", id: `page-${String(items.length)}`, title: titleOf(step) });
    }
    items.push(item);
  }
  return withItems(story, items);
}

/** Changes what the person wrote of the step `ref`; an empty text, or `undefined`, takes it away. */
export function editStep(
  story: Story,
  ref: number,
  change: { readonly title?: string; readonly comment?: string; readonly phase?: Phase | null },
): Story {
  return withItems(
    story,
    story.items.map((item) => {
      if (item.type !== "step" || item.ref !== ref) {
        return item;
      }
      const { title, comment, phase, ...step } = item;
      const nextTitle = "title" in change ? text(change.title, TITLE_LIMIT) : title;
      const nextComment = "comment" in change ? text(change.comment, COMMENT_LIMIT) : comment;
      const nextPhase = "phase" in change ? (change.phase ?? undefined) : phase;
      return {
        ...step,
        ...(nextTitle === undefined ? {} : { title: nextTitle }),
        ...(nextComment === undefined ? {} : { comment: nextComment }),
        ...(nextPhase === undefined ? {} : { phase: nextPhase }),
      };
    }),
  );
}

/**
 * Gives the step `ref` the phase `phase` the person chose. A phase equal to the guess is not kept as chosen: the step
 * then follows the guess when the story changes around it.
 */
export function choosePhase(
  story: Story,
  steps: readonly Step[],
  ref: number,
  phase: Phase,
): Story {
  const guessed = guessPhases(story, steps).get(ref);
  return editStep(story, ref, { phase: phase === guessed ? null : phase });
}

/** An id for a new part's title, one past the largest of those the story holds. */
export function nextPartId(story: Story): string {
  const taken = story.items.flatMap((item) => {
    const number = item.type === "section" ? /^part-(\d+)$/u.exec(item.id)?.[1] : undefined;
    return number === undefined ? [] : [Number(number)];
  });
  return `part-${String(Math.max(0, ...taken) + 1)}`;
}

/** Renames the part `id`; an empty title keeps the one it had. */
export function renameSection(story: Story, id: string, title: string): Story {
  const named = text(title, TITLE_LIMIT);
  return named === undefined
    ? story
    : withItems(
        story,
        story.items.map((item) =>
          item.type === "section" && item.id === id ? { ...item, title: named } : item,
        ),
      );
}

/** Renames the scenario; an empty name goes back to the recorded one. */
export function retitle(story: Story, title: string): Story {
  return { ...story, title: text(title, TITLE_LIMIT) ?? null };
}

export function summarize(story: Story, summary: string): Story {
  return { ...story, summary: text(summary, COMMENT_LIMIT) ?? "" };
}
