import { describe, expect, test } from "vitest";
import { binaryCandidates, reviewsRemaining } from "./coderabbit.ts";

const CAPTURED = "{ \"type\": \"status\", \"phase\": \"usage\", \"status\": \"partial\", \"organization\": \"redacted\", \"includedReviews\": { \"state\": \"available\", \"repository\": \"redacted\", \"fullCapacityInMs\": 0, \"limit\": 3, \"remaining\": 3, \"rollingWindowMs\": 3600000 }, \"billingPeriod\": { \"state\": \"available\", \"scope\": \"user\", \"usageBillingStatus\": \"inactive\", \"user\": \"redacted\", \"reviewsCount\": 10, \"reviewSpendingCap\": null, \"resetsAt\": \"2026-12-08T00:00:00.000Z\" }, \"reviewCredits\": { \"prepaid\": { \"state\": \"unavailable\", \"reason\": \"lookup_failed\" }, \"legacyCli\": { \"state\": \"unavailable\", \"reason\": \"lookup_failed\" } } }\n";

const usage = (remaining: unknown) => JSON.stringify({ type: "status", phase: "usage", includedReviews: { state: "available", limit: 3, remaining } });

describe("reviewsRemaining", () => {
  const rows: Array<[string, string, number | undefined]> = [
    ["captured CLI output", CAPTURED, 3],
    ["remaining 0", usage(0), 0],
    ["remaining 1", usage(1), 1],
    ["NDJSON with the usage object on line 2", `${JSON.stringify({ type: "status", phase: "auth" })}\n${usage(2)}\n`, 2],
    ["missing includedReviews", JSON.stringify({ type: "status", phase: "usage" }), undefined],
    ["includedReviews is an array", JSON.stringify({ includedReviews: [1] }), undefined],
    ["negative remaining", usage(-1), undefined],
    ["non-integer remaining", usage(1.5), undefined],
    ["string remaining", usage("3"), undefined],
    ["null remaining", usage(null), undefined],
    ["non-JSON output", "Error: not logged in", undefined],
    ["empty output", "", undefined],
  ];

  test.each(rows)("%s", (_name, stdout, want) => expect(reviewsRemaining(stdout)).toBe(want));
});

describe("binaryCandidates", () => {
  const rows: Array<[string, string | undefined, string | undefined, Array<string>]> = [
    ["PATH dirs in order, then ~/.local/bin", "/usr/bin:/bin", "/home/u", ["/usr/bin/coderabbit", "/bin/coderabbit", "/home/u/.local/bin/coderabbit"]],
    ["empty dirs are skipped", "/usr/bin::/bin:", undefined, ["/usr/bin/coderabbit", "/bin/coderabbit"]],
    ["relative entries are skipped", ".:bin:node_modules/.bin:/usr/bin", undefined, ["/usr/bin/coderabbit"]],
    ["only relative entries", ".", "/home/u", ["/home/u/.local/bin/coderabbit"]],
    ["duplicates are dropped", "/home/u/.local/bin:/usr/bin", "/home/u", ["/home/u/.local/bin/coderabbit", "/usr/bin/coderabbit"]],
    ["a trailing slash is not doubled", "/opt/cr/", undefined, ["/opt/cr/coderabbit"]],
    ["no PATH, no home", undefined, undefined, []],
    ["no PATH, a home", undefined, "/home/u", ["/home/u/.local/bin/coderabbit"]],
  ];

  test.each(rows)("%s", (_name, pathVar, home, want) => expect(binaryCandidates("coderabbit", pathVar, home)).toEqual(want));
});
