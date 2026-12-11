// What the widget draws: folded, a pill with the step count; open, a card with the recording's state, its last steps
// and the buttons the moment calls for. Each button names what it asks in `data-act`; whatever takes the focus has a
// `data-key`, by which the focus is kept as the widget is drawn again.
import type { WidgetLine, WidgetView } from "../messages.ts";
import { WIDGET_ACTIONS } from "./actions.ts";

/** What a button of the widget asks: of the service worker (`WIDGET_ACTIONS`), or of the widget itself. */
const ACTS = [...WIDGET_ACTIONS, "fold", "unfold"] as const;
export type Act = (typeof ACTS)[number];

/** Whether a button's `data-act` names something the widget does. */
export const isAct = (name: string | undefined): name is Act => ACTS.some((act) => act === name);

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = "",
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = text;
  return made;
}

function button(act: Act, text: string, label: string, className = ""): HTMLButtonElement {
  const made = element("button", className, text);
  made.type = "button";
  made.dataset["act"] = act;
  made.dataset["key"] = act;
  made.title = label;
  made.setAttribute("aria-label", label);
  return made;
}

function pillOf(view: WidgetView): HTMLButtonElement {
  const pill = button(
    "unfold",
    "",
    `Stepcapture, ${view.counted} : ouvrir (glisser pour déplacer)`,
    "pill",
  );
  pill.append(element("span", "dot"), String(view.count));
  // Folded, it still says that a step was lost.
  if (view.lost !== null) {
    pill.append(element("span", "lost-mark", "!"));
    pill.title = view.lost;
  }
  return pill;
}

function gripOf(): HTMLElement {
  const grip = element("div", "grip");
  grip.dataset["key"] = "grip";
  grip.tabIndex = 0;
  grip.setAttribute("role", "button");
  grip.setAttribute("aria-label", "Déplacer le widget : glisser, ou flèches du clavier");
  grip.title = "Glisser pour déplacer";
  return grip;
}

function headOf(view: WidgetView): HTMLElement {
  const head = element("div", "head");
  const status = element("span", "status", view.state);
  status.title = view.name === "" ? "Scénario sans nom" : view.name;
  head.append(element("span", "dot"), status, button("fold", "–", "Replier en pastille", "icon"));
  if (!view.recording) {
    head.append(button("dismiss", "×", "Retirer le widget pour cet enregistrement", "icon"));
  }
  return head;
}

/** A step's line; `fresh` when it arrived since the widget was last drawn, which it shows coming in. */
function lineOf(line: WidgetLine, fresh: boolean): HTMLLIElement {
  const item = element("li", fresh ? "line fresh" : "line");
  item.dataset["kind"] = line.kind;
  const what = element("span", "what", line.what);
  what.title = line.what;
  item.append(element("span", "n", String(line.number)), element("span", "verb", line.verb), what);
  return item;
}

function actionsOf(view: WidgetView): HTMLElement {
  const actions = element("div", "actions");
  actions.append(
    ...(view.recording
      ? [
          button("pick", "◎ Résultat attendu", "Pointer un résultat attendu", "primary"),
          button("stop", "Terminer", "Terminer l'enregistrement"),
        ]
      : [
          button("export", "Exporter", "Valider et exporter", "primary"),
          button("resume", "Reprendre", "Reprendre l'enregistrement"),
        ]),
  );
  return actions;
}

/** The pill and the card of `view`; the steps numbered past `seen` are new. */
export function drawnParts(view: WidgetView, seen: number): readonly HTMLElement[] {
  const lines = element("ol", "lines");
  lines.append(...view.last.map((line) => lineOf(line, line.number > seen)));
  const exported = element(
    "p",
    view.exportFailed ? "exported bad" : "exported",
    view.recording ? "" : view.exported,
  );
  exported.setAttribute("role", "status");
  const card = element("div", "card");
  const lost = element("p", "lost", view.lost ?? "");
  lost.setAttribute("role", "alert");
  card.append(gripOf(), headOf(view), lost, lines, actionsOf(view), exported);
  return [pillOf(view), card];
}
