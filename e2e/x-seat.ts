// A seat on a virtual X screen: `Xvfb` for the screen, the XTEST extension for native keys and pointer, the X
// selection for the clipboard, `ffmpeg` for the video. It needs nothing a Claude Code cloud session lacks, where
// there is no agentws: Xlib and XTEST are called through `bun:ffi`.
import { CString, dlopen, FFIType, type Pointer, toArrayBuffer } from "bun:ffi";

import type { Seat } from "./seat.ts";

const { i32, i64, ptr, u32, u64, u8 } = FFIType;

const WIDTH = 1920;
const HEIGHT = 1080;
/** The event Xlib hands over when a selection's owner has answered, and where its `property` field sits. */
const SELECTION_NOTIFY = 31;
const SELECTION_PROPERTY_OFFSET = 56;
/** What Xlib asks room for to hold any event: 24 longs. */
const EVENT_BYTES = 192;
/** A scratch keysym is given to a key before it is pressed; the browser needs the time to learn the new map. */
const REMAP_MS = 80;
const KEY_MS = 25;

function open() {
  const x11 = dlopen("libX11.so.6", {
    XOpenDisplay: { args: [ptr], returns: ptr },
    XCloseDisplay: { args: [ptr], returns: i32 },
    XSync: { args: [ptr, i32], returns: i32 },
    XStringToKeysym: { args: [ptr], returns: u64 },
    XKeysymToKeycode: { args: [ptr, u64], returns: u8 },
    XkbKeycodeToKeysym: { args: [ptr, u8, i32, i32], returns: u64 },
    XDisplayKeycodes: { args: [ptr, ptr, ptr], returns: i32 },
    XChangeKeyboardMapping: { args: [ptr, i32, i32, ptr, i32], returns: i32 },
    XInternAtom: { args: [ptr, ptr, i32], returns: u64 },
    XDefaultRootWindow: { args: [ptr], returns: u64 },
    XCreateSimpleWindow: { args: [ptr, u64, i32, i32, u32, u32, u32, u64, u64], returns: u64 },
    XConvertSelection: { args: [ptr, u64, u64, u64, u64, u64], returns: i32 },
    XPending: { args: [ptr], returns: i32 },
    XNextEvent: { args: [ptr, ptr], returns: i32 },
    XGetWindowProperty: {
      args: [ptr, u64, u64, i64, i64, i32, u64, ptr, ptr, ptr, ptr, ptr],
      returns: i32,
    },
    XGetAtomName: { args: [ptr, u64], returns: ptr },
    XFree: { args: [ptr], returns: i32 },
  });
  const xtst = dlopen("libXtst.so.6", {
    XTestFakeKeyEvent: { args: [ptr, u32, i32, u64], returns: i32 },
    XTestFakeMotionEvent: { args: [ptr, i32, i32, i32, u64], returns: i32 },
    XTestFakeButtonEvent: { args: [ptr, u32, i32, u64], returns: i32 },
  });
  return { ...x11.symbols, ...xtst.symbols };
}

const text = (value: string): Buffer => Buffer.from(`${value}\0`);

/** The keysym of a character: its code point for Latin-1, its code point in the Unicode range above. */
function keysymOf(character: string): number {
  const point = character.codePointAt(0) ?? 0;
  return point < 0x1_00 ? point : 0x0100_0000 + point;
}

/** Starts `Xvfb` on a display of its choosing and gives that display's name. */
async function startScreen(): Promise<{ display: string; stop: () => void }> {
  const server = Bun.spawn(
    [
      "Xvfb",
      "-displayfd",
      "1",
      "-screen",
      "0",
      `${String(WIDTH)}x${String(HEIGHT)}x24`,
      "-nolisten",
      "tcp",
    ],
    { stdout: "pipe", stderr: "ignore" },
  );
  const reader = server.stdout.getReader();
  let printed = "";
  while (!printed.includes("\n")) {
    const { done, value } = await reader.read();
    if (done) {
      throw new Error("Xvfb ended before it named its display.");
    }
    printed += new TextDecoder().decode(value);
  }
  reader.releaseLock();
  return {
    display: `:${printed.trim()}`,
    stop: () => {
      server.kill();
    },
  };
}

