// A recording as the service worker keeps it in `chrome.storage.local` and as `steps.json` exports it: the field
// names and their values are the export format agents read. The schemas are what the service worker accepts from a
// page and from storage; the types come from them.

import type { Target } from "../element/element.ts";
import { z } from "../zod.ts";

/** `T` with every property and array read-only, all the way down. */
export type Immutable<T> = T extends readonly (infer Item)[]
  ? readonly Immutable<Item>[]
  : T extends object
    ? { readonly [Key in keyof T]: Immutable<T[Key]> }
    : T;

const ShotKeySchema = z.templateLiteral(["shot:", z.string()]);
export type ShotKey = z.infer<typeof ShotKeySchema>;

export function isShotKey(key: string): key is ShotKey {
  return key.startsWith("shot:");
}

const DescriptionSchema = z.object({
  tag: z.string(),
  role: z.string(),
  name: z.string(),
  label: z.string(),
  text: z.string(),
  heading: z.string(),
  openingTag: z.string(),
});

const RankedXPathSchema = z.object({
  xpath: z.string(),
  basis: z.enum([
    "test-id",
    "id",
    "name",
    "label",
    "aria-label",
    "text",
    "placeholder",
    "attribute",
    "scoped",
    "rank",
    "path",
  ]),
  matches: z.number(),
});

// `satisfies` ties the schema to what `targetOf` builds: a field added to `Target` and missing here fails to compile.
export const TargetSchema = z.object({
  description: DescriptionSchema,
  xpaths: z.array(RankedXPathSchema),
  block: z.object({ container: z.string(), html: z.string() }),
  context: z.array(
    z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("dialog"),
        role: z.enum(["dialog", "alertdialog"]),
        name: z.string(),
        heading: z.string(),
      }),
      z.object({ kind: z.literal("form"), name: z.string(), heading: z.string() }),
      z.object({
        kind: z.literal("group"),
        role: z.enum(["group", "radiogroup"]),
        name: z.string(),
      }),
      z.object({
        kind: z.literal("list"),
        role: z.enum(["list", "listbox", "menu", "menubar", "tree", "tablist"]),
        name: z.string(),
        owner: z.object({ role: z.string(), name: z.string() }).nullable(),
        item: z.object({ index: z.number(), of: z.number().nullable(), text: z.string() }),
      }),
      z.object({
        kind: z.literal("table"),
        caption: z.string(),
        column: z.object({ index: z.number(), header: z.string() }),
        row: z
          .object({
            index: z.number(),
            of: z.number().nullable(),
            cells: z.array(z.object({ header: z.string(), text: z.string() })),
          })
          .nullable(),
      }),
    ]),
  ),
  state: z.object({
    text: z.string(),
    value: z.string().nullable(),
    checked: z.boolean().nullable(),
    disabled: z.boolean(),
    visible: z.boolean(),
  }),
}) satisfies z.ZodType<Target>;

const place = {
  url: z.string(),
  title: z.string(),
  frameUrl: z.string().nullable(),
  note: z.string(),
};

const NavigationDraftSchema = z.object({ ...place, kind: z.literal("navigate"), target: z.null() });

const ElementDraftSchema = z.object({
  ...place,
  kind: z.enum(["click", "fill", "select", "check", "submit", "expect"]),
  target: TargetSchema,
});

export const StepDraftSchema = z.union([NavigationDraftSchema, ElementDraftSchema]);

/** A point in CSS pixels of a viewport. */
export const PointSchema = z.object({ x: z.number(), y: z.number() });
/** The size of a viewport in CSS pixels. */
export const ViewportSchema = z.object({
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});

/**
 * Where the step's element is on its screenshot, measured as it was taken (`src/screenshots/highlight.ts`): `box` in
 * CSS pixels of the top frame's `viewport`, `point` where the click landed, placed again on that box. `seen` says
 * whether it is `visible` there, `covered` by another element, `gone` (removed, hidden or out of view), or
 * `unplaced` (in a frame whose place in the tab is unknown). `box` is `null` when it is gone or unplaced.
 */
const HighlightSchema = z.object({
  seen: z.enum(["visible", "covered", "gone", "unplaced"]),
  box: z
    .object({
      left: z.number(),
      top: z.number(),
      width: z.number().nonnegative(),
      height: z.number().nonnegative(),
    })
    .nullable(),
  point: PointSchema.nullable(),
  viewport: ViewportSchema,
});

// A recording stored before steps had `highlight` reads with none.
const FramingSchema = z.object({ highlight: HighlightSchema.nullable().default(null) });

/** What a step's capture gives: its screenshot's key in storage or why it has none, and where its element is on it. */
const ShotSchema = z.union([
  FramingSchema.extend({ shot: ShotKeySchema, shotError: z.null() }),
  FramingSchema.extend({ shot: z.null(), shotError: z.string() }),
]);

const StepSchema = StepDraftSchema.and(ShotSchema).and(z.object({ at: z.string() }));

export const SessionSchema = z
  .object({
    name: z.string(),
    startedAt: z.string(),
    maskValues: z.boolean(),
    tabId: z.number(),
    steps: z.array(StepSchema),
  })
  .and(
    z.union([
      z.object({ recording: z.literal(true), endedAt: z.null() }),
      z.object({ recording: z.literal(false), endedAt: z.string() }),
    ]),
  );

export type NavigationDraft = Immutable<z.infer<typeof NavigationDraftSchema>>;
export type ElementDraft = Immutable<z.infer<typeof ElementDraftSchema>>;
export type ElementStepKind = ElementDraft["kind"];

/** A step as the page or a navigation reports it, before the service worker dates it and takes its screenshot. */
export type StepDraft = NavigationDraft | ElementDraft;
export type Shot = Immutable<z.infer<typeof ShotSchema>>;
export type Step = Immutable<z.infer<typeof StepSchema>>;
export type Session = Immutable<z.infer<typeof SessionSchema>>;
export type Highlight = Immutable<z.infer<typeof HighlightSchema>>;
