// What the trap pages share: their look, plain and legible in a screenshot, and how a page is served.

/** A page's HTML, or a function of the other origin (for frames of another origin) and the query. */
export type TrapPage =
  | string
  | ((context: { readonly other: string; readonly query: URLSearchParams }) => string);

export const STYLE = `<style>
body{font:16px sans-serif;margin:16px;background:#fff;color:#000}
.cols{display:flex;gap:32px;align-items:flex-start}
form{display:grid;grid-template-columns:auto 320px;gap:6px 10px;align-items:center}
input,textarea{font:16px sans-serif;padding:3px 6px;border:1px solid #888}
.ed{border:1px solid #888;min-height:24px;padding:3px 6px;width:300px}
.chip{background:#e7f0f8;border-radius:3px;padding:0 6px;margin-right:4px}
button{font:16px sans-serif;margin:4px 0}
td,th{border:1px solid #999;padding:2px 8px}
section{margin:10px 0;padding:6px;border:1px dashed #bbb}
[role=option]{cursor:pointer;padding:2px 4px}
</style>`;
