// claude-tests/kit.ts is a copy of tests/support/questions.ts (a file under `claude plugin test` cannot import from tests/):
// the two must stay equal.
import { expect, it } from "vitest";
import * as mod from "../claude-tests/kit.js";
import * as vitestOnly from "./support/questions.js";

it("the mod tests' kit.ts carries the same tool name, state and questions as tests/support/questions.ts", () => {
  expect(mod.TOOL("request")).toBe(vitestOnly.TOOL("request"));
  expect(mod.STATE).toBe(vitestOnly.STATE);
  expect(mod.QUESTION).toEqual(vitestOnly.QUESTION);

  for (const type of ["noul", "choice", "score"]) {
    expect(mod.one(type, { timeout: 3 })).toEqual(vitestOnly.one(type, { timeout: 3 }));
  }
});
