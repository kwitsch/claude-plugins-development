import { expect, test } from "vitest";
import { withoutHints } from "./hint.js";

const rows: Array<[string, string]> = [
  ["(shift+tab to cycle)", ""],
  ["auto mode on (shift+tab to cycle)", "auto mode on"],
  ["(shift+tab to cycle) · ← for agents", "← for agents"],
  ["1 shell · (shift+tab to cycle) · ↓ to manage", "1 shell · ↓ to manage"],
  ["1 shell · ↓ to manage", "1 shell · ↓ to manage"],
  ["? for shortcuts", "? for shortcuts"],
  ["esc to interrupt", ""],
  ["1 shell · esc to interrupt · ↓ to manage", "1 shell · ↓ to manage"],
  ["esc to interrupt · (shift+tab to cycle)", ""],
  ["", ""],
];

for (const [hint, expected] of rows) {
  test(`withoutHints: ${JSON.stringify(hint)}`, () => {
    expect(withoutHints(hint)).toBe(expected);
  });
}

test("withoutHints: removes every occurrence and works twice in a row", () => {
  expect(withoutHints("(shift+tab to cycle) · (shift+tab to cycle)")).toBe("");
  expect(withoutHints("(shift+tab to cycle) x")).toBe("x");
});
