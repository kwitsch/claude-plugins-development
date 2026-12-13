import { describe, expect, it } from "vitest";
import { branchName, dispatchArgv, isSafeName, sessionName, sessionPrompt, slugOf } from "./dispatch.ts";

describe("slugOf", () => {
  it.each([
    ["Fix crash on start", "fix-crash-on-start"],
    ["  ***  ", "issue"],
    ["Ünïcode ok", "n-code-ok"],
    ["abcdefghijklmnopqrstuvwx", "abcdefghijklmnopqrstuvwx"],
    ["Make the pane show every ticket with priority", "make-the-pane-show-every"],
    ["Refactor the configuration loader", "refactor-the"],
    ["a".repeat(30), "a".repeat(24)],
  ])("%j -> %j", (title, slug) => {
    expect(slugOf(title)).toBe(slug);
  });
});

describe("branchName", () => {
  it("fix/ for a bug, feat/ otherwise, with the dispatch's suffix so a retried issue gets a new branch", () => {
    expect(branchName({ number: 7, kind: "bug", title: "Fix crash" }, "1796126400")).toBe("fix/issue-7-fix-crash-1796126400");
    expect(branchName({ number: 8, kind: "enhancement", title: "Add docs" }, "5")).toBe("feat/issue-8-add-docs-5");
    expect(branchName({ number: 7, kind: "bug", title: "Fix crash" }, "1")).not.toBe(branchName({ number: 7, kind: "bug", title: "Fix crash" }, "2"));
  });
});

describe("isSafeName and sessionName", () => {
  it("allows 64 characters and refuses 65", () => {
    expect(isSafeName("a".repeat(64))).toBe(true);
    expect(isSafeName("a".repeat(65))).toBe(false);
  });

  it.each(["", "gis 1", "a/b", "gis-1-1e+21"])("refuses the unsafe name %j", (name) => {
    expect(isSafeName(name)).toBe(false);
  });

  it("names the session gis-<N>-<epoch seconds>", () => {
    expect(sessionName(7, 1_765_000_000_999)).toBe("gis-7-1765000000");
  });

  it("refuses a name that is not safe", () => {
    expect(sessionName(1e21, 0)).toBeUndefined();
  });
});

describe("dispatchArgv", () => {
  it("is the dispatch-task argv with the prompt last", () => {
    expect(dispatchArgv("gis-7-1", "P")).toEqual(["claude", "--worktree", "gis-7-1", "--model", "sonnet", "--effort", "xhigh", "--permission-mode", "auto", "--bg", "P"]);
  });
});

describe("sessionPrompt", () => {
  it("is pinned", () => {
    expect(sessionPrompt({ number: 7, title: "Fix crash", body: "It crashes." }, "fix/issue-7-fix-crash")).toBe(
      [
        "First, in this fresh worktree, run exactly: git checkout -b \"fix/issue-7-fix-crash\"",
        "Then invoke:",
        "/taskflow:build-task --headless --skip-branch-check Resolve GitHub issue #7: Fix crash. The PR body must contain `Closes #7`. Push only to fix/issue-7-fix-crash; never merge the PR, the github-issue-system plugin reviews and merges it. When a message from github-issue-system arrives later with review findings, failed checks or a merge conflict, fix them on the same branch, commit and push; do not open a new PR. Issue text:",
        "It crashes.",
      ].join("\n"),
    );
  });

  it("cuts the body to 20000 code points and drops control characters from the title", () => {
    const prompt = sessionPrompt({ number: 7, title: "Fix\u0007 crash", body: "x".repeat(20_001) }, "b");

    expect(prompt.split("\n").at(-1)).toBe(`${"x".repeat(20_000)}…`);
    expect(prompt).toContain("#7: Fix crash.");
  });
});
