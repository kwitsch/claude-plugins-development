import { describe, expect, it } from "vitest";
import type { JevAnswer } from "../jev/answer.ts";
import { JEV_TOP, topChoice } from "../jev/answer.ts";
import type { Finding } from "../review/verdict.ts";
import { MAX_RATED, rateFindings, severityRequest } from "./severity.ts";

const f = (severity: Finding["severity"], body = "b", line: number | null = 1): Finding => ({ path: "a.ts", line, severity, body });
const pick = (c: string, p: number, other: string, q = 1 - p): JevAnswer => ({ type: "choice", choice: c, probabilities: { [c]: p, [other]: q } });

const CRITERIA = { blocking: "the change is incorrect, insecure, misses an issue requirement or breaks tests; it must be fixed before merge", minor: "an improvement or nit; the change is correct without it" };

describe("constants", () => {
  it("pin the threshold and the batch size", () => {
    expect(JEV_TOP).toBe(0.7);
    expect(MAX_RATED).toBe(10);
  });
});

describe("severityRequest", () => {
  it("asks one choice question per major or minor finding; blockers are never asked", () => {
    expect(severityRequest("Fix crash", "Looks ok", [f("blocker"), f("major", "m", 3), f("minor", "n", null)])).toEqual({
      state: "Issue: Fix crash\n\nReview summary: Looks ok",
      timeout: 8,
      overflow: "error",
      questions: [
        { type: "choice", instructions: "Rate this code review finding. a.ts:3 (reviewer severity major): m", criteria: CRITERIA },
        { type: "choice", instructions: "Rate this code review finding. a.ts (reviewer severity minor): n", criteria: CRITERIA },
      ],
    });
  });

  it("asks nothing for blockers only", () => {
    expect(severityRequest("t", "s", [f("blocker")])).toBeUndefined();
  });

  it("asks at most MAX_RATED questions", () => {
    expect(severityRequest("t", "s", Array.from({ length: 11 }, () => f("minor")))?.questions.length).toBe(10);
  });
});

describe("rateFindings", () => {
  it("a blocker is blocking by rule", () => {
    expect(rateFindings([f("blocker")], [pick("minor", 0.99, "blocking")])).toEqual([{ ...f("blocker"), blocking: true, source: "rule" }]);
  });

  it("minor at 0.69 is blocking, at 0.7 minor", () => {
    expect(rateFindings([f("major")], [pick("minor", 0.69, "blocking")])[0]).toMatchObject({ blocking: true, source: "rule" });
    expect(rateFindings([f("major")], [pick("minor", 0.7, "blocking")])[0]).toMatchObject({ blocking: false, source: "jev" });
  });

  it("a minor choice that is not the highest is blocking", () => {
    expect(rateFindings([f("minor")], [pick("minor", 0.7, "blocking", 0.8)])[0]).toMatchObject({ blocking: true, source: "rule" });
  });

  it("a confident blocking choice is blocking by jev", () => {
    expect(rateFindings([f("minor")], [pick("blocking", 0.9, "minor")])[0]).toMatchObject({ blocking: true, source: "jev" });
  });

  it("no answer: everything blocking by rule", () => {
    expect(rateFindings([f("major"), f("minor")], undefined).map((r) => [r.blocking, r.source])).toEqual([
      [true, "rule"],
      [true, "rule"],
    ]);
  });

  it("the finding beyond MAX_RATED is blocking; answers map past interleaved blockers", () => {
    const findings = [f("blocker"), ...Array.from({ length: 11 }, () => f("minor"))];
    const answers = Array.from({ length: 10 }, () => pick("minor", 0.9, "blocking"));
    const rated = rateFindings(findings, answers);

    expect(rated.filter((r) => !r.blocking).length).toBe(10);
    expect(rated[0]).toMatchObject({ blocking: true, source: "rule" });
    expect(rated[11]).toMatchObject({ blocking: true, source: "rule" });
  });
});

describe("topChoice", () => {
  it("answers nothing for a noul answer or for none", () => {
    expect(topChoice({ type: "noul", noul: 0.9 })).toBeUndefined();
    expect(topChoice(undefined)).toBeUndefined();
  });
});
