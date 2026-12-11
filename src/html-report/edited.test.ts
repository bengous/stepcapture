import { describe, expect, test } from "bun:test";

import { StepDraftSchema } from "../export/session.ts";
import { z } from "../zod.ts";
import { editedJson, editedMarkdown } from "./edited.ts";
import { SESSION } from "./fixture.ts";
import {
  addSection,
  editStep,
  moveItem,
  removeItem,
  retitle,
  storyOf,
  summarize,
} from "./story.ts";

/** The recording shaped: the badge's check before the shop's opening, the username set aside, a part, a step titled. */
const STORY = summarize(
  retitle(
    moveItem(
      removeItem(
        editStep(addSection(storyOf(SESSION.steps), 4, "shop", "Shop"), 5, {
          title: "Add the backpack",
          comment: "Two lines\nof comment",
          phase: "then",
          marks: {
            width: 1280,
            height: 800,
            items: [
              { kind: "arrow", x1: 10, y1: 20, x2: 300, y2: 200 },
              { kind: "hide", x: 0, y: 0, w: 1280, h: 40 },
              { kind: "label", x: 400, y: 300, text: 'Le "prix"' },
            ],
          },
        }),
        1,
      ),
      6,
      4,
    ),
    "Checkout",
  ),
  "Buys one thing.",
);
const FILES = SESSION.steps.map((_, at) => ({ shot: `step-0${String(at + 1)}.png`, framed: null }));

describe("editedJson", () => {
  const recorded = { ...SESSION, steps: SESSION.steps, version: "1.2.3" };
  const json = JSON.parse(editedJson(recorded, SESSION, STORY)) as Record<string, unknown>;

  test("is still a steps.json that the replay reads, its steps in the person's order", () => {
    // The replay's own reading of an export (`scripts/replay.ts`).
    const read = z.object({ name: z.string(), steps: z.array(StepDraftSchema) }).parse(json);
    expect(read.name).toBe("Checkout");
    expect(read.steps.map((step) => step.kind)).toEqual([
      "navigate",
      "fill",
      "click",
      "expect",
      "navigate",
      "click",
    ]);
  });

  test("keeps the recording's own fields, and says what the person added to each step", () => {
    expect(json["version"]).toBe("1.2.3");
    expect(json["summary"]).toBe("Buys one thing.");
    const steps = json["steps"] as Record<string, unknown>[];
    expect(steps.map((step) => step["recordedIndex"])).toEqual([1, 3, 4, 7, 5, 6]);
    expect(steps.map((step) => step["part"])).toEqual([null, null, null, "Shop", "Shop", "Shop"]);
    expect(steps[5]).toMatchObject({
      phase: "then",
      phaseGuessed: false,
      stepTitle: "Add the backpack",
      comment: "Two lines\nof comment",
      marks: {
        width: 1280,
        height: 800,
        items: [
          { kind: "arrow", x1: 10, y1: 20, x2: 300, y2: 200 },
          { kind: "label", x: 400, y: 300, text: 'Le "prix"' },
        ],
      },
    });
    expect(steps[0]).toMatchObject({
      phase: "given",
      phaseGuessed: true,
      stepTitle: null,
      comment: null,
      marks: null,
    });
    expect(
      (json["removedSteps"] as Record<string, unknown>[]).map((step) => step["recordedIndex"]),
    ).toEqual([2]);
  });
});

describe("editedMarkdown", () => {
  const markdown = editedMarkdown(SESSION, STORY, FILES);

  test("names the scenario and its summary, and says how the steps were shaped", () => {
    expect(markdown).toStartWith("# Scenario: Checkout\n\nBuys one thing.\n\n");
    expect(markdown).toContain("6 of the 7 recorded steps, in the order the person chose");
  });

  test("numbers the steps in the person's order, under their parts, with what the person added", () => {
    expect(markdown).toContain(
      '## Part: Shop\n\n## Step 4: The cart shows 1\n\n- recorded as: expect button "Cart"\n- phase: then (guessed)\n- recorded as step 7\n',
    );
    expect(markdown).toContain(
      '## Step 6: Add the backpack\n\n- recorded as: click button "Add to cart"\n- phase: then\n- comment (person): Two lines of comment\n- marks (person) on the 1280 × 800 screenshot: arrow from (10, 20) to (300, 200); text "Le \\"prix\\"" at (400, 300)\n',
    );
    expect(markdown).toContain(
      "## Step 1: navigate to /login?next=%2F\n\n- phase: given (guessed)\n- page:",
    );
    expect(markdown.match(/^## Part:/gmu)).toHaveLength(1);
    expect(markdown).toContain("at (400, 300)\n- page: /inventory\n");
    expect(markdown).toContain("- screenshot: ![step 4](step-07.png)");
  });

  test("lists the steps set aside", () => {
    expect(markdown).toEndWith(
      "Set aside by the person, not part of the scenario: recorded steps 2.\n",
    );
  });
});
