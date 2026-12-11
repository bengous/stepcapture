// Steps for the unit tests of the report: a sign-in on one page, then a page reached by a click, where the tester
// fills a field and points at an expected result. No runtime module imports this file.
import type { Session, Step } from "../export/session.ts";

type ElementStep = Extract<Step, { readonly target: object }>;

const AT = "2026-12-02T09:00:00.000Z";

export function navigate(url: string, title = ""): Step {
  return {
    kind: "navigate",
    at: AT,
    url,
    title,
    frameUrl: null,
    target: null,
    note: "",
    shot: `shot:${url}`,
    shotError: null,
    highlight: null,
  };
}

export function act(
  kind: Exclude<ElementStep["kind"], "select" | "check">,
  url: string,
  name: string,
  openingTag = "<button>",
  note = "",
): Step {
  return {
    kind,
    at: AT,
    url,
    title: "",
    frameUrl: null,
    target: {
      description: {
        tag: "button",
        role: "button",
        name,
        label: "",
        text: "",
        heading: "",
        openingTag,
      },
      xpaths: [],
      block: { container: "", html: "" },
      context: [],
      state: { text: "", value: null, checked: null, disabled: false, visible: true },
    },
    note,
    shot: `shot:${name}`,
    shotError: null,
    highlight: null,
  };
}

const LOGIN = "https://shop.test/login?next=%2F";
const SHOP = "https://shop.test/inventory";

/** 0 open the sign-in page, 1 user, 2 password, 3 sign in, 4 the shop opens, 5 add to cart, 6 expect the badge. */
export const STEPS: readonly Step[] = [
  navigate(LOGIN, "Sign in"),
  act("fill", LOGIN, "Username", '<input id="user" type="text">'),
  act("fill", LOGIN, "Password", '<input id="password" type="password">'),
  act("click", LOGIN, "Login"),
  navigate(SHOP, "Products"),
  act("click", SHOP, "Add to cart"),
  act("expect", SHOP, "Cart", "<span>", "The cart shows 1"),
];

export const SESSION: Session = {
  name: "Buy a backpack",
  startedAt: "2026-12-02T09:00:00.000Z",
  endedAt: "2026-12-02T09:01:00.000Z",
  maskValues: false,
  tabId: 1,
  recording: false,
  steps: [...STEPS],
};
