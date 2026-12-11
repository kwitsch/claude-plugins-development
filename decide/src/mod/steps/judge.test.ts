import { describe, expect, it } from "vitest";
import { ANSWER, choice, EXCERPT, fakeIo } from "../../../test/support/fake-io.ts";
import { judge } from "./judge.ts";

describe("judge", () => {
  it("a located paragraph gets the paragraph check; at 0.5 the answer is open", async () => {
    const f = fakeIo({ jev: [[choice("done", { done: 0.9, open_decision: 0.1 }), choice("p2", { none: 0.1, p2: 0.9 })], [{ type: "noul", noul: 0.5 }]] });

    expect(await judge(f.io, ANSWER)).toEqual({ state: "open_decision", excerpt: EXCERPT, source: "jev" });

    expect(f.jevInputs.length).toBe(2);
    expect(f.jevInputs[1]?.state).toBe(EXCERPT);
  });

  it("no paragraph located: one request only", async () => {
    const f = fakeIo({ jev: [[choice("done", { done: 0.9, info: 0.1 }), choice("none", { none: 1 })]] });

    expect((await judge(f.io, "All done.")).state).toBe("done");

    expect(f.jevInputs.length).toBe(1);
  });

  it("jev missing or failing: the regex fallback, logged", async () => {
    const f = fakeIo({ jev: [undefined] });

    expect(await judge(f.io, "Use A?")).toEqual({ state: "open_decision", excerpt: "Use A?", source: "fallback" });

    expect(f.log).toEqual(["verdict open_decision (fallback)"]);
  });

  it("a marked hand-off is open without asking jev, even after a findings report", async () => {
    const f = fakeIo({ jev: [] });
    const answer = "- F1: report text, all findings listed.\n\nDecision needed: Fix F1 against the spec?\n- Fix\n- Keep";

    expect(await judge(f.io, answer)).toEqual({ state: "open_decision", excerpt: "Decision needed: Fix F1 against the spec?\n- Fix\n- Keep", source: "marker" });

    expect(f.jevInputs.length).toBe(0);
  });
});
