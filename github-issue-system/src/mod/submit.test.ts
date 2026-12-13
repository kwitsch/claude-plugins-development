import { describe, expect, it } from "vitest";
import { ON_NOT_ASKED, typedIssuesCommand } from "./submit.ts";

const NAME = "github-issue-system:issues";

describe("typedIssuesCommand", () => {
  it("pins the refusal text", () => {
    expect(ON_NOT_ASKED).toBe("issues: the loop starts only when you type /github-issue-system:issues on yourself; the model may not start it.");
  });

  it.each(["composer", "sdk", "bridge", "slack-ping"])("the %s origin is a person typing", (kind) => {
    expect(typedIssuesCommand({ command: { name: NAME, args: "on" }, origin: { kind } })).toBe(true);
  });

  it.each(["on", "ON", "  on  ", "on now"])("the arguments %j start with on", (args) => {
    expect(typedIssuesCommand({ command: { name: NAME, args }, origin: { kind: "composer" } })).toBe(true);
  });

  it.each(["", "status", "off", "online", "now on"])("the arguments %j do not", (args) => {
    expect(typedIssuesCommand({ command: { name: NAME, args }, origin: { kind: "composer" } })).toBe(false);
  });

  it.each([
    ["a plugin", { command: { name: NAME, args: "on" }, origin: { kind: "plugin" } }],
    ["a peer", { command: { name: NAME, args: "on" }, origin: { kind: "peer" } }],
    ["a meta prompt", { command: { name: NAME, args: "on" }, origin: { kind: "composer" }, isMeta: true as const }],
    ["another command", { command: { name: "other", args: "on" }, origin: { kind: "composer" } }],
    ["no command", { origin: { kind: "composer" } }],
    ["no origin", { command: { name: NAME, args: "on" } }],
    ["a malformed origin", { command: { name: NAME, args: "on" }, origin: { kind: 3 } }],
    ["a null origin", { command: { name: NAME, args: "on" }, origin: null }],
  ])("%s is not", (_name, e) => {
    expect(typedIssuesCommand(e)).toBe(false);
  });
});
