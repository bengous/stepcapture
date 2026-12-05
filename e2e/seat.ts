// A seat: the screen a shown browser opens on, the native keyboard and pointer that reach it, and what is read of
// it outside the browser (the system clipboard, a video). `e2e/live-check.ts` runs on one of two: the agentws
// session of a workstation (Wayland), or a virtual X screen (`e2e/x-seat.ts`), which a cloud session has.
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { $ } from "bun";

import { xSeat } from "./x-seat.ts";

export interface Seat {
  readonly name: "agentws" | "x";
  /** What the browser's environment and command line need to open on this seat. */
  readonly env: Readonly<Record<string, string>>;
  readonly args: readonly string[];
  /** Presses one key by its X keysym name, which is also the name agentws takes. */
  readonly press: (key: "Return" | "Tab" | "Escape" | "Down") => Promise<void>;
  /** Presses Alt+Shift+`letter`, as the extension's shortcuts are. */
  readonly shortcut: (letter: string) => Promise<void>;
  readonly type: (text: string) => Promise<void>;
  /** Moves the pointer to a position on the screen. */
  readonly move: (x: number, y: number) => Promise<void>;
  readonly click: (x: number, y: number) => Promise<void>;
  /** The types the system clipboard offers, one per line. */
  readonly clipboardTypes: () => Promise<string>;
  readonly clipboardText: () => Promise<string>;
  /** Films the screen into `output` (MP4) until the returned function is called. */
  readonly record: (output: string) => Promise<() => Promise<void>>;
  readonly close: () => Promise<void>;
}

async function key(...args: string[]): Promise<void> {
  await $`agentws key ${args}`.quiet();
}

/** The agentws session, started when it is not running: sway, with `agentws` for the input and `grim`, `wl-paste`. */
async function agentwsSeat(): Promise<Seat> {
  if (!(await $`agentws status`.text()).includes("sway: running")) {
    await $`agentws up`.quiet();
  }
  const display = /WAYLAND_DISPLAY=(\S+)/u.exec(await $`agentws env`.text())?.[1];
  if (display === undefined) {
    throw new Error("agentws gave no WAYLAND_DISPLAY.");
  }
  return {
    name: "agentws",
    env: { WAYLAND_DISPLAY: display, DISPLAY: "" },
    args: ["--ozone-platform=wayland"],
    press: (name) => key("-k", name),
    shortcut: (letter) => key("-M", "alt", "-M", "shift", "-k", letter, "-m", "shift", "-m", "alt"),
    async type(text) {
      await $`agentws type ${text}`.quiet();
    },
    async move(x, y) {
      await $`agentws move ${Math.round(x)} ${Math.round(y)}`.quiet();
    },
    async click(x, y) {
      await $`agentws click ${Math.round(x)} ${Math.round(y)}`.quiet();
    },
    clipboardTypes: () => $`bash -c ${'eval "$(agentws env)"; wl-paste -l'}`.nothrow().text(),
    clipboardText: () =>
      $`bash -c ${'eval "$(agentws env)"; wl-paste -t text/plain'}`.nothrow().text(),
    /** Grabs the session as JPEG frames until stopped, then joins them into an MP4 at their real pace. */
    async record(output) {
      const frames = await mkdtemp(join(tmpdir(), "stepcapture-frames-"));
      const grabber = Bun.spawn(
        [
          "bash",
          "-c",
          'eval "$(agentws env)"; while [ ! -f "$0/stop" ]; do grim -t jpeg -q 80 "$0/$(date +%s%N).jpg"; done',
          frames,
        ],
        { env: process.env },
      );
      return async () => {
        await writeFile(join(frames, "stop"), "");
        await grabber.exited;
        const names = (await readdir(frames)).filter((name) => name.endsWith(".jpg")).toSorted();
        const times = names.map((name) => Number(name.slice(0, -4)) / 1e9);
        const list = names.flatMap((name, index) => {
          const next = times[index + 1];
          const current = times[index] ?? 0;
          return [
            `file '${join(frames, name)}'`,
            `duration ${(next === undefined ? 0.5 : next - current).toFixed(4)}`,
          ];
        });
        await writeFile(join(frames, "list.txt"), `${list.join("\n")}\n`);
        await $`ffmpeg -loglevel error -y -f concat -safe 0 -i ${join(frames, "list.txt")} -vf scale=1600:-2,fps=25,format=yuv420p -c:v libx264 -crf 24 -movflags +faststart ${output}`;
        await rm(frames, { recursive: true, force: true });
      };
    },
    // The session outlives the check: the next run finds it running.
    close: () => Promise.resolve(),
  };
}

/**
 * The seat asked for by name, else the agentws session where `agentws` is installed, else a virtual X screen.
 */
export async function seatFor(asked: string | null): Promise<Seat> {
  const name = asked ?? (Bun.which("agentws") === null ? "x" : "agentws");
  if (name === "agentws") {
    return await agentwsSeat();
  }
  if (name === "x") {
    if (Bun.which("Xvfb") === null) {
      throw new Error("No seat: neither agentws nor Xvfb is installed.");
    }
    return await xSeat();
  }
  throw new Error(`Unknown seat "${name}": agentws or x.`);
}
