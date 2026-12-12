import { describe, expect, it } from "vitest";
import { ON_NOT_ASKED, typedIssuesCommand } from "./submit.ts";

const NAME = "github-issue-system:issues";

describe("typedIssuesCommand", () => {
  it("pins the refusal text", () => {
    expect(ON_NOT_ASKED).toBe("issues: the loop starts only when you type /github-issue-system:issues on yourself; the model may not start it.");
  });

  it.each(["composer", "sdk", "bridge", "slack-ping"])("the %s origin is a person typing", (kind) => {
    expect(typedIssuesCommand({ command: { name: NAME }, origin: { kind } })).toBe(true);
  });

  it.each([
    ["a plugin", { command: { name: NAME }, origin: { kind: "plugin" } }],
    ["a peer", { command: { name: NAME }, origin: { kind: "peer" } }],
    ["a meta prompt", { command: { name: NAME }, origin: { kind: "composer" }, isMeta: true as const }],
    ["another command", { command: { name: "other" }, origin: { kind: "composer" } }],
    ["no command", { origin: { kind: "composer" } }],
    ["no origin", { command: { name: NAME } }],
    ["a malformed origin", { command: { name: NAME }, origin: { kind: 3 } }],
    ["a null origin", { command: { name: NAME }, origin: null }],
  ])("%s is not", (_name, e) => {
    expect(typedIssuesCommand(e)).toBe(false);
  });
});
