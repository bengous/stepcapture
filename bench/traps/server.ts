// Serves the trap pages on the loopback. One port, two host names: a page loaded from 127.0.0.1 that embeds
// `localhost` gets a frame of another origin, as `e2e/kit.ts` does for its `/masked` page.
import { pages } from "./index.ts";

export interface Traps {
  readonly server: Bun.Server<undefined>;
  /** `http://127.0.0.1:PORT`: where a scenario starts. */
  readonly origin: string;
}

export function startTraps(port = 0): Traps {
  const server = Bun.serve({
    port,
    fetch(request) {
      const url = new URL(request.url);
      const page = pages.get(url.pathname);
      if (page === undefined) {
        return new Response("", { status: 404 });
      }
      const other = `http://localhost:${url.port}`;
      return new Response(
        typeof page === "string" ? page : page({ other, query: url.searchParams }),
        {
          headers: { "content-type": "text/html; charset=utf-8" },
        },
      );
    },
  });
  return { server, origin: `http://127.0.0.1:${String(server.port)}` };
}
