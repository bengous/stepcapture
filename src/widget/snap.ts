// Where the widget goes as the tester drops or throws it: against the nearest edge of the viewport, into a corner when it
// lands near one, along its throw. A place is kept as fractions of the room the viewport leaves around the widget, so
// that it keeps its edge as the window is resized or the widget opens and folds.
import type { WidgetPlace } from "../messages.ts";

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly left: number;
  readonly top: number;
}

/** The gap the widget keeps from the edges of the viewport, in CSS pixels. */
export const EDGE_GAP_PX = 12;
/** Within this distance of a corner along its edge, a widget dropped on that edge goes into the corner. */
export const CORNER_PX = 64;
/** A throw carries the widget as far as it would go in this time at the speed it was released at. */
export const THROW_MS = 140;
/** The farthest a throw carries it, in CSS pixels. */
export const THROW_MAX_PX = 600;

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

const carried = (speed: number): number => clamp(speed * THROW_MS, -THROW_MAX_PX, THROW_MAX_PX);

function room(size: Size, viewport: Size): Size {
  return {
    width: Math.max(0, viewport.width - size.width - 2 * EDGE_GAP_PX),
    height: Math.max(0, viewport.height - size.height - 2 * EDGE_GAP_PX),
  };
}

/** Where a widget of `size` stands in the viewport, its top left corner in CSS pixels. */
export function pointOf(place: Pick<WidgetPlace, "x" | "y">, size: Size, viewport: Size): Point {
  const { width, height } = room(size, viewport);
  return {
    left: EDGE_GAP_PX + clamp(place.x, 0, 1) * width,
    top: EDGE_GAP_PX + clamp(place.y, 0, 1) * height,
  };
}

/** The place of a widget whose top left corner stands at `point`, kept inside the viewport. */
export function placeOf(point: Point, size: Size, viewport: Size): Pick<WidgetPlace, "x" | "y"> {
  const { width, height } = room(size, viewport);
  return {
    x: width === 0 ? 1 : clamp((point.left - EDGE_GAP_PX) / width, 0, 1),
    y: height === 0 ? 1 : clamp((point.top - EDGE_GAP_PX) / height, 0, 1),
  };
}

/**
 * Where a widget released at `point`, moving at `velocity` (CSS pixels per millisecond), comes to rest: carried along
 * its throw, then against the nearest edge, and into the corner of that edge when it lands within `CORNER_PX` of it.
 */
export function snapped(
  point: Point,
  velocity: Point,
  size: Size,
  viewport: Size,
): Pick<WidgetPlace, "x" | "y"> {
  const landed = placeOf(
    { left: point.left + carried(velocity.left), top: point.top + carried(velocity.top) },
    size,
    viewport,
  );
  const { width, height } = room(size, viewport);
  const distances = [
    { axis: "x", to: 0, away: landed.x * width },
    { axis: "x", to: 1, away: (1 - landed.x) * width },
    { axis: "y", to: 0, away: landed.y * height },
    { axis: "y", to: 1, away: (1 - landed.y) * height },
  ] as const;
  const nearest = distances.reduce((best, one) => (one.away < best.away ? one : best));
  const along = nearest.axis === "x" ? "y" : "x";
  const span = along === "x" ? width : height;
  const at = landed[along];
  const cornered = at * span <= CORNER_PX ? 0 : (1 - at) * span <= CORNER_PX ? 1 : at;
  return nearest.axis === "x" ? { x: nearest.to, y: cornered } : { x: cornered, y: nearest.to };
}

/** Where an arrow key sends the widget: against the edge it points to, the other way kept. */
export function nudged(
  place: Pick<WidgetPlace, "x" | "y">,
  key: string,
): Pick<WidgetPlace, "x" | "y"> | null {
  switch (key) {
    case "ArrowLeft":
      return { ...place, x: 0 };
    case "ArrowRight":
      return { ...place, x: 1 };
    case "ArrowUp":
      return { ...place, y: 0 };
    case "ArrowDown":
      return { ...place, y: 1 };
    default:
      return null;
  }
}
