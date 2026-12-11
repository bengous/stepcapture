// The report's rendering engine: HTML written as tagged templates whose values are escaped, kept as a list of
// chunks rather than one string, so that a report embedding hundreds of megabytes of screenshots never becomes one
// string, which V8 caps, and each screenshot's data URL is placed as it is, without a copy.

const CHUNKS = Symbol("html");

/** Markup the engine made: text inside it was escaped, or is markup the report's own code wrote. */
export interface Html {
  readonly [CHUNKS]: readonly string[];
}

/** What a template takes: markup, text to escape, nothing (`null`, `undefined`, `false`, `""`), or a list of them. */
export type Content = Html | string | number | false | null | undefined | readonly Content[];

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** `text` as HTML text or as a quoted attribute's value: every character that could end either is replaced. */
export function escape(text: string): string {
  return text.replaceAll(/[&<>"']/gu, (character) => ESCAPES[character] ?? character);
}

function isHtml(content: Content): content is Html {
  return typeof content === "object" && content !== null && CHUNKS in content;
}

function push(chunks: string[], content: Content): void {
  if (content === null || content === undefined || content === false) {
    return;
  }
  if (typeof content === "string" || typeof content === "number") {
    chunks.push(escape(String(content)));
  } else if (isHtml(content)) {
    chunks.push(...content[CHUNKS]);
  } else {
    for (const item of content) {
      push(chunks, item);
    }
  }
}

/**
 * Markup from a template: the template's literal parts are the report's own markup, each value is escaped unless it
 * is already `Html`. Values go in text or in a double-quoted attribute, never in a tag's name or an unquoted one.
 */
export function html(strings: TemplateStringsArray, ...values: readonly Content[]): Html {
  const chunks: string[] = [];
  for (const [index, literal] of strings.entries()) {
    chunks.push(literal);
    if (index < values.length) {
      push(chunks, values[index]);
    }
  }
  return { [CHUNKS]: chunks };
}

/** Markup written by the report's own code, the stylesheet for one: never text that came from a recorded page. */
export function trusted(markup: string): Html {
  return { [CHUNKS]: [markup] };
}

const IMAGE_DATA_URL = /^data:image\/(?:png|jpeg);base64,[\d+/=A-Za-z]*$/u;

/**
 * A screenshot's data URL as an attribute's value. Its characters cannot end the attribute, which it is checked for
 * rather than escaped, so that megabytes are not copied.
 */
export function imageDataUrl(dataUrl: string): Html {
  if (!IMAGE_DATA_URL.test(dataUrl)) {
    throw new Error("A screenshot's data URL is not a PNG or JPEG in base64.");
  }
  return trusted(dataUrl);
}

/** JSON inside a `<script type="application/json">`: a `<` written `<`, so that the text cannot end the element. */
export function scriptJson(json: string): Html {
  return trusted(json.replaceAll("<", "\\u003c"));
}

/** Chunks shorter than this are joined before they are encoded; a screenshot stays its own chunk. */
const JOIN_BELOW = 64 * 1024;

/** The markup as UTF-8, encoded chunk by chunk into one array. */
export function encodeHtml(markup: Html): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  let pending: string[] = [];
  const flush = (): void => {
    if (pending.length > 0) {
      parts.push(encoder.encode(pending.join("")));
      pending = [];
    }
  };
  for (const chunk of markup[CHUNKS]) {
    if (chunk.length < JOIN_BELOW) {
      pending.push(chunk);
    } else {
      flush();
      parts.push(encoder.encode(chunk));
    }
  }
  flush();
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

/** The markup as one string, for a test or a small report. */
export function htmlText(markup: Html): string {
  return markup[CHUNKS].join("");
}
