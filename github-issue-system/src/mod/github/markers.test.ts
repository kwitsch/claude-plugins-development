import { describe, expect, it } from "vitest";
import { claimBody, parseClaim, parseReviewMarker, parseStuck, reviewMarker, stuckBody } from "./markers.ts";

const SID = "123e4567-e89b-12d3-a456-426614174000";
const HEAD = "0123456789abcdef0123456789abcdef01234567";

describe("claim marker", () => {
  it("builds the claim comment and parses it back", () => {
    const body = claimBody(SID, "gis-7-1765000000", "fix/issue-7-crash");

    expect(body).toBe(`<!-- github-issue-system:claimed session=${SID} name=gis-7-1765000000 branch=fix/issue-7-crash -->\nWorking on this in a background session.`);
    expect(parseClaim(body)).toEqual({ sessionId: SID, name: "gis-7-1765000000", branch: "fix/issue-7-crash" });
  });

  it.each([
    "",
    "<!-- github-issue-system:claimed session= name=x branch=y -->",
    "<!-- github-issue-system:claimed session=a b name=x branch=y -->",
    "<!-- other:claimed session=a name=x branch=y -->",
    "<!-- github-issue-system:claimed session=a name=x -->",
  ])("refuses a malformed claim %j", (body) => {
    expect(parseClaim(body)).toBeUndefined();
  });
});

describe("stuck marker", () => {
  it("builds the stuck comment with its reason and reads the reason back", () => {
    const body = stuckBody("session ended without a PR");

    expect(body).toBe("<!-- github-issue-system:stuck -->\ngithub-issue-system stopped working on this issue: session ended without a PR. Delete this comment and every claim comment of the plugin to retry.");
    expect(parseStuck(body)).toBe("session ended without a PR");
  });

  it("drops control characters from the reason", () => {
    expect(parseStuck(stuckBody("a\u0007b"))).toBe("ab");
  });

  it("a bare marker reads as stuck; no marker is undefined", () => {
    expect(parseStuck("<!-- github-issue-system:stuck -->")).toBe("stuck");
    expect(parseStuck("just a comment")).toBeUndefined();
  });
});

describe("review marker", () => {
  it("builds the marker and parses it inside a review body", () => {
    expect(reviewMarker(HEAD, "approved")).toBe(`<!-- github-issue-system:review head=${HEAD} verdict=approved -->`);
    expect(parseReviewMarker(`${reviewMarker(HEAD, "findings")}\nSummary`)).toEqual({ head: HEAD, verdict: "findings" });
  });

  it.each([
    `<!-- github-issue-system:review head=${HEAD} verdict=maybe -->`,
    "<!-- github-issue-system:review head=XYZ verdict=approved -->",
    `<!-- github-issue-system:review verdict=approved head=${HEAD} -->`,
    "no marker",
  ])("refuses a malformed review marker %j", (body) => {
    expect(parseReviewMarker(body)).toBeUndefined();
  });
});

const quoted = (marker: string) => `> ${marker}\nAs I said above.`;

describe("markers must head the body", () => {
  it("a marker quoted in a reply or placed later in a body is not read", () => {
    expect(parseClaim(quoted(claimBody("s", "n", "b").split("\n")[0] ?? ""))).toBeUndefined();
    expect(parseClaim(`Hello\n${claimBody("abc-1", "n", "b")}`)).toBeUndefined();
    expect(parseReviewMarker(`Summary\n${reviewMarker(HEAD, "approved")}`)).toBeUndefined();
    expect(parseStuck(`quote: ${stuckBody("x")}`)).toBeUndefined();
  });

  it("a stuck reason that itself holds the closing phrase is read up to the last one", () => {
    expect(parseStuck(stuckBody("it said. Delete this comment and then died"))).toBe("it said. Delete this comment and then died");
  });
});
