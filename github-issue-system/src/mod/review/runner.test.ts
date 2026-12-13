import { describe, expect, it } from "vitest";
import { parseReviewMarker } from "../github/markers.ts";
import { LIMITS } from "../limits.ts";
import type { RatedFinding } from "../rating/severity.ts";
import { findingList, reviewBody, reviewerArgv, statusArgv, verdictOf } from "./runner.ts";

const HEAD = "a".repeat(40);
const BLOCKING: RatedFinding = { path: "a.ts", line: 3, severity: "major", body: "null deref", blocking: true, source: "jev" };
const NOTE: RatedFinding = { path: "b.ts", line: null, severity: "minor", body: "rename x", blocking: false, source: "jev" };

describe("reviewerArgv", () => {
  it("copilot reads the prompt from stdin without asking or updating; claude -p otherwise", () => {
    expect(reviewerArgv("copilot")).toEqual(["copilot", "--silent", "--no-ask-user", "--no-auto-update"]);
    expect(reviewerArgv("claude")).toEqual(["claude", "-p", "--output-format", "text"]);
  });
});

describe("verdictOf and findingList", () => {
  it("findings with a blocking finding, approved otherwise", () => {
    expect(verdictOf([BLOCKING, NOTE])).toBe("findings");
    expect(verdictOf([NOTE])).toBe("approved");
    expect(verdictOf([])).toBe("approved");
  });

  it("lists path:line, severity, rating source and body", () => {
    expect(findingList([BLOCKING, NOTE])).toBe("- `a.ts:3` (major, jev) null deref\n- `b.ts` (minor, jev) rename x");
  });
});

describe("reviewBody", () => {
  it("is pinned with both lists; its marker parses back", () => {
    const body = reviewBody([BLOCKING, NOTE], "Mostly fine.", HEAD);

    expect(body).toBe([`<!-- github-issue-system:review head=${HEAD} verdict=findings -->`, "Mostly fine.", "", "Blocking findings:", "- `a.ts:3` (major, jev) null deref", "", "Notes (not blocking):", "- `b.ts` (minor, jev) rename x"].join("\n"));
    expect(parseReviewMarker(body)).toEqual({ head: HEAD, verdict: "findings" });
  });

  it("an approval without findings and without a summary", () => {
    expect(reviewBody([], "", HEAD)).toBe([`<!-- github-issue-system:review head=${HEAD} verdict=approved -->`, "No summary.", "", "Blocking findings:", "none", "", "Notes (not blocking):", "none"].join("\n"));
  });
});

const argv = (state: string, description: string) => ["gh", "api", "--method", "POST", `repos/o/r/statuses/${HEAD}`, "-f", `state=${state}`, "-f", "context=github-issue-system/review", "-f", `description=${description}`];

describe("statusArgv", () => {
  it("approved without notes", () => {
    expect(statusArgv("o/r", HEAD, [])).toEqual(argv("success", "approved"));
  });

  it("approved with notes", () => {
    expect(statusArgv("o/r", HEAD, [NOTE])).toEqual(argv("success", "approved, 1 notes"));
  });

  it("blocking findings", () => {
    expect(statusArgv("o/r", HEAD, [BLOCKING, NOTE])).toEqual(argv("failure", "1 blocking findings"));
  });
});

describe("reviewBody size", () => {
  it("never exceeds REVIEW_BODY_MAX and keeps the marker as its first line, however many findings", () => {
    const many = Array.from({ length: 400 }, (_, i): RatedFinding => ({ path: `f${String(i)}.ts`, line: i, severity: "major", body: "x".repeat(900), blocking: true, source: "jev" }));
    const body = reviewBody(many, "s".repeat(5000), HEAD);

    expect([...body].length).toBeLessThanOrEqual(LIMITS.REVIEW_BODY_MAX + 1);
    expect(body.startsWith(`<!-- github-issue-system:review head=${HEAD} verdict=findings -->`)).toBe(true);
  });
});
