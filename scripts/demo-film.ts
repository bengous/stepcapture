// What `scripts/demo.ts` films and shows around the run: the film of the screen, the captions timed on it, the page
// that shows the `steps.md` an agent reads, and the GIF cut from the film.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { $ } from "bun";

import type { Seat } from "../e2e/seat.ts";

/** The browser window in CSS pixels, drawn at `SCALE` so that its text reads in the GIF at the README's width. */
export const WINDOW = { width: 1024, height: 720 };
export const SCALE = 1.25;
/** The window as the screen shows it, filmed whole. */
const FILMED = { width: WINDOW.width * SCALE, height: WINDOW.height * SCALE };
const GIF_WIDTH = 960;
const GIF_FPS = 8;
/** The band under the film where the captions are written, so that they hide nothing the page shows. */
const STRIP = 48;

export interface Film {
  readonly path: string;
  /** Shows `text` under the film from now until the next caption. */
  readonly caption: (text: string) => void;
  /**
   * Shows, from now until the next call, the part of the window around `box` (screen pixels, the window's corner at
   * 0,0) enlarged `by` times; `null` shows the whole window again.
   */
  readonly zoom: (box: Box | null, by?: number) => void;
  readonly stop: () => Promise<void>;
  /** Cuts the film to a captioned GIF at `output`, once stopped; gives its size in bytes and length in seconds. */
  readonly gif: (output: string) => Promise<{ bytes: number; seconds: number }>;
}

interface Caption {
  readonly from: number;
  to: number;
  readonly text: string;
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A part of the film, from `from` seconds on, cropped to `crop` (fractions of the window) or whole. */
interface Shot {
  readonly from: number;
  readonly crop: Box | null;
}

/** Starts filming into `path`: the window straight from the X screen on that seat; agentws films its whole session. */
async function filming(seat: Seat, path: string): Promise<() => Promise<void>> {
  const display = seat.env["DISPLAY"];
  if (seat.name !== "x" || display === undefined) {
    return await seat.record(path);
  }
  const size = `${String(FILMED.width)}x${String(FILMED.height)}`;
  const grabber = Bun.spawn(
    ["ffmpeg", "-loglevel", "error", "-y", "-f", "x11grab", "-framerate", "25"]
      .concat(["-video_size", size, "-i", `${display}+0,0`])
      .concat(["-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv444p", path]),
    { stdin: "pipe", stdout: "ignore", stderr: "inherit" },
  );
  return async () => {
    // ffmpeg ends its file properly on "q".
    grabber.stdin.write("q");
    await grabber.stdin.end();
    await grabber.exited;
  };
}

/** Films the window from now on, with the captions and the zooms the run asks for. */
export async function film(seat: Seat, folder: string): Promise<Film> {
  const path = join(folder, "run.mp4");
  const stop = await filming(seat, path);
  const from = performance.now();
  const elapsed = (): number => (performance.now() - from) / 1000;
  const captions: Caption[] = [];
  const shots: Shot[] = [{ from: 0, crop: null }];
  let end = 0;

  function caption(text: string): void {
    const now = elapsed();
    const last = captions.at(-1);
    if (last !== undefined && last.to > now) {
      last.to = now;
    }
    captions.push({ from: now, to: Number.POSITIVE_INFINITY, text });
  }

  /** The window's part of the same shape around `box`, `by` times smaller, kept inside the window. */
  function zoom(box: Box | null, by = 1.6): void {
    if (box === null) {
      shots.push({ from: elapsed(), crop: null });
      return;
    }
    const width = 1 / by;
    const centre = (start: number, size: number, whole: number): number =>
      Math.min(Math.max((start + size / 2) / whole - width / 2, 0), 1 - width);
    shots.push({
      from: elapsed(),
      crop: {
        x: centre(box.x, box.width, FILMED.width),
        y: centre(box.y, box.height, FILMED.height),
        width,
        height: width,
      },
    });
  }

  return {
    path,
    caption,
    zoom,
    async stop() {
      end = elapsed();
      await stop();
    },
    gif: (output) => gif(path, folder, { captions, shots }, end, output),
  };
}

/** The film cut into its shots, each cropped as it asks and brought back to the window's size, joined again. */
function cut(shots: readonly Shot[], end: number): string {
  const size = `${String(FILMED.width)}:${String(FILMED.height)}`;
  const parts = shots.map(({ from, crop }, index) => {
    const to = Math.min(shots[index + 1]?.from ?? end, end);
    const trim = `trim=start=${from.toFixed(2)}:end=${to.toFixed(2)},setpts=PTS-STARTPTS`;
    const framed =
      crop === null
        ? ""
        : `,crop=iw*${crop.width.toFixed(4)}:ih*${crop.height.toFixed(4)}:iw*${crop.x.toFixed(4)}:ih*${crop.y.toFixed(4)},scale=${size}:flags=lanczos`;
    return `[s${String(index)}]${trim}${framed}[p${String(index)}]`;
  });
  const names = shots.map((_, index) => `[s${String(index)}]`).join("");
  const joined = shots.map((_, index) => `[p${String(index)}]`).join("");
  return `[0:v]split=${String(shots.length)}${names};${parts.join(";")};${joined}concat=n=${String(shots.length)}:v=1:a=0`;
}

async function gif(
  path: string,
  folder: string,
  { captions, shots }: { captions: readonly Caption[]; shots: readonly Shot[] },
  end: number,
  output: string,
): Promise<{ bytes: number; seconds: number }> {
  // Each caption is drawn from a file of its own, so that its text needs no escaping in the filter graph.
  const drawn: string[] = [];
  for (const [index, { from: shown, to, text }] of captions.entries()) {
    const file = join(folder, `caption-${String(index)}.txt`);
    await writeFile(file, text);
    const when = `between(t\\,${shown.toFixed(2)}\\,${Math.min(to, end).toFixed(2)})`;
    drawn.push(
      `drawtext=textfile=${file}:font=Inter:fontsize=21:fontcolor=white:x=(w-text_w)/2:y=h-${String(STRIP)}+(${String(STRIP)}-text_h)/2:enable=${when}`,
    );
  }
  const scale = `scale=${String(GIF_WIDTH)}:-2:flags=lanczos,fps=${String(GIF_FPS)},pad=iw:ih+${String(STRIP)}:0:0:color=0x212529`;
  const palette =
    "split[a][b];[a]palettegen=stats_mode=diff:max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle";
  const graph = `${cut(shots, end)},${[scale, ...drawn, palette].join(",")}`;
  await $`ffmpeg -loglevel error -y -i ${path} -filter_complex ${graph} -loop 0 ${output}`;
  return { bytes: (await Bun.file(output).arrayBuffer()).byteLength, seconds: end };
}

const escape = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** `steps.md` as an agent reads it, from the step whose heading holds `from` on, in a font that reads in the GIF. */
export function agentPage(markdown: string, from: string): string {
  const heading = markdown
    .split("\n")
    .find((line) => line.startsWith("## Step") && line.includes(from));
  const steps = markdown.slice(Math.max(0, markdown.indexOf(heading ?? "## Step 1")));
  return `<!doctype html><html><head><title>steps.md</title><style>body{margin:0;background:#f6f4ee;color:#1f2328}
header{background:#2b2d31;color:#fff;padding:10px 16px;font:600 15px system-ui,sans-serif}
pre{margin:0;padding:14px 18px;font:14px/1.5 ui-monospace,monospace;white-space:pre-wrap}</style></head>
<body><header>steps.md, in the zip: what the agent writing the automated test reads</header><pre>${escape(steps)}</pre></body></html>`;
}
