import { describe, expect, it } from "vitest";
import { parseAgentRows, parseAgents, parseSessionId, shortId } from "./agents.ts";

describe("parseAgents", () => {
  const list = [{ id: "s1", status: "idle" }, { sessionId: "s2", status: "waiting" }, { id: "s3", status: "weird" }, { status: "busy" }];

  it("reads an array of sessions; an unknown status counts idle; entries without an id are skipped", () => {
    expect(parseAgents(JSON.stringify(list))).toEqual(new Map([["s1", "idle"], ["s2", "waiting"], ["s3", "idle"]]));
  });

  it("reads the same list under a sessions key", () => {
    expect(parseAgents(JSON.stringify({ sessions: list }))).toEqual(new Map([["s1", "idle"], ["s2", "waiting"], ["s3", "idle"]]));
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

describe("parseAgentRows", () => {
  it("reads id (or sessionId), name and directory; skips rows without an id; unreadable output gives no rows", () => {
    expect(parseAgentRows(JSON.stringify([{ id: "a", name: "gis-1-2", cwd: "/w/gis-1-2" }, { sessionId: "b" }, { name: "x" }]))).toEqual([
      { id: "a", short: "a", name: "gis-1-2", cwd: "/w/gis-1-2" },
      { id: "b", short: "", name: "", cwd: "" },
    ]);

    expect(parseAgentRows(JSON.stringify({ sessions: [{ id: "c" }] }))).toEqual([{ id: "c", short: "c", name: "", cwd: "" }]);
    expect(parseAgentRows("not json")).toEqual([]);
    expect(parseAgentRows("{}")).toEqual([]);
  });
});

describe("the shapes of the real claude CLI (Claude Code 2.1.3xx, probed 2026-12-12)", () => {
  const BG = `Starting background service…\nbackgrounded · bbc77d4a\n  claude agents             list sessions\n  claude attach bbc77d4a    open in this terminal`;
  const FULL = "bbc77d4a-2698-4430-918a-70fb5766c26e";

  it("parseSessionId reads the short id of the backgrounded line, and a UUID when there is one", () => {
    expect(parseSessionId(BG)).toBe("bbc77d4a");
    expect(parseSessionId(`Started ${FULL}`)).toBe(FULL);
    expect(parseSessionId("backgrounded · zzzzzzzz")).toBeUndefined();
    expect(parseSessionId("nothing here")).toBeUndefined();
  });

  it("parseAgents lists a session under its full and its short id; a finished turn is done", () => {
    const out = JSON.stringify([{ id: "bbc77d4a", sessionId: FULL, kind: "background", status: "idle", state: "done", name: "the prompt" }, { id: "11111111", sessionId: "11111111-1111-4111-8111-111111111111", status: "busy" }, { id: "22222222", status: "idle", state: "working" }]);
    const list = parseAgents(out);

    expect(list?.get(FULL)).toBe("done");
    expect(list?.get("bbc77d4a")).toBe("done");
    expect(list?.get("11111111")).toBe("busy");
    expect(list?.get("22222222")).toBe("idle");
  });

  it("parseAgentRows keeps the full id, the short id and the directory (the name is the prompt text, the worktree name only shows in the directory)", () => {
    expect(parseAgentRows(JSON.stringify([{ id: "bbc77d4a", sessionId: FULL, name: "the prompt", cwd: "/r/.claude/worktrees/gis-7-1" }]))).toEqual([{ id: FULL, short: "bbc77d4a", name: "the prompt", cwd: "/r/.claude/worktrees/gis-7-1" }]);
  });
});

describe("shortId", () => {
  it("the first 8 hex characters of a UUID, which is what claude stop, rm and attach take (the full UUID is refused: probed)", () => {
    expect(shortId("bbc77d4a-2698-4430-918a-70fb5766c26e")).toBe("bbc77d4a");
    expect(shortId("bbc77d4a")).toBe("bbc77d4a");
    expect(shortId("not-a-uuid-at-all")).toBe("not-a-uuid-at-all");
    expect(shortId("")).toBe("");
  });
});
