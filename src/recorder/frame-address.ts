// The addresses a step gives of where it was recorded. A frame with no address of its own (`about:blank`, `srcdoc`)
// is part of the page that made it, which it can read when it shares its origin; a sandboxed frame without
// `allow-same-origin` cannot, and reading its parent's address throws there. A `data:` frame's address holds its
// whole content, which may hold what the tester typed: a step keeps only its media type.

/** What a step keeps of the address `href`: a `data:` address cut to its media type, any other whole. */
export function shownAddress(href: string): string {
  if (!href.toLowerCase().startsWith("data:")) {
    return href;
  }
  const type = href.slice("data:".length).split(/[;,]/u)[0] ?? "";
  return `data:${type}`;
}

interface Framed {
  readonly location: { readonly href: string; readonly protocol: string };
  readonly parent: Framed;
}

/**
 * The address of the page a step in the frame showing `view` is on: the frame's own, or, for a frame with no address
 * of its own, that of the nearest frame around it that has one and that it may read.
 */
export function pageAddress(view: Framed): string {
  let shown = view;
  try {
    while (shown.location.protocol === "about:" && shown.parent !== shown) {
      // Read before it is kept: the address of a parent of another origin throws.
      void shown.parent.location.href;
      shown = shown.parent;
    }
  } catch {
    // A sandboxed frame, or one inside a frame of another origin: its own address stands.
  }
  return shownAddress(shown.location.href);
}
