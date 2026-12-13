import { describe, expect, it } from "vitest";
import { CONTROL_SPEC, CONTROL_TOOL, ISSUES_BATCH_REFUSAL, OFF_ANSWER, onAnswer, parseControlInput } from "./control.ts";

const MODE_ERROR = { error: "mode must be on, off or status" };

describe("parseControlInput", () => {
  const rows: Array<[string, unknown, unknown]> = [
    ["on", { tool: "mcp__github-issue-system__issues", mode: "on" }, { mode: "on" }],
    ["off", { mode: "off" }, { mode: "off" }],
    ["status", { mode: "status" }, { mode: "status" }],
    ["missing mode", {}, MODE_ERROR],
    ["upper-case mode", { mode: "ON" }, MODE_ERROR],
    ["null input", null, MODE_ERROR],
  ];

  it.each(rows)("%s", (_name, input, want) => {
    expect(parseControlInput(input)).toEqual(want);
  });
});

describe("the control texts", () => {
  it("are pinned", () => {
    expect(CONTROL_TOOL).toBe("issues");

    expect(CONTROL_SPEC).toEqual({
      name: "issues",
      description: "Turns the github-issue-system loop for this repository on or off, or reports its tickets. On: every minute it starts background sessions for your open bug and enhancement issues, reviews their pull requests and merges the approved ones.",
      isDeferred: true,
      inputSchema: { type: "object", properties: { mode: { type: "string", enum: ["on", "off", "status"], description: "on, off, or status to list the tickets." } }, required: ["mode"] },
    });

    expect(ISSUES_BATCH_REFUSAL).toBe("issues: the loop runs only in an interactive session; it is not started in claude -p or a background session.");
    expect(OFF_ANSWER).toBe("issues: off");

    expect(onAnswer("o/r")).toBe("issues: on for o/r");
  });
});
