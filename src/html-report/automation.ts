// What a step gives whoever automates it, folded under the step: the element's facts, its XPath candidates and the
// HTML around it, as `steps.md` writes them.
import type { ElementDraft } from "../export/session.ts";
import { contextMore, contextText } from "./context.ts";
import { html } from "./html.ts";
import type { Content, Html } from "./html.ts";
import { BASES, WORDS } from "./labels.ts";

type Target = ElementDraft["target"];

/** A term and its value, left out when the value is empty. */
const fact = (term: string, value: Content): Html | null =>
  value === "" || value === null
    ? null
    : html`<div>
        <dt>${term}</dt>
        <dd>${value}</dd>
      </div>`;

function elementFacts({ description }: Target): Html {
  return html`<dl class="facts">
    ${fact(WORDS.role, description.role)} ${fact(WORDS.tag, html`<code>${description.tag}</code>`)}
    ${fact(WORDS.name, description.name)} ${fact(WORDS.label, description.label)}
    ${fact(WORDS.heading, description.heading)}
    ${fact(WORDS.openingTag, html`<code>${description.openingTag}</code>`)}
  </dl>`;
}

function contexts({ context }: Target): Html | null {
  if (context.length === 0) {
    return null;
  }
  return html`<ul class="contexts">
    ${context.map((one) => html`<li>${contextText(one)}${contextMore(one)}</li>`)}
  </ul>`;
}

function xpaths({ xpaths: candidates }: Target): Html {
  return html`<table class="xpaths">
    <caption>
      ${WORDS.xpaths}
    </caption>
    <thead>
      <tr>
        <th scope="col">${WORDS.xpath}</th>
        <th scope="col">${WORDS.matches}</th>
        <th scope="col">${WORDS.basis}</th>
      </tr>
    </thead>
    <tbody>
      ${candidates.map(
        ({ xpath, matches, basis }) =>
          html`<tr class="${matches === 1 ? "unique" : "several"}">
            <td><code>${xpath}</code></td>
            <td class="matches">${matches}</td>
            <td>${BASES[basis]}</td>
          </tr>`,
      )}
    </tbody>
  </table>`;
}

function block({ block: around }: Target): Html {
  return html`<figure class="block">
    <figcaption>${WORDS.block(around.container)} ${WORDS.blockNote}</figcaption>
    <pre><code>${around.html}</code></pre>
  </figure>`;
}

/** The folded part of an element's step. */
export function automation(target: Target): Html {
  return html`<details class="automation">
    <summary>${WORDS.details}</summary>
    <h3>${WORDS.element}</h3>
    ${elementFacts(target)} ${contexts(target)} ${xpaths(target)} ${block(target)}
  </details>`;
}
