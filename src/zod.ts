// zod for the service worker, configured before any schema exists.
import { z } from "zod";

// Without it zod compiles its parsers with `new Function`, which the extension CSP refuses and reports.
z.config({ jitless: true });

export { z };
