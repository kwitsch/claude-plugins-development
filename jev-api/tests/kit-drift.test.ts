// claude-tests/kit.ts is a copy of tests/support/questions.ts (a file under `claude plugin test` cannot import from tests/):
// the two must stay equal.
import { expect, it } from "vitest";
import { one as modOne, QUESTION as MOD_QUESTION, STATE as MOD_STATE, TOOL as modTool } from "../claude-tests/kit.js";
import { one as vitestOnlyOne, QUESTION as VITEST_QUESTION, STATE as VITEST_STATE, TOOL as vitestOnlyTool } from "./support/questions.js";

it("the mod tests' kit.ts carries the same tool name, state and questions as tests/support/questions.ts", () => {
  expect(modTool("request")).toBe(vitestOnlyTool("request"));
  expect(MOD_STATE).toBe(VITEST_STATE);
  expect(MOD_QUESTION).toEqual(VITEST_QUESTION);

  for (const type of ["noul", "choice", "score"]) {
    expect(modOne(type, { timeout: 3 })).toEqual(vitestOnlyOne(type, { timeout: 3 }));
  }
});
