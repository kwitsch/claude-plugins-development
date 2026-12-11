import { expect, test } from "vitest";
import { isGuide, REROUTE_TARGET } from "./reroute.ts";

test("the reroute target is the plugin's expert agent", () => {
  expect(REROUTE_TARGET).toBe("cc-knowledge:claude-code-expert");
});

const GUIDES: Array<unknown> = ["claude-code-guide", "Claude Code Guide", "CLAUDE_CODE_GUIDE", " claude-code-guide ", "__claude_code--guide__"];

for (const spelling of GUIDES) {
  test(`the spelling ${JSON.stringify(spelling)} names the guide`, () => {
    expect(isGuide(spelling)).toBe(true);
  });
}

const OTHERS: Array<unknown> = ["general-purpose", "Explore", REROUTE_TARGET, "claude-code-guide-x", "", undefined, null, 7, {}];

for (const other of OTHERS) {
  test(`the type ${JSON.stringify(other) ?? "undefined"} is not the guide`, () => {
    expect(isGuide(other)).toBe(false);
  });
}
