import { describe, expect, it } from "vitest";
import { LIMITS } from "./limits.ts";
import { capMap, capSet } from "./tracked.ts";

describe("LIMITS", () => {
  it("pins every constant", () => {
    expect(LIMITS).toEqual({
      TICK_MS: 60_000,
      MAX_SESSIONS: 2,
      MAX_REVIEWS: 2,
      MAX_ROUNDS: 3,
      STUCK_AFTER_MS: 7_200_000,
      NO_PR_GRACE_MS: 900_000,
      REVIEW_TIMEOUT_MS: 1_200_000,
      MAX_TRACKED: 512,
      MAX_CLEANUP_TRIES: 3,
      JEV_WAIT_MS: 10_000,
      JEV_PAUSE_MS: 60_000,
      PRIORITY_PER_TICK: 2,
      CALL_TIMEOUT_MS: 30_000,
      DISPATCH_TIMEOUT_MS: 60_000,
      REVIEW_OUTPUT_MAX: 1_048_576,
      MAX_REVIEW_FAILURES: 2,
      MAX_PUBLISH_FAILURES: 5,
      REVIEW_RETRY_MS: 300_000,
      COPILOT_LIMIT_PAUSE_MS: 3_600_000,
      COPILOT_FAIL_PAUSE_MS: 900_000,
      ISSUE_BODY_MAX: 8000,
      REVIEW_BODY_MAX: 60_000,
      USER_ASK_MS: 600_000,
      MAX_ISSUE_PAGES: 5,
    });
  });
});

describe("capSet", () => {
  it("holds exactly MAX_TRACKED entries without dropping one", () => {
    const s = new Set<number>();

    for (let i = 0; i < LIMITS.MAX_TRACKED; i++) {
      capSet(s, i);
    }

    expect(s.size).toBe(LIMITS.MAX_TRACKED);
    expect(s.has(0)).toBe(true);
  });

  it("drops the oldest entry past MAX_TRACKED", () => {
    const s = new Set<number>();

    for (let i = 0; i <= LIMITS.MAX_TRACKED; i++) {
      capSet(s, i);
    }

    expect(s.size).toBe(LIMITS.MAX_TRACKED);
    expect(s.has(0)).toBe(false);
    expect(s.has(LIMITS.MAX_TRACKED)).toBe(true);
  });

  it("a re-added entry becomes the newest and survives the next drop", () => {
    const s = new Set<number>();

    for (let i = 0; i < LIMITS.MAX_TRACKED; i++) {
      capSet(s, i);
    }

    capSet(s, 0);

    capSet(s, LIMITS.MAX_TRACKED);

    expect(s.has(0)).toBe(true);
    expect(s.has(1)).toBe(false);
  });
});

describe("capMap", () => {
  it("drops the oldest key past MAX_TRACKED and keeps the latest value", () => {
    const m = new Map<number, string>();

    for (let i = 0; i <= LIMITS.MAX_TRACKED; i++) {
      capMap(m, i, `v${String(i)}`);
    }

    capMap(m, 5, "again");

    expect(m.size).toBe(LIMITS.MAX_TRACKED);
    expect(m.has(0)).toBe(false);
    expect(m.get(5)).toBe("again");
    expect([...m.keys()].at(-1)).toBe(5);
  });
});
