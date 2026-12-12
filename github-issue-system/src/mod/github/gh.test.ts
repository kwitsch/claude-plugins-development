import { describe, expect, it } from "vitest";
import { gh, ghJson, graphqlArgv, nextCursor, postComment } from "./gh.ts";
import type { RunResult } from "./gh.ts";

type Call = { argv: ReadonlyArray<string>; init: { stdin?: string; timeoutMs?: number } | undefined };

const runner = (r: RunResult, calls: Array<Call> = []) => ({
  run: async (argv: ReadonlyArray<string>, init?: { stdin?: string; timeoutMs?: number }) => {
    calls.push({ argv, init });

    return r;
  },
});

describe("graphqlArgv", () => {
  it("passes strings with -f and numbers with -F", () => {
    expect(graphqlArgv("query{x}", { owner: "o", n: 5 })).toEqual(["gh", "api", "graphql", "-f", "query=query{x}", "-f", "owner=o", "-F", "n=5"]);
  });
});

describe("gh", () => {
  it("returns stdout on exit 0 and runs with the 30 s call timeout", async () => {
    const calls: Array<Call> = [];

    expect(await gh(runner({ code: 0, stdout: "out", stderr: "" }, calls), ["gh", "x"])).toBe("out");

    expect(calls[0]?.init).toEqual({ timeoutMs: 30_000 });
  });

  it("throws with the command and gh's stderr on a failure", async () => {
    await expect(gh(runner({ code: 1, stdout: "", stderr: "HTTP 502\n" }), ["gh", "api", "graphql", "-f", "q"])).rejects.toThrow("gh api graphql failed (exit 1): HTTP 502");
  });
});

describe("ghJson", () => {
  it("parses stdout", async () => {
    expect(await ghJson(runner({ code: 0, stdout: "{\"a\":1}", stderr: "" }), ["gh", "api", "user"])).toEqual({ a: 1 });
  });

  it("throws when stdout is no JSON", async () => {
    await expect(ghJson(runner({ code: 0, stdout: "nope", stderr: "" }), ["gh", "api", "user"])).rejects.toThrow("gh api user printed no JSON");
  });
});

describe("postComment", () => {
  it("sends the body on stdin with --body-file -", async () => {
    const calls: Array<Call> = [];

    expect(await postComment(runner({ code: 0, stdout: "", stderr: "" }, calls), 7, "hello")).toBe(true);

    expect(calls).toEqual([{ argv: ["gh", "issue", "comment", "7", "--body-file", "-"], init: { stdin: "hello", timeoutMs: 30_000 } }]);
  });

  it("answers false when gh fails", async () => {
    expect(await postComment(runner({ code: 1, stdout: "", stderr: "x" }), 7, "hello")).toBe(false);
  });
});

describe("nextCursor", () => {
  it("answers the end cursor only while another page follows", () => {
    expect(nextCursor({ pageInfo: { hasNextPage: true, endCursor: "c9" } })).toBe("c9");
    expect(nextCursor({ pageInfo: { hasNextPage: false, endCursor: "c9" } })).toBeUndefined();
    expect(nextCursor({ pageInfo: { hasNextPage: true, endCursor: "" } })).toBeUndefined();
    expect(nextCursor({ pageInfo: { hasNextPage: true } })).toBeUndefined();
    expect(nextCursor({})).toBeUndefined();
    expect(nextCursor(undefined)).toBeUndefined();
  });
});
