import { describe, expect, it } from "vitest";
import { checksSignal, conflictSignal, findingsSignal } from "./signal.ts";

const PR = { number: 5, headOid: "abcdef0123456789abcdef0123456789abcdef01", headRefName: "fix/issue-7-fix-crash" };
const TAIL = "Fix on the same branch, commit and push. Do not open a new PR or merge.";

describe("signals", () => {
  it("findings with the list in memory", () => {
    expect(findingsSignal(PR, "- `a.ts:3` (major, jev) null deref", undefined)).toBe(`github-issue-system: the review of PR #5 (head abcdef0, branch fix/issue-7-fix-crash) found blocking findings.\n\n- \`a.ts:3\` (major, jev) null deref\n\n${TAIL}`);
  });

  it("findings pointing at the review URL after a restart", () => {
    expect(findingsSignal(PR, undefined, "https://github.com/o/r/pull/5#pullrequestreview-1")).toBe(`github-issue-system: the review of PR #5 (head abcdef0, branch fix/issue-7-fix-crash) found blocking findings.\n\nRead them in the review: https://github.com/o/r/pull/5#pullrequestreview-1.\n\n${TAIL}`);
  });

  it("findings cut to 8000 code points", () => {
    expect(findingsSignal(PR, "x".repeat(8001), undefined)).toContain(`${"x".repeat(8000)}…`);
  });

  it("failed checks", () => {
    expect(checksSignal(PR, ["ci", "lint"])).toBe(`github-issue-system: checks failed on PR #5 (head abcdef0, branch fix/issue-7-fix-crash): ci, lint. Read the logs with gh run view --log-failed.\n\n${TAIL}`);
  });

  it("a merge conflict", () => {
    expect(conflictSignal(PR, "main")).toBe(`github-issue-system: PR #5 (head abcdef0, branch fix/issue-7-fix-crash) has a merge conflict. Merge origin/main into the branch; no rebase, no force push.\n\n${TAIL}`);
  });
});
