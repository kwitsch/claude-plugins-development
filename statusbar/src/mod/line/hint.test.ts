import { expect, test } from "vitest";
import { withoutCycleHint } from "./hint.js";

const rows: Array<[string, string]> = [
  ["(shift+tab to cycle)", ""],
  ["auto mode on (shift+tab to cycle)", "auto mode on"],
  ["(shift+tab to cycle) · ← for agents", "← for agents"],
  ["1 shell · (shift+tab to cycle) · ↓ to manage", "1 shell · ↓ to manage"],
  ["1 shell · ↓ to manage", "1 shell · ↓ to manage"],
  ["? for shortcuts", "? for shortcuts"],
  ["esc to interrupt", "esc to interrupt"],
  ["", ""],
];

for (const [hint, expected] of rows) {
  test(`withoutCycleHint: ${JSON.stringify(hint)}`, () => {
    expect(withoutCycleHint(hint)).toBe(expected);
  });
}

test("withoutCycleHint: removes every occurrence and works twice in a row", () => {
  expect(withoutCycleHint("(shift+tab to cycle) · (shift+tab to cycle)")).toBe("");
  expect(withoutCycleHint("(shift+tab to cycle) x")).toBe("x");
});
