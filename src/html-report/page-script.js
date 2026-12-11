// A Bun macro (imported `with { type: "macro" }`): it runs when the bundler, or Bun's test runner, reads the module
// that imports it, and leaves there, as literals, the page's script, bundled from `editor/main.ts`, and the SHA-256
// of its text, which the page's policy allows. A macro cannot call `Bun.build`, which waits on the bundler that
// waits on the macro: it runs `bun build` as a command.
//
// The script is written inside a `<script>` element, which `</script` in its text would end: it is written
// `<\/script`, the same text in JavaScript; `<!--` would change how the element is read, and is refused. The script
// holds no zod, whose schemas evaluate strings unless set `jitless`, which the page's policy refuses.

/** The page's script and its hash. */
export function pageScript() {
  const entry = new URL("editor/main.ts", import.meta.url).pathname;
  const built = Bun.spawnSync(
    [process.execPath, "build", entry, "--target=browser", "--format=iife"],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (!built.success) {
    throw new Error(`The report's script did not build: ${built.stderr.toString()}`);
  }
  const code = built.stdout.toString().replaceAll(/<\/(script)/giu, "<\\/$1");
  if (code.includes("<!--")) {
    throw new Error("The report's script holds `<!--`, which would change its element.");
  }
  if (/\bzod\b|ZodError/u.test(code)) {
    throw new Error("The report's script holds zod.");
  }
  const hash = new Bun.CryptoHasher("sha256").update(code).digest("base64");
  return { code, hash };
}
