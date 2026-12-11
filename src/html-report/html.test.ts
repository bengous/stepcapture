import { describe, expect, test } from "bun:test";

import { encodeHtml, escape, html, htmlText, imageDataUrl, scriptJson, trusted } from "./html.ts";

describe("html", () => {
  test("escapes every value that is not markup already", () => {
    const name = `"><script>alert('x')</script>&`;
    expect(htmlText(html`<p title="${name}">${name}</p>`)).toBe(
      '<p title="&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;&amp;">&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;&amp;</p>',
    );
  });

  test("keeps markup made by the engine, lists, numbers, and leaves nothing for an absent value", () => {
    const inner = html`<b>${"a<b"}</b>`;
    expect(
      htmlText(html`<p>${inner}${[1, " ", null, false, undefined, [html`<i>x</i>`]]}</p>`),
    ).toBe("<p><b>a&lt;b</b>1 <i>x</i></p>");
    expect(htmlText(trusted("<style>a{}</style>"))).toBe("<style>a{}</style>");
    expect(escape("plain")).toBe("plain");
  });

  test("takes a screenshot's data URL as it is, and refuses anything else as one", () => {
    const url = "data:image/png;base64,iVBORw0KGgo+/=";
    expect(htmlText(html`<img src="${imageDataUrl(url)}" />`)).toBe(`<img src="${url}" />`);
    expect(() => imageDataUrl('data:image/png;base64,AA" onerror="x')).toThrow();
    expect(() => imageDataUrl("https://example.org/a.png")).toThrow();
    expect(() => imageDataUrl("data:image/svg+xml;base64,AA")).toThrow();
  });

  test("writes JSON that cannot end the script element holding it", () => {
    const json = JSON.stringify({ name: "</script><script>alert(1)</script><!--" });
    const written = htmlText(scriptJson(json));
    expect(written).not.toContain("<");
    expect(JSON.parse(written)).toEqual(JSON.parse(json));
  });

  test("encodes the chunks as one UTF-8 text, a large chunk included", () => {
    const large = "é".repeat(100_000);
    const markup = html`<p>${"à"}</p>
      ${trusted(large)}
      <p>${"ü"}</p>`;
    expect(new TextDecoder().decode(encodeHtml(markup))).toBe(htmlText(markup));
  });
});
