import { describe, expect, it } from "vitest";
import { diffFits, REVIEW_DIFF_MAX, reviewPrompt } from "./request.ts";

describe("diffFits", () => {
  it("pins the cap", () => {
    expect(REVIEW_DIFF_MAX).toBe(400_000);
  });

  it("counts UTF-8 bytes on both sides of the cap", () => {
    expect(diffFits("x".repeat(400_000))).toBe(true);
    expect(diffFits("x".repeat(400_001))).toBe(false);
    expect(diffFits("é".repeat(200_000))).toBe(true);
    expect(diffFits("é".repeat(200_001))).toBe(false);
  });
});

describe("reviewPrompt", () => {
  it("is pinned", () => {
    expect(reviewPrompt({ number: 7, title: "Fix crash", body: "It crashes." }, { number: 5, headOid: "a".repeat(40) }, "DIFF")).toBe(
      [
        `You review pull request #5 (head ${"a".repeat(40)}) for GitHub issue #7: Fix crash`,
        "",
        "Issue text:",
        "It crashes.",
        "",
        "Report only findings: correctness bugs, security problems, unmet issue requirements and broken tests. Style nits are not findings. Severity blocker means the change is wrong or unsafe to merge; major is a real problem that must be fixed; minor is a small problem.",
        "",
        "Answer with exactly one JSON object and nothing after it:",
        "{\"summary\": string, \"findings\": [{\"path\": string, \"line\": number|null, \"severity\": \"blocker\"|\"major\"|\"minor\", \"body\": string}]}",
        "",
        "Diff:",
        "DIFF",
      ].join("\n"),
    );
  });

  it("cuts the issue body to 8000 code points", () => {
    expect(reviewPrompt({ number: 7, title: "t", body: "x".repeat(8001) }, { number: 5, headOid: "a" }, "D")).toContain(`${"x".repeat(8000)}…`);
  });
});
