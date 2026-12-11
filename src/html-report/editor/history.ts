// The story as the person changes it, with what "Annuler" and "Rétablir" go back and forth through. A story is never
// changed in place (`../story.ts` makes a new one for each change), so going back is taking the previous one again,
// and the page has changes to save while its story is not the one last saved.
import type { Story } from "../story.ts";

/** How many changes "Annuler" can go back through. */
export const UNDO_DEPTH = 500;

/** A change as "Annuler" and "Rétablir" name it, and the story on its other side. */
interface Entry {
  readonly label: string;
  readonly story: Story;
}

export interface History {
  readonly story: Story;
  /** Whether the story differs from the one last saved, or opened. */
  readonly dirty: boolean;
  /** What "Annuler" would undo, `null` when nothing. */
  readonly undoable: string | null;
  readonly redoable: string | null;
  /**
   * Takes `next`, named `label`; `false` when it says what the story says already, which changes nothing. Changes of
   * one `group` in a row, the letters typed in one field, are undone as one.
   */
  apply: (label: string, next: Story, group?: string) => boolean;
  /** Goes back one change; what it undid, `null` when nothing. */
  undo: () => string | null;
  redo: () => string | null;
  /** `story` is the one saved: one the person made before the save, which they may have changed since. */
  saved: (story: Story) => void;
}

/** Puts `entry` last in `back`, dropping the first beyond `UNDO_DEPTH`. */
function keep(back: Entry[], entry: Entry): void {
  back.push(entry);
  if (back.length > UNDO_DEPTH) {
    back.shift();
  }
}

export function history(opened: Story): History {
  let story = opened;
  let saved = opened;
  const back: Entry[] = [];
  const ahead: Entry[] = [];
  /** The group of the last change taken, while nothing else has happened since. */
  let lastGroup: string | undefined;
  const travel = (from: Entry[], to: Entry[]): string | null => {
    lastGroup = undefined;
    const entry = from.pop();
    if (entry === undefined) {
      return null;
    }
    to.push({ label: entry.label, story });
    story = entry.story;
    return entry.label;
  };
  return {
    get story() {
      return story;
    },
    get dirty() {
      return story !== saved;
    },
    get undoable() {
      return back.at(-1)?.label ?? null;
    },
    get redoable() {
      return ahead.at(-1)?.label ?? null;
    },
    apply: (label, next, group) => {
      if (next === story || JSON.stringify(next) === JSON.stringify(story)) {
        return false;
      }
      if (group === undefined || group !== lastGroup) {
        keep(back, { label, story });
      }
      lastGroup = group;
      ahead.length = 0;
      story = next;
      return true;
    },
    undo: () => travel(back, ahead),
    redo: () => travel(ahead, back),
    saved: (written) => {
      saved = written;
    },
  };
}
