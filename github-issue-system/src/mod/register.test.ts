import type { On } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";
import { ISSUES_BATCH_REFUSAL, OFF_ANSWER, onAnswer } from "./control.ts";
import { JEV_TOOL } from "./jev/request.ts";
import { LIMITS } from "./limits.ts";
import { PANE_ID, PANE_TITLE } from "./pane.ts";

const TOOL = "mcp__github-issue-system__issues";
const START = { cwd: "/proj", surface: "terminal" as const, isInteractive: true };
const SID = "123e4567-e89b-12d3-a456-426614174000";

const node = (number: number, title: string, label: string, createdAt: string) => ({ number, title, url: `https://github.com/o/r/issues/${String(number)}`, body: "Body.", createdAt, labels: { nodes: [{ name: label }] }, comments: { nodes: [] }, closedByPullRequestsReferences: { nodes: [] } });

const ISSUES = { data: { repository: { issues: { nodes: [node(7, "Fix crash", "bug", "2026-11-01T00:00:00Z"), node(8, "Add docs", "enhancement", "2026-11-02T00:00:00Z")] } } } };

const value = (exitCode: number, stdout: string, stderr = "") => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } });

type Fixture = { repoGate?: Promise<void>; repoFails?: boolean; dispatch?: "ok" | "fail"; jev?: Array<string> };

function setup(on: On, fx: Fixture = {}) {
  const specs: Array<{ name: unknown; isDeferred: unknown }> = [];
  const runs: Array<{ argv: Array<string>; stdin: string | undefined }> = [];
  const jevInputs: Array<unknown> = [];
  const logs: Array<string> = [];
  const opened: Array<{ id: string; title: unknown }> = [];
  const closed: Array<string> = [];
  const jev = [...(fx.jev ?? [])];
  const clock = mock.clock(on);
  const hang = new Promise<never>(() => {});

  on("tool.register", async (_$, e) => {
    specs.push({ name: e.name, isDeferred: e.isDeferred });

    return { value: { tool: `mcp__github-issue-system__${String(e.name)}` } };
  });

  on("process.run", async (_$, e) => {
    const argv = [...e.argv];
    const [cmd, a1, a2] = argv;

    runs.push({ argv, stdin: e.init?.stdin });

    if (cmd === "gh" && a1 === "repo") {
      await fx.repoGate;

      return fx.repoFails === true ? value(1, "", "gh: not a git repository") : value(0, JSON.stringify({ nameWithOwner: "o/r", url: "https://github.com/o/r", defaultBranchRef: { name: "main" } }));
    }

    if (cmd === "gh" && a1 === "api" && a2 === "user") {
      return value(0, "me\n");
    }

    if (cmd === "gh" && a1 === "api" && a2 === "graphql") {
      return value(0, JSON.stringify(argv.some((a) => a.includes("states:CLOSED")) ? { data: { repository: { issues: { nodes: [] } } } } : ISSUES));
    }

    if (cmd === "gh" && a1 === "issue" && a2 === "view") {
      return value(0, JSON.stringify({ comments: [] }));
    }

    if (cmd === "claude" && a1 === "agents") {
      return value(0, "[]");
    }

    if (cmd === "claude" && a1 === "--worktree") {
      return fx.dispatch === "ok" ? value(0, `Started ${SID}\n`) : value(1, "", "boom");
    }

    return value(0, "");
  });

  on("tool.call", (_$, e) => {
    if (e.tool === JEV_TOOL) {
      jevInputs.push(e["state"]);

      const next = jev.shift() ?? "deny";

      if (next === "hang") {
        return hang;
      }

      return next === "deny" ? { deny: `no tool named "${JEV_TOOL}" in this session` } : { result: [{ type: "text", text: next }], text: next };
    }

    return { result: "beneath" };
  });

  on("ui.log", (_$, e) => {
    logs.push(String(e.text));

    return { value: undefined };
  });

  on("ui.open", (_$, e) => {
    opened.push({ id: String(e.id), title: e.title });

    return { value: { isPlaced: true } };
  });

  on("ui.close", (_$, e) => {
    closed.push(String(e.id));

    return { value: undefined };
  });

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  on("session.end", (_$, e) => ({ sessionId: String(e.sessionId) }));

  on("turn.start", (_$, e) => ({ turnId: e.turnId }));

  return { specs, runs, jevInputs, logs, opened, closed, clock };
}

const answerOf = (v: unknown) => {
  const a: { result?: string; deny?: string } = typeof v === "object" && v !== null ? v : {};

  return a;
};

const call = async ($: Engine, mode: unknown) => answerOf(await $.tool.call({ tool: TOOL, mode }));

const agentRuns = (w: ReturnType<typeof setup>) => w.runs.filter((r) => r.argv[0] === "claude" && r.argv[1] === "agents").length;

const FAILED = "#7 Fix crash · high* · needs attention · dispatch failed: boom\n#8 Add docs · normal* · needs attention · dispatch failed: boom";

