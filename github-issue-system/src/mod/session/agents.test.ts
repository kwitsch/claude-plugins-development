import { describe, expect, it } from "vitest";
import { parseAgents, parseSessionId } from "./agents.ts";

describe("parseAgents", () => {
  const list = [{ id: "s1", status: "idle" }, { sessionId: "s2", status: "waiting" }, { id: "s3", status: "weird" }, { status: "busy" }];

  it("reads an array of sessions; an unknown status counts busy; entries without an id are skipped", () => {
    expect(parseAgents(JSON.stringify(list))).toEqual(new Map([["s1", "idle"], ["s2", "waiting"], ["s3", "busy"]]));
  });

  it("reads the same list under a sessions key", () => {
    expect(parseAgents(JSON.stringify({ sessions: list }))).toEqual(new Map([["s1", "idle"], ["s2", "waiting"], ["s3", "busy"]]));
  });

  it("an empty array is a known empty list", () => {
    expect(parseAgents("[]")).toEqual(new Map());
  });

  it.each(["not json", "{\"x\":1}", "3"])("%j is unknown (null), never an empty list", (stdout) => {
    expect(parseAgents(stdout)).toBeNull();
  });
});

describe("parseSessionId", () => {
  it("takes the first UUID of the output", () => {
    expect(parseSessionId("Started 123e4567-e89b-12d3-a456-426614174000 and 223e4567-e89b-12d3-a456-426614174000")).toBe("123e4567-e89b-12d3-a456-426614174000");
  });

  it("answers undefined without one", () => {
    expect(parseSessionId("started")).toBeUndefined();
  });
});
