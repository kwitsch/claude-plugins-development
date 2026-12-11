import { expect, test } from "vitest";
import { SWITCH_AT } from "./agents.ts";

test("SWITCH_AT is 0.85", async () => {
  expect(SWITCH_AT).toBe(0.85);
});
