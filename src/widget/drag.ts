// A press on the widget: a click when it stays put, a drag once it moves, which carries the widget under the pointer
// and, on release, gives where it was dropped and how fast it was thrown.
import type { Point, Size } from "./snap.ts";

/** A press that moves farther than this is a drag, not a click. */
const DRAG_PX = 5;
/** The speed of a throw is read over the last moves within this time. */
const SPEED_WINDOW_MS = 90;

export interface Draggable {
  /** Where the widget stands, its top left corner in the viewport. */
  readonly at: () => Point;
  readonly moveTo: (point: Point) => void;
  readonly size: () => Size;
  readonly viewport: () => Size;
  readonly lifted: (on: boolean) => void;
  /** The drag ended at `point`, moving at `velocity` in CSS pixels per millisecond. */
  readonly dropped: (point: Point, velocity: Point) => void;
}

interface Moment {
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

interface Press {
  readonly id: number;
  readonly start: Moment;
  readonly from: Point;
  dragging: boolean;
  moves: readonly Moment[];
}

const momentOf = (event: PointerEvent): Moment => ({
  x: event.clientX,
  y: event.clientY,
  at: event.timeStamp,
});

const within = (value: number, high: number): number =>
  Math.min(Math.max(value, 0), Math.max(0, high));

/** The presses on the widget, followed on `capture`, the element that keeps the pointer while it moves. */
export class Drag {
  private press: Press | null = null;
  private dragged = false;

  constructor(
    private readonly capture: Element,
    private readonly widget: Draggable,
  ) {}

  /** Whether a drag is under way. */
  get dragging(): boolean {
    return this.press?.dragging === true;
  }

  down(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    const start = momentOf(event);
    this.press = {
      id: event.pointerId,
      start,
      from: this.widget.at(),
      dragging: false,
      moves: [start],
    };
    this.dragged = false;
    this.capture.setPointerCapture(event.pointerId);
  }

  move(event: PointerEvent): void {
    const { press } = this;
    if (press?.id !== event.pointerId) {
      return;
    }
    const now = momentOf(event);
    const dx = now.x - press.start.x;
    const dy = now.y - press.start.y;
    if (!press.dragging && Math.hypot(dx, dy) < DRAG_PX) {
      return;
    }
    if (!press.dragging) {
      press.dragging = true;
      this.widget.lifted(true);
    }
    press.moves = [...press.moves, now].filter(({ at }) => now.at - at <= SPEED_WINDOW_MS);
    const { width, height } = this.widget.viewport();
    const own = this.widget.size();
    this.widget.moveTo({
      left: within(press.from.left + dx, width - own.width),
      top: within(press.from.top + dy, height - own.height),
    });
  }

  /** Ends the press: a drag drops the widget, thrown at the speed of its last moves unless the browser cancelled it. */
  up(event: PointerEvent): void {
    const ended = this.press;
    if (ended?.id !== event.pointerId) {
      return;
    }
    this.press = null;
    if (this.capture.hasPointerCapture(event.pointerId)) {
      this.capture.releasePointerCapture(event.pointerId);
    }
    if (!ended.dragging) {
      return;
    }
    this.dragged = true;
    this.widget.lifted(false);
    const first = ended.moves[0] ?? ended.start;
    const elapsed = event.timeStamp - first.at;
    const thrown = event.type === "pointerup" && elapsed > 0;
    this.widget.dropped(
      this.widget.at(),
      thrown
        ? { left: (event.clientX - first.x) / elapsed, top: (event.clientY - first.y) / elapsed }
        : { left: 0, top: 0 },
    );
  }

  /** Whether the click that ends a press is to be ignored, since the press was a drag; asked once per click. */
  wasDrag(): boolean {
    const was = this.dragged;
    this.dragged = false;
    return was;
  }
}
