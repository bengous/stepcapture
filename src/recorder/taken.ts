// What a step says of its element and its page, read as the tester acts, before the page changes: an expected
// result's as it is pointed at, since the page goes on while the tester writes it and may redraw or remove the element.
import { targetOf } from "../element/element.ts";
import type { ElementStepKind } from "../export/session.ts";
import { hidingRepeats, withoutRepeats } from "../mask/mask.ts";
import { rememberStep } from "../mask/remember.ts";
import { markStep } from "../screenshots/highlight-page.ts";
import { locator } from "../xpath/locate.ts";
import { pageAddress, shownAddress } from "./frame-address.ts";

/** Where a click landed in this frame's viewport; `null` for one a key sent, which has no place. */
export type Point = { readonly x: number; readonly y: number } | null;

/** The step's element described and marked for its frame at capture, and the page it is on. */
export function taken(kind: ElementStepKind, element: Element, point: Point, maskValues: boolean) {
  rememberStep(kind, element, maskValues);
  return {
    mark: markStep(element, point),
    url: pageAddress(globalThis.window),
    title: hidingRepeats(maskValues, () => withoutRepeats(document.title)),
    frameUrl: globalThis.window === globalThis.top ? null : shownAddress(location.href),
    target: targetOf(element, locator(element), maskValues),
  };
}
export type Taken = ReturnType<typeof taken>;
