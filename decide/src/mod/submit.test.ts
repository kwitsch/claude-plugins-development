import { describe, expect, it } from "vitest";
import { readSubmit } from "./submit.ts";

describe("readSubmit", () => {
  it("a typed prompt is the task", () => {
    expect(readSubmit({ text: "Fix it.", origin: { kind: "composer" } }, new Set())).toEqual({ ownAgent: undefined, bareSwitch: false, task: "Fix it." });
  });

  it("a command without args does not throw and is stored as typed", () => {
    expect(readSubmit({ text: "/foo", command: { name: "foo" }, origin: { kind: "composer" } }, new Set()).task).toBeUndefined();
  });

  it("a bare headless switch is no task; a decider's hand-back is recognised", () => {
    expect(readSubmit({ text: "/decide:headless on", command: { name: "decide:headless", args: "on" }, origin: { kind: "composer" } }, new Set())).toEqual({ ownAgent: undefined, bareSwitch: true, task: undefined });
    expect(readSubmit({ text: '<agent-message from="a1">x</agent-message>', isMeta: true, origin: { kind: "peer" } }, new Set(["a1"])).ownAgent).toBe("a1");
  });

  it("a prompt without an origin is not stored", () => {
    expect(readSubmit({ text: "x" }, new Set()).task).toBeUndefined();
  });
});