/** A shown Chromium on its own virtual X screen, with no window manager: the browser's window is the screen. */
export async function xSeat(): Promise<Seat> {
  const screen = await startScreen();
  const x = open();
  const display = x.XOpenDisplay(text(screen.display));
  if (display === null) {
    screen.stop();
    throw new Error(`No X display at ${screen.display}.`);
  }
  const flush = async (ms: number): Promise<void> => {
    x.XSync(display, 0);
    await Bun.sleep(ms);
  };
  const codeOf = (name: string): number =>
    x.XKeysymToKeycode(display, x.XStringToKeysym(text(name)));
  const symAt = (code: number, level: number): number =>
    Number(x.XkbKeycodeToKeysym(display, code, 0, level));

  async function tap(codes: readonly number[]): Promise<void> {
    for (const code of codes) {
      x.XTestFakeKeyEvent(display, code, 1, 0);
      await flush(KEY_MS);
    }
    for (const code of codes.toReversed()) {
      x.XTestFakeKeyEvent(display, code, 0, 0);
      await flush(KEY_MS);
    }
  }

  // A key no keysym is bound to, which takes each character the keyboard map does not hold ("é").
  const bounds = new Int32Array(2);
  x.XDisplayKeycodes(display, bounds.subarray(0, 1), bounds.subarray(1, 2));
  const [lowest = 8, highest = 255] = bounds;
  let scratch = 0;
  for (let code = highest; code >= lowest && scratch === 0; code -= 1) {
    if (symAt(code, 0) === 0 && symAt(code, 1) === 0) {
      scratch = code;
    }
  }
  if (scratch === 0) {
    throw new Error("The X keyboard map has no free key.");
  }

  async function typeCharacter(character: string): Promise<void> {
    const sym = keysymOf(character);
    const code = x.XKeysymToKeycode(display, sym);
    if (code !== 0 && symAt(code, 0) === sym) {
      await tap([code]);
    } else if (code !== 0 && symAt(code, 1) === sym) {
      await tap([codeOf("Shift_L"), code]);
    } else {
      x.XChangeKeyboardMapping(
        display,
        scratch,
        2,
        new BigUint64Array([BigInt(sym), BigInt(sym)]),
        1,
      );
      await flush(REMAP_MS);
      await tap([scratch]);
      await flush(REMAP_MS);
    }
  }

  const atom = (name: string): bigint => x.XInternAtom(display, text(name), 0);
  const requestor = x.XCreateSimpleWindow(
    display,
    x.XDefaultRootWindow(display),
    0,
    0,
    1,
    1,
    0,
    0,
    0,
  );
  const property = atom("STEPCAPTURE_SELECTION");

  /** What the clipboard's owner gives for `target`, with the width of its items in bits; `null` when it gives nothing. */
  async function selection(target: string): Promise<{ data: Uint8Array; format: number } | null> {
    x.XConvertSelection(display, atom("CLIPBOARD"), atom(target), property, requestor, 0);
    const event = new Uint8Array(EVENT_BYTES);
    const view = new DataView(event.buffer);
    for (let attempt = 0; attempt < 100; attempt += 1) {
      x.XSync(display, 0);
      while (x.XPending(display) > 0) {
        x.XNextEvent(display, event);
        if (view.getInt32(0, true) === SELECTION_NOTIFY) {
          if (view.getBigUint64(SELECTION_PROPERTY_OFFSET, true) === 0n) {
            return null;
          }
          const type = new BigUint64Array(1);
          const format = new Int32Array(1);
          const count = new BigUint64Array(1);
          const left = new BigUint64Array(1);
          const where = new BigUint64Array(1);
          x.XGetWindowProperty(
            display,
            requestor,
            property,
            0,
            0x100_0000,
            1,
            0,
            type,
            format,
            count,
            left,
            where,
          );
          const address = Number(where[0] ?? 0n);
          if (address === 0) {
            return null;
          }
          // Xlib hands 32-bit items over as C longs, 8 bytes each here.
          const width = format[0] === 32 ? 8 : (format[0] ?? 8) / 8;
          const bytes = Number(count[0] ?? 0n) * width;
          const data = new Uint8Array(toArrayBuffer(address as Pointer, 0, bytes).slice(0));
          x.XFree(address as Pointer);
          return { data, format: format[0] ?? 8 };
        }
      }
      await Bun.sleep(20);
    }
    return null;
  }

  function nameOf(one: bigint): string {
    const name = x.XGetAtomName(display, one);
    if (name === null) {
      return "";
    }
    const read = new CString(name).toString();
    x.XFree(name);
    return read;
  }

  return {
    name: "x",
    env: { DISPLAY: screen.display, WAYLAND_DISPLAY: "" },
    args: [
      "--ozone-platform=x11",
      // Xvfb has no GPU: without this switch, the browser's window can stay blank for seconds while the GPU process
      // gives up, and the page hears no pointer or click until it is drawn.
      "--disable-gpu",
      "--window-position=0,0",
      `--window-size=${String(WIDTH)},${String(HEIGHT)}`,
    ],
    press: (name) => tap([codeOf(name)]),
    shortcut: (letter) => tap([codeOf("Alt_L"), codeOf("Shift_L"), codeOf(letter)]),
    async type(typed) {
      for (const character of typed) {
        await typeCharacter(character);
      }
    },
    async move(left, top) {
      x.XTestFakeMotionEvent(display, -1, Math.round(left), Math.round(top), 0);
      await flush(KEY_MS);
    },
    async click(left, top) {
      x.XTestFakeMotionEvent(display, -1, Math.round(left), Math.round(top), 0);
      await flush(KEY_MS);
      x.XTestFakeButtonEvent(display, 1, 1, 0);
      await flush(KEY_MS);
      x.XTestFakeButtonEvent(display, 1, 0, 0);
      await flush(KEY_MS);
    },
    async clipboardTypes() {
      const targets = await selection("TARGETS");
      if (targets === null || targets.format !== 32) {
        return "";
      }
      const atoms = new BigUint64Array(targets.data.buffer, 0, targets.data.byteLength / 8);
      return Array.from(atoms, (one) => nameOf(one)).join("\n");
    },
    async clipboardText() {
      const held = await selection("UTF8_STRING");
      return held === null ? "" : new TextDecoder().decode(held.data);
    },
    record(output) {
      const grabber = Bun.spawn(
        [
          "ffmpeg",
          "-loglevel",
          "error",
          "-y",
          "-f",
          "x11grab",
          "-framerate",
          "25",
          "-video_size",
          `${String(WIDTH)}x${String(HEIGHT)}`,
          "-i",
          screen.display,
          "-vf",
          "scale=1600:-2,format=yuv420p",
          "-c:v",
          "libx264",
          "-crf",
          "24",
          "-movflags",
          "+faststart",
          output,
        ],
        { stdin: "pipe", stdout: "ignore", stderr: "inherit" },
      );
      return Promise.resolve(async () => {
        // ffmpeg ends its file properly on "q".
        grabber.stdin.write("q");
        await grabber.stdin.end();
        await grabber.exited;
      });
    },
    close() {
      x.XCloseDisplay(display);
      screen.stop();
      return Promise.resolve();
    },
  };
}
