// What `scripts/demo.ts` films and shows around the run: the film of the screen, the captions timed on it, the two
// pages that show the export and the card, and the GIF cut from the film.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { $ } from "bun";

import type { Seat } from "../e2e/seat.ts";

/** The browser window, filmed whole: the GIF is it at three quarters. */
export const WINDOW = { width: 1280, height: 800 };
const GIF_WIDTH = 960;
const GIF_FPS = 8;
/** The band under the film where the captions are written, so that they hide nothing the page shows. */
const STRIP = 44;

export interface Film {
  readonly path: string;
  /** Shows `text` under the film from now until the next caption. */
  readonly caption: (text: string) => void;
  readonly stop: () => Promise<void>;
  /** Cuts the film to a captioned GIF at `output`, once stopped; gives its size in bytes and length in seconds. */
  readonly gif: (output: string) => Promise<{ bytes: number; seconds: number }>;
}

interface Caption {
  readonly from: number;
  to: number;
  readonly text: string;
}

/** Films the window straight from the X screen on that seat, at its size; agentws films its whole session. */
export async function film(seat: Seat, folder: string): Promise<Film> {
  const path = join(folder, "run.mp4");
  const display = seat.env["DISPLAY"];
  let stop: () => Promise<void>;
  if (seat.name === "x" && display !== undefined) {
    const size = `${String(WINDOW.width)}x${String(WINDOW.height)}`;
    const grabber = Bun.spawn(
      ["ffmpeg", "-loglevel", "error", "-y", "-f", "x11grab", "-framerate", "25"]
        .concat(["-video_size", size, "-i", `${display}+0,0`])
        .concat(["-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv444p", path]),
      { stdin: "pipe", stdout: "ignore", stderr: "inherit" },
    );
    stop = async () => {
      // ffmpeg ends its file properly on "q".
      grabber.stdin.write("q");
      await grabber.stdin.end();
      await grabber.exited;
    };
  } else {
    stop = await seat.record(path);
  }
  const from = performance.now();
  const elapsed = (): number => (performance.now() - from) / 1000;
  const captions: Caption[] = [];
  let end = 0;

  function caption(text: string): void {
    const now = elapsed();
    const last = captions.at(-1);
    if (last !== undefined && last.to > now) {
      last.to = now;
    }
    captions.push({ from: now, to: Number.POSITIVE_INFINITY, text });
  }

  return {
    path,
    caption,
    async stop() {
      end = elapsed();
      await stop();
    },
    gif: (output) => gif(path, folder, captions, end, output),
  };
}

async function gif(
  path: string,
  folder: string,
  captions: readonly Caption[],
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
      `drawtext=textfile=${file}:font=Inter:fontsize=18:fontcolor=white:x=(w-text_w)/2:y=h-${String(STRIP)}+(${String(STRIP)}-text_h)/2:enable=${when}`,
    );
  }
  const scale = `scale=${String(GIF_WIDTH)}:-2:flags=lanczos,fps=${String(GIF_FPS)},pad=iw:ih+${String(STRIP)}:0:0:color=0x212529`;
  const palette =
    "split[a][b];[a]palettegen=stats_mode=diff:max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle";
  await $`ffmpeg -loglevel error -y -i ${path} -vf ${[scale, ...drawn, palette].join(",")} -loop 0 ${output}`;
  return { bytes: (await Bun.file(output).arrayBuffer()).byteLength, seconds: end };
}

const escape = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** The part of the step's screenshot around the field, enlarged so that its cover reads in the GIF. */
const ZOOM_BOX = { width: 560, height: 330 };
const ZOOM = 1.2;

const STYLE = `<style>body{margin:0;font:14px system-ui,sans-serif;background:#f1f3f5;color:#212529}
header{background:#343a40;color:#fff;padding:10px 16px;font-weight:600}
main{display:flex;gap:16px;padding:16px;height:calc(100vh - 72px)}
pre{margin:0;flex:1;overflow:hidden;background:#fff;border:1px solid #dee2e6;border-radius:6px;padding:12px;
font:12.5px/1.45 ui-monospace,monospace;white-space:pre-wrap}
figure{margin:0;flex:none;display:flex;flex-direction:column;gap:6px}
figure div{width:${String(ZOOM_BOX.width)}px;height:${String(ZOOM_BOX.height)}px;overflow:hidden;border:1px solid #dee2e6;border-radius:6px;background:#fff}
figure img{display:block;transform-origin:0 0}</style>`;

function page(title: string, heading: string, body: string): string {
  return `<!doctype html><html><head><title>${title}</title>${STYLE}</head><body><header>${heading}</header><main>${body}</main></body></html>`;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** `steps.md` beside the step's screenshot `image`, enlarged around `field` and its label, where they stood. */
export function exportPage(markdown: string, image: string, field: Box | null): string {
  const centre =
    field === null
      ? { x: WINDOW.width / 2, y: 300 }
      : { x: field.x + field.width * 0.15, y: field.y + field.height / 2 };
  const left = Math.max(0, centre.x * ZOOM - ZOOM_BOX.width / 2);
  const top = Math.max(0, centre.y * ZOOM - ZOOM_BOX.height / 2);
  const transform = `transform:translate(${String(-left)}px,${String(-top)}px) scale(${String(ZOOM)})`;
  return page(
    "steps.md",
    "The zip: steps.md for the agent, and a screenshot per step",
    `<pre>${escape(markdown)}</pre><figure><div><img src="/step.png" alt="" style="${transform}"></div><figcaption>${escape(image)}: the typed name is covered</figcaption></figure>`,
  );
}

/** The card's text as pasted, without its DOM block. */
export function cardPage(card: string): string {
  return page(
    "Element card",
    "Pasted in the conversation with the agent",
    `<pre>${escape(card.split("```html")[0] ?? card)}</pre>`,
  );
}
