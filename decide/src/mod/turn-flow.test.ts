import { describe, expect, it } from "vitest";
import { INCIDENT } from "../../claude-tests/incident.ts";
import { CONTINUE_PROMPT } from "./questions.ts";
import { OPEN_QUESTION_NOTICE } from "./turn-end.ts";
import { askUser, decideOpen, deciderAnswered, EXTRACT_MODEL, judge } from "./turn-flow.ts";
import type { Io } from "./turn-flow.ts";
import type { JevAnswer, JevInput } from "./verdict.ts";

const EXCERPT = "**Open decision:** which way to go:";
const ANSWER = `Half of it is done.\n\n${EXCERPT}\n\n- **A** keep the server\n- **B** drop the server\n\nThe plan is at /p/plan.md.`;
const IDENTITY = "Open decision: which way to go:";

type Fake = {
  jev?: Array<ReadonlyArray<JevAnswer> | undefined>;
  model?: Record<string, Array<string | undefined>>;
  advisor?: string;
  ask?: { result?: unknown; deny?: string } | Error;
  spawn?: string;
  panes?: Record<string, boolean>;
};

function fakeIo(fx: Fake) {
  const log: Array<string> = [];
  const jevInputs: Array<JevInput> = [];
  const models: Array<string> = [];
  const notified: Array<string> = [];
  const submitted: Array<{ text: string; identity: string }> = [];
  const asked: Array<unknown> = [];
  const spawned: Array<string> = [];
  const steps: Array<string> = [];
  const jev = [...(fx.jev ?? [])];

  const io: Io = {
    log: (text) => log.push(text),
    task: async () => "Ship the feature.",
    jev: async (input) => {
      jevInputs.push(input);

      return jev.shift();
    },
    complete: async (model) => {
      models.push(model);

      return fx.model?.[model]?.shift();
    },
    advisorModel: async () => fx.advisor,
    notify: async (text) => {
      notified.push(text);
    },
    submit: (text, identity) => submitted.push({ text, identity }),
    ask: async (input) => {
      asked.push(input);

      steps.push("ask");

      if (fx.ask instanceof Error) {
        throw fx.ask;
      }

      return fx.ask ?? { deny: "no answer stub" };
    },
    spawn: async (prompt) => {
      spawned.push(prompt);

      return fx.spawn;
    },
    openPane: async (path) => {
      steps.push(`open ${path}`);

      return fx.panes?.[path] ?? false;
    },
    closePane: async () => {
      steps.push("close");
    },
    aborted: () => false,
  };

  return { io, log, jevInputs, models, notified, submitted, asked, spawned, steps };
}

const choice = (c: string, probabilities: Record<string, number>): JevAnswer => ({ type: "choice", choice: c, probabilities });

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
});

describe("askUser (headless off)", () => {
  it("opens the named markdown file, asks, closes the pane, then submits the answer", async () => {
    const f = fakeIo({ ask: { result: { answers: { [IDENTITY]: "B" } } }, panes: { "/p/plan.md": true } });

    await askUser(f.io, ANSWER, IDENTITY, EXCERPT);

    expect(f.steps).toEqual(["open /p/plan.md", "ask", "close"]);
    expect(f.submitted).toEqual([{ text: `The user answered the open points of your last answer:\n\n- ${IDENTITY}\n  -> B: drop the server\n\nContinue the task with these answers.`, identity: IDENTITY }]);
    expect(f.notified).toEqual([]);
  });

  it("a refused dialog (Esc) still closes the pane and notifies instead of submitting", async () => {
    const f = fakeIo({ ask: new Error("$.ui.ask: no answer"), panes: { "/p/plan.md": true } });

    await askUser(f.io, ANSWER, IDENTITY, EXCERPT);

    expect(f.steps).toEqual(["open /p/plan.md", "ask", "close"]);
    expect(f.submitted).toEqual([]);
    expect(f.notified).toEqual([`${OPEN_QUESTION_NOTICE}${IDENTITY}`]);
  });

  it("a deny (no AskUserQuestion tool) notifies", async () => {
    const f = fakeIo({ ask: { deny: "that agent has no tool named AskUserQuestion" } });

    await askUser(f.io, ANSWER, IDENTITY, EXCERPT);

    expect(f.submitted).toEqual([]);
    expect(f.notified.length).toBe(1);
  });

  it("no options found (deterministic and two extraction tries fail): notifies, never asks", async () => {
    const f = fakeIo({ model: { [EXTRACT_MODEL]: ["no json", "still none"] } });

    await askUser(f.io, "Should I go on?", "Should I go on?", "Should I go on?");

    expect(f.models).toEqual([EXTRACT_MODEL, EXTRACT_MODEL]);
    expect(f.asked).toEqual([]);
    expect(f.notified).toEqual([`${OPEN_QUESTION_NOTICE}Should I go on?`]);
  });

  it("the extraction's second try counts", async () => {
    const f = fakeIo({ model: { [EXTRACT_MODEL]: ["oops", JSON.stringify({ questions: [{ question: "Go on?", options: ["yes", "no"] }] })] }, ask: { result: { answers: { "Go on?": "yes" } } } });

    await askUser(f.io, "Should I go on?", "Should I go on?", "Should I go on?");

    expect(f.submitted[0]?.text).toContain("- Go on?\n  -> yes: yes");
  });
});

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
