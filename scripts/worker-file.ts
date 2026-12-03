import type { WorkerBuild } from "../src/manifest.ts";

/**
 * The file name and the build number that follow the service worker's code. A browser registers a worker again only
 * when the manifest version differs from the one it registered, and asked to register the script URL it holds, it
 * keeps its code (the Register algorithm of the Service Worker specification). An extension replaced in its folder
 * would run its old worker under an unchanged file name, and none under a new name with an unchanged version.
 */
export function workerBuild(code: string): WorkerBuild {
  const hash = new Bun.CryptoHasher("sha256").update(code).digest("hex");
  return {
    file: `background-${hash.slice(0, 8)}.js`,
    number: Number.parseInt(hash.slice(0, 4), 16),
  };
}
