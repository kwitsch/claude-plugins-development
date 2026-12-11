import { describe, expect, it } from "vitest";
import { INCIDENT } from "../../../test/fixtures/incident.ts";
import { ANSWER, choice, EXCERPT, fakeIo, IDENTITY } from "../../../test/support/fake-io.ts";
import { CONTINUE_PROMPT } from "../prompts.ts";
import { EXTRACT_MODEL } from "./ask.ts";
import { decideOpen, deciderAnswered } from "./decide.ts";

describe("decideOpen (headless on)", () => {
  it("tier 0: jev decides with a clear lead, no advisor and no agent", async () => {
    const f = fakeIo({ jev: [[choice("o2", { o1: 0.05, o2: 0.95 })]], advisor: "fable" });

    expect(await decideOpen(f.io, ANSWER, IDENTITY, EXCERPT)).toBeUndefined();

    expect(f.models).toEqual([]);
    expect(f.spawned).toEqual([]);
    expect(f.submitted[0]?.text).toContain("-> B: drop the server (decided by jev)");
    expect(f.asked).toEqual([]);
  });

  it("tier 1: jev unsure, the advisor model picks", async () => {
    const f = fakeIo({ jev: [[choice("o2", { o1: 0.4, o2: 0.6 })]], advisor: "fable", model: { fable: ["{\"answers\":[{\"id\":\"q1\",\"option\":\"o1\"}]}"] } });

    await decideOpen(f.io, ANSWER, IDENTITY, EXCERPT);

    expect(f.models).toEqual(["fable"]);
    expect(f.submitted[0]?.text).toContain("-> A: keep the server (decided by advisor model)");
  });

  it("tier 2: no advisor model set, the decider agent starts and its answer is submitted later", async () => {
    const f = fakeIo({ jev: [undefined], spawn: "agent-1" });

    const started = await decideOpen(f.io, ANSWER, IDENTITY, EXCERPT);

    expect(started?.agentId).toBe("agent-1");
    expect(f.submitted).toEqual([]);

    if (started !== undefined) {
      deciderAnswered(f.io, started.pending, "[{\"id\":\"q1\",\"answer\":\"A: keep the server\",\"reason\":\"r\"}]");
    }

    expect(f.submitted[0]?.text).toContain("-> A: keep the server (decided by decider agent)");
  });

  it("the agent does not start and nothing was decided: the continue prompt", async () => {
    const f = fakeIo({ jev: [undefined] });

    await decideOpen(f.io, ANSWER, IDENTITY, EXCERPT);

    expect(f.submitted).toEqual([{ text: CONTINUE_PROMPT, identity: IDENTITY }]);
  });

  it("no questions found: the continue prompt, no tier runs", async () => {
    const f = fakeIo({ model: { [EXTRACT_MODEL]: [undefined, undefined] } });

    await decideOpen(f.io, INCIDENT.replaceAll("- ", ""), "x", "Which way to go:");

    expect(f.jevInputs).toEqual([]);
    expect(f.submitted).toEqual([{ text: CONTINUE_PROMPT, identity: "x" }]);
  });
});
