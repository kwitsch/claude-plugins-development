import type { ToolCallResult } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import { offered } from "../../test/support/engine.ts";
import { questionsOf } from "../../test/support/asked.ts";
import { CWD, JEV_TOOLS } from "../../test/support/constants.ts";
import { keysOf } from "../../test/support/records.ts";
import { REQUEST_TOOL } from "../../test/support/world.ts";
import type { Msg, On } from "../../test/support/types.ts";
import type { Dict } from "../../test/support/world.ts";

type Asked = { type: string; instructions: string; state: string; criteria?: unknown };

const noResult = (_e: Dict): ToolCallResult => ({ result: undefined });

function base(on: On, jev: (q: Asked) => Dict, messages: Array<Msg> = []) {
  const sent: Array<Asked> = [];
  let beneath: (e: Dict) => ToolCallResult = noResult;

  mock.store(on, {});

  mock.clock(on);

  on("session.cwd", () => ({ value: CWD }));

  on("session.messages", () => ({ value: messages }));

  on("ui.status", () => ({ value: undefined }));

  on("tool.list", () => ({ value: JEV_TOOLS }));

  on("tool.call", (_$, e) => {
    if (e.tool !== REQUEST_TOOL) {
      return beneath(e);
    }

    const asked = questionsOf(e.questions).map((b): Asked => ({ ...b, state: String(e.state) }));

    sent.push(...asked);

    return { result: JSON.stringify(asked.map((q) => jev(q))) };
  });

  return { sent, other: (fn: typeof beneath) => void (beneath = fn) };
}

test("A general-purpose subagent is switched only when Jev is confident; an explicit type is kept", async ($, on) => {
  let p = 0.92;
  const { sent, other } = base(on, () => ({ type: "choice", choice: "Explore", probabilities: { Explore: p, "general-purpose": 1 - p }, confidence: 0.85 }));

  on("agent.offer", () => ({ isOffered: true }));

  const spawned: Array<unknown> = [];

  other((e) => {
    spawned.push(e.subagent_type);

    return { result: undefined };
  });

  await $.agent.offer(offered("general-purpose", "General tasks"));

  await $.agent.offer(offered("Explore", "Read-only codebase search"));

  await $.tool.call({ tool: "Agent", description: "find usages", prompt: "Find every caller of addTodo", tool_use_id: "a1" });

  await $.tool.call({ tool: "Agent", description: "plan", prompt: "Find every caller of addTodo", subagent_type: "Plan", tool_use_id: "a2" });

  await $.tool.call({ tool: "Agent", description: "find usages", prompt: "Find every caller of addTodo", subagent_type: "claude", tool_use_id: "a3" });

  p = 0.6;

  await $.tool.call({ tool: "Agent", description: "find usages", prompt: "Find every caller of addTodo", tool_use_id: "a4" });

  expect(spawned).toEqual(["Explore", "Plan", "Explore", undefined]);
  expect(sent.map((q) => q.type)).toEqual(["choice", "choice", "choice"]);
  expect(sent[0].criteria).toEqual({ "general-purpose": "General tasks", Explore: "Read-only codebase search" });
});

test("An Agent call with a specific type makes no Jev request", async ($, on) => {
  const { sent, other } = base(on, () => ({ type: "choice", choice: "Explore", probabilities: { Explore: 0.99 }, confidence: 0.9 }));

  on("agent.offer", () => ({ isOffered: true }));

  const spawned: Array<unknown> = [];

  other((e) => {
    spawned.push(e.subagent_type);

    return { result: undefined };
  });

  await $.agent.offer(offered("general-purpose", "General tasks"));

  await $.agent.offer(offered("Explore", "Read-only codebase search"));

  await $.tool.call({ tool: "Agent", description: "plan", prompt: "Plan it", subagent_type: "Plan", tool_use_id: "a1" });

  expect(spawned).toEqual(["Plan"]);
  expect(sent).toEqual([]);
});

test("agentTypes: false never asks Jev about an Agent call and keeps its type", { options: { agentTypes: false } }, async ($, on) => {
  const { sent, other } = base(on, () => ({ type: "choice", choice: "Explore", probabilities: { Explore: 0.95, "general-purpose": 0.05 }, confidence: 0.9 }));

  on("agent.offer", () => ({ isOffered: true }));

  const spawned: Array<unknown> = [];

  other((e) => {
    spawned.push(e.subagent_type);

    return { result: undefined };
  });

  await $.agent.offer(offered("general-purpose", "General tasks"));

  await $.agent.offer(offered("Explore", "Read-only codebase search"));

  await $.tool.call({ tool: "Agent", description: "find usages", prompt: "Find every caller of addTodo", tool_use_id: "a1" });

  expect(sent.length).toBe(0);
  expect(spawned).toEqual([undefined]);
});

test("An agent type a hook beneath withholds is not one of Jev's options", async ($, on) => {
  const { sent } = base(on, () => ({ type: "choice", choice: "Explore", probabilities: { Explore: 0.92, "general-purpose": 0.08 }, confidence: 0.85 }));

  on("agent.offer", (_$, e) => ({ isOffered: e.agent !== "lab:runner" }));

  await $.agent.offer(offered("general-purpose", "General tasks"));

  await $.agent.offer(offered("Explore", "Read-only codebase search"));

  await $.agent.offer(offered("lab:runner", "Runner only", "plugin"));

  await $.tool.call({ tool: "Agent", description: "find usages", prompt: "Find every caller of addTodo", tool_use_id: "a1" });

  expect(keysOf(sent[0].criteria)).toEqual(["general-purpose", "Explore"]);
});

test("An agent type no longer offered in a later turn is not a switch target", async ($, on) => {
  const { sent, other } = base(on, () => ({ type: "choice", choice: "lab:runner", probabilities: { "lab:runner": 0.95, "general-purpose": 0.05 }, confidence: 0.9 }));

  on("agent.offer", () => ({ isOffered: true }));

  const spawned: Array<unknown> = [];

  other((e) => {
    spawned.push(e.subagent_type);

    return { result: undefined };
  });

  on("turn.complete", () => ({ text: "" }));

  await $.agent.offer(offered("general-purpose", "General tasks"));

  await $.agent.offer(offered("Explore", "Read-only codebase search"));

  await $.agent.offer(offered("lab:runner", "Runs a spec", "plugin"));

  await $.turn.complete({ turnId: "t1", reason: "aborted", answer: "", durationMs: 1, isAborted: true });

  await $.agent.offer(offered("general-purpose", "General tasks"));

  await $.agent.offer(offered("Explore", "Read-only codebase search"));

  await $.tool.call({ tool: "Agent", description: "run", prompt: "Run the spec", subagent_type: "general-purpose", tool_use_id: "a1" });

  expect(spawned).toEqual(["general-purpose"]);
  expect(keysOf(sent[0].criteria)).toEqual(["general-purpose", "Explore"]);
});
