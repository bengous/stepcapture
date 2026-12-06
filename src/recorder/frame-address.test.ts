import { describe, expect, test } from "bun:test";

import { pageAddress, shownAddress } from "./frame-address.ts";

interface Fake {
  location: { href: string; protocol: string };
  parent: Fake;
}

function frame(href: string, parent?: Fake): Fake {
  const made: Fake = {
    location: { href, protocol: `${href.split(":")[0] ?? ""}:` },
    parent: parent ?? (null as unknown as Fake),
  };
  made.parent = parent ?? made;
  return made;
}

/** A frame whose address throws when read, as one of another origin does. */
function foreign(): Fake {
  const made = frame("https://ads.example/");
  Object.defineProperty(made, "location", {
    get: () => {
      throw new DOMException("Blocked a frame", "SecurityError");
    },
  });
  return made;
}

describe("shownAddress", () => {
  test("a data: address keeps its media type only, any other stays whole", () => {
    expect(shownAddress("data:text/html;charset=utf-8,<p>Secret-123</p>")).toBe("data:text/html");
    expect(shownAddress("DATA:,Secret")).toBe("data:");
    expect(shownAddress("about:srcdoc")).toBe("about:srcdoc");
    expect(shownAddress("https://app.example/a?b=1")).toBe("https://app.example/a?b=1");
  });
});

describe("pageAddress", () => {
  test("a frame with no address of its own is on the page that made it, through nested ones", () => {
    const page = frame("https://app.example/edit");
    expect(pageAddress(frame("about:srcdoc", frame("about:blank", page)))).toBe(
      "https://app.example/edit",
    );
  });

  test("a frame with an address of its own is on it", () => {
    expect(pageAddress(frame("https://other.example/f", frame("https://app.example/")))).toBe(
      "https://other.example/f",
    );
  });

  test("a frame that may not read its parent keeps its own address, without throwing", () => {
    expect(pageAddress(frame("about:srcdoc", foreign()))).toBe("about:srcdoc");
  });

  test("a data: frame gives its media type, not its content", () => {
    expect(pageAddress(frame("data:text/html,<p>Secret-123</p>", foreign()))).toBe(
      "data:text/html",
    );
  });
});
