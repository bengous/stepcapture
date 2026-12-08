// The moments a capture may be taken, at most one every so often (Chrome refuses more than two captureVisibleTab
// calls per second), given to the captures waiting by when they were asked for, earliest first: not by when they came
// to wait. A capture taken again once a view transition ends, asked for with its step, then goes before the captures
// of the steps that came during the transition, and shows its step's page before the tester moves on.

interface Turn {
  readonly asked: number;
  readonly go: () => void;
}

/** A `slot(asked)` that resolves at a moment a capture may be taken, `spacingMs` after the one before at least. */
export function turnsSpaced(spacingMs: number): (asked: number) => Promise<void> {
  const waiting: Turn[] = [];
  let nextAt = 0;
  let serving: ReturnType<typeof setTimeout> | null = null;
  const serve = (): void => {
    if (serving !== null || waiting.length === 0) {
      return;
    }
    serving = setTimeout(
      () => {
        serving = null;
        waiting.sort((one, other) => one.asked - other.asked);
        const turn = waiting.shift();
        if (turn !== undefined) {
          nextAt = Date.now() + spacingMs;
          turn.go();
        }
        serve();
      },
      Math.max(0, nextAt - Date.now()),
    );
  };
  return (asked) =>
    new Promise((go) => {
      waiting.push({ asked, go });
      serve();
    });
}