test("session.start registers the issues tool, deferred", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  expect(w.specs).toEqual([{ name: "issues", isDeferred: true }]);
});

test("on is refused in a non-interactive session and starts nothing", async ($, on) => {
  const w = setup(on);

  await $.session.start({ cwd: "/proj", surface: null, isInteractive: false });

  expect(await call($, "on")).toEqual({ deny: ISSUES_BATCH_REFUSAL });

  await w.clock.advance(LIMITS.TICK_MS);

  expect(w.runs).toEqual([]);
  expect(w.opened).toEqual([]);
});

test("on is refused with gh's error when the repository cannot be resolved", async ($, on) => {
  const w = setup(on, { repoFails: true });

  await $.session.start(START);

  const a = await call($, "on");

  expect(a.deny?.includes("gh: not a git repository")).toBe(true);
  expect(w.opened).toEqual([]);
});

test("on opens the pane and ticks at once (dispatch and claim), status lists the tickets, off closes the pane and stops the timer", async ($, on) => {
  const w = setup(on, { dispatch: "ok" });

  await $.session.start(START);

  expect(await call($, "on")).toEqual({ result: onAnswer("o/r") });

  await w.clock.settle();

  expect(w.opened).toEqual([{ id: PANE_ID, title: PANE_TITLE }]);
  expect(w.runs.filter((r) => r.argv[1] === "--worktree").map((r) => r.argv[2])).toEqual(["gis-7-0", "gis-8-0"]);

  expect(w.runs.filter((r) => r.argv[2] === "comment").map((r) => r.stdin?.split("\n")[0])).toEqual([
    `<!-- github-issue-system:claimed session=${SID} name=gis-7-0 branch=fix/issue-7-fix-crash -->`,
    `<!-- github-issue-system:claimed session=${SID} name=gis-8-0 branch=feat/issue-8-add-docs -->`,
  ]);

  expect(await call($, "status")).toEqual({ result: "#7 Fix crash · high* · building\n#8 Add docs · normal* · building" });

  expect(await call($, "off")).toEqual({ result: OFF_ANSWER });

  expect(w.closed).toEqual([PANE_ID]);

  const before = w.runs.length;

  await w.clock.advance(LIMITS.TICK_MS);

  expect(w.runs.length).toBe(before);
});

test("the timer ticks every TICK_MS while on", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await call($, "on");

  await w.clock.settle();

  expect(agentRuns(w)).toBe(1);

  await w.clock.advance(LIMITS.TICK_MS);

  expect(agentRuns(w)).toBe(2);
});

test("jev missing (deny): priorities fall back to the rule and the debug log says why", async ($, on) => {
  const w = setup(on);

  await $.session.start(START);

  await call($, "on");

  await w.clock.settle();

  expect(w.jevInputs.length).toBe(2);
  expect(w.logs.some((l) => l.startsWith("jev-api gave no usable answer"))).toBe(true);

  expect(await call($, "status")).toEqual({ result: FAILED });
});

test("jev answering: the rated priority shows without the rule marker", async ($, on) => {
  const low = JSON.stringify([{ type: "choice", confidence: 0.9, choice: "low", probabilities: { high: 0.05, normal: 0.05, low: 0.9 } }]);
  const w = setup(on, { jev: [low] });

  await $.session.start(START);

  await call($, "on");

  await w.clock.settle();

  expect(answerOf(await call($, "status")).result?.split("\n")[0]).toBe("#7 Fix crash · low · needs attention · dispatch failed: boom");
});

test("jev hanging: cut at JEV_WAIT_MS, then paused, so the second rating uses the rule without a call", async ($, on) => {
  const w = setup(on, { jev: ["hang"] });

  await $.session.start(START);

  await call($, "on");

  await w.clock.settle();

  await w.clock.advance(LIMITS.JEV_WAIT_MS);

  expect(w.jevInputs.length).toBe(1);
  expect(w.logs.some((l) => l.startsWith("jev-api timed out"))).toBe(true);

  expect(await call($, "status")).toEqual({ result: FAILED });
});

test("a bad mode is refused", async ($, on) => {
  setup(on);

  await $.session.start(START);

  expect(await call($, "maybe")).toEqual({ deny: "issues: mode must be on, off or status" });
});

test("off while on is resolving the repository starts no timer, pane or tick", async ($, on) => {
  const gate = { open: () => {} };

  const w = setup(on, {
    repoGate: new Promise<void>((resolve) => {
      gate.open = resolve;
    }),
  });

  await $.session.start(START);

  const pending = call($, "on");

  await call($, "off");

  gate.open();

  expect(answerOf(await pending).deny).toContain("stopped or restarted");

  await w.clock.advance(LIMITS.TICK_MS);

  expect(w.opened).toEqual([]);
  expect(agentRuns(w)).toBe(0);
});
