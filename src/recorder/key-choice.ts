import { choiceAround } from "../mask/mask.ts";
// A choice made with the keyboard in a select built from other elements (MUI's, Angular Material's, react-select),
// which sends no click: the recorder makes it the click on the option that a pointer would have made.
import { listen } from "./listen.ts";

// A key that chooses an option, and the click a native button sends for it, at most this far apart, are one choice.
const KEY_CLICK_MS = 1000;
// The keys that open such a select.
const OPENING_KEYS: ReadonlySet<string> = new Set(["Enter", " ", "ArrowDown", "ArrowUp"]);

export interface KeyChoices {
  /** A step was sent: a select opened before it is no longer the one a choice comes from. */
  readonly stepped: () => void;
  /** The tester typed in `field`: when it opened the list, the typing that filters it says how. */
  readonly typedIn: (field: Element) => void;
  /** The recording changed: no select opened and no choice made before it is followed any more. */
  readonly forget: () => void;
  /** Whether a click on `element` is the one a native button sends for the key that just chose it. */
  readonly isKeyClick: (event: MouseEvent, element: Element) => boolean;
}

export interface KeyChoiceRules {
  /** Whether a key now may choose: recording, and not pointing at an element. */
  readonly active: (event: KeyboardEvent) => boolean;
  /** Whether the tester types text in `element` with Space. */
  readonly types: (element: Element) => boolean;
  /** Receives the select a key opened, when no step came since, then the option chosen. */
  readonly chosen: (opener: Element | null, option: Element) => void;
}

/** The element that has the focus, inside open shadow roots. */
function focusedElement(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) {
    focused = focused.shadowRoot.activeElement;
  }
  return focused;
}

/**
 * The option a key would choose now: the option that has the focus (MUI's menu), or the one the focused element names
 * as its active descendant (Angular Material's select, react-select, MUI's autocomplete), shown; `null` for none.
 */
function activeOption(focused: Element): Element | null {
  const own = choiceAround(focused);
  if (own !== null) {
    return own;
  }
  const id = focused.getAttribute("aria-activedescendant") ?? "";
  if (id === "") {
    return null;
  }
  const selector = `#${CSS.escape(id)}`;
  const root = focused.getRootNode();
  const named =
    (root instanceof ShadowRoot ? root.querySelector(selector) : null) ??
    document.querySelector(selector);
  const option = named === null ? null : choiceAround(named);
  return option !== null && option.checkVisibility() ? option : null;
}

function opensList(element: Element): boolean {
  const role = (element.getAttribute("role") ?? "").trim().toLowerCase();
  const popup = (element.getAttribute("aria-haspopup") ?? "false").toLowerCase();
  return role === "combobox" || popup === "listbox" || popup === "true";
}

interface KeyState {
  // The select a key opened, since the last step.
  opened: Element | null;
  // The option a key chose last, which a native button also sends a click for.
  choice: { readonly element: Element; readonly at: number } | null;
}

function onKey(
  event: KeyboardEvent,
  state: KeyState,
  types: KeyChoiceRules["types"],
  chosen: KeyChoiceRules["chosen"],
): void {
  if (!event.isTrusted || event.isComposing || event.ctrlKey || event.metaKey) {
    return;
  }
  const target = event.composedPath()[0] ?? event.target;
  const focused = focusedElement() ?? (target instanceof Element ? target : null);
  if (focused === null) {
    return;
  }
  if (!event.altKey && (event.key === "Enter" || (event.key === " " && !types(focused)))) {
    const option = activeOption(focused);
    if (option !== null && option.getAttribute("aria-disabled") !== "true") {
      const { opened } = state;
      state.opened = null;
      state.choice = { element: option, at: Date.now() };
      chosen(opened?.isConnected === true && opened !== option ? opened : null, option);
      return;
    }
  }
  if (
    OPENING_KEYS.has(event.key) &&
    opensList(focused) &&
    focused.getAttribute("aria-expanded") !== "true"
  ) {
    state.opened = focused;
  }
}

/**
 * Follows the keys: Enter, or Space where it types nothing, on the option a key chooses (`activeOption`) is a choice.
 * The key that opened the select, when no step came since and nothing was typed in it, is the click that opens it,
 * as a pointer's would be: the steps then replay as a click on the select and a click on the option.
 */
export function watchKeyChoices({ active, types, chosen }: KeyChoiceRules): KeyChoices {
  const state: KeyState = { opened: null, choice: null };
  listen(
    "keydown",
    (event) => {
      if (active(event)) {
        onKey(event, state, types, chosen);
      }
    },
    true,
  );
  return {
    stepped: () => {
      state.opened = null;
    },
    forget: () => {
      state.opened = null;
      state.choice = null;
    },
    typedIn: (field) => {
      if (state.opened === field) {
        state.opened = null;
      }
    },
    isKeyClick: (event, element) => {
      const last = state.choice;
      state.choice = null;
      return (
        last !== null &&
        event.detail === 0 &&
        Date.now() - last.at < KEY_CLICK_MS &&
        (last.element.contains(element) || element.contains(last.element))
      );
    },
  };
}
