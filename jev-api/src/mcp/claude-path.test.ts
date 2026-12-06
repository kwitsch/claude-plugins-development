import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { findClaude } from "./claude-path.ts";

const exists = (...files: Array<string>) => (file: string) => files.includes(file);

describe("findClaude", () => {
  it("prefers CLAUDE_CODE_EXECPATH when it is executable", () => {
    expect(findClaude({ CLAUDE_CODE_EXECPATH: "/cc/claude", PATH: "/bin" }, exists("/cc/claude", "/bin/claude"))).toBe("/cc/claude");
  });

  it("falls back to claude on PATH when CLAUDE_CODE_EXECPATH is unset or not executable", () => {
    expect(findClaude({ PATH: "/usr/bin:/home/u/bin" }, exists("/home/u/bin/claude"))).toBe("/home/u/bin/claude");
    expect(findClaude({ CLAUDE_CODE_EXECPATH: "/gone/claude", PATH: "/bin" }, exists("/bin/claude"))).toBe("/bin/claude");
  });

  it("leaves the lookup to the SDK when nothing is found", () => {
    expect(findClaude({ PATH: "/bin:" }, exists())).toBeUndefined();
    expect(findClaude({}, exists())).toBeUndefined();
  });
});

describe("findClaude paths", () => {
  it("returns absolute paths, the child's cwd is not the server's", () => {
    const found = findClaude({ PATH: "rel/bin" }, () => true);

    expect(found).toBe(resolve("rel/bin", "claude"));
    expect(findClaude({ CLAUDE_CODE_EXECPATH: "rel/claude" }, () => true)).toBe(resolve("rel/claude"));
  });
});
