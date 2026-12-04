import { expect, mock, test } from "claude-code/testing";
import { questionsOf } from "./asked.js";
import { CWD, JEV_TOOLS } from "./constants.js";
import { keysOf } from "./records.js";
import { REQUEST_TOOL } from "./world.js";
import type { Dict } from "./world.js";

type On = Parameters<typeof mock.clock>[0];

interface ScoreTable {
  [label: string]: number;
}

type Msg = { role: "user" | "assistant"; text: string; toolUses: Array<Dict> };

type Asked = { type: string; instructions: string; state: string; criteria?: unknown };

const noResult = (_e: Dict): Dict => ({ result: undefined });

function base(on: On, jev: (q: Asked) => Dict, messages: Array<Msg> = []) {
  const sent: Array<Asked> = [];
  let beneath = noResult;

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

  await $.agent.offer({ agent: "general-purpose", description: "General tasks", source: "built-in" });

  await $.agent.offer({ agent: "Explore", description: "Read-only codebase search", source: "built-in" });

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

  await $.agent.offer({ agent: "general-purpose", description: "General tasks", source: "built-in" });

  await $.agent.offer({ agent: "Explore", description: "Read-only codebase search", source: "built-in" });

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

  await $.agent.offer({ agent: "general-purpose", description: "General tasks", source: "built-in" });

  await $.agent.offer({ agent: "Explore", description: "Read-only codebase search", source: "built-in" });

  await $.tool.call({ tool: "Agent", description: "find usages", prompt: "Find every caller of addTodo", tool_use_id: "a1" });

  expect(sent.length).toBe(0);
  expect(spawned).toEqual([undefined]);
});

test("An agent type a hook beneath withholds is not one of Jev's options", async ($, on) => {
  const { sent } = base(on, () => ({ type: "choice", choice: "Explore", probabilities: { Explore: 0.92, "general-purpose": 0.08 }, confidence: 0.85 }));

  on("agent.offer", (_$, e) => ({ isOffered: e.agent !== "lab:runner" }));

  await $.agent.offer({ agent: "general-purpose", description: "General tasks", source: "built-in" });

  await $.agent.offer({ agent: "Explore", description: "Read-only codebase search", source: "built-in" });

  await $.agent.offer({ agent: "lab:runner", description: "Runner only", source: "plugin" });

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

  await $.agent.offer({ agent: "general-purpose", description: "General tasks", source: "built-in" });

  await $.agent.offer({ agent: "Explore", description: "Read-only codebase search", source: "built-in" });

  await $.agent.offer({ agent: "lab:runner", description: "Runs a spec", source: "plugin" });

  await $.turn.complete({ turnId: "t1", reason: "aborted", answer: "", durationMs: 1, isAborted: true });

  await $.agent.offer({ agent: "general-purpose", description: "General tasks", source: "built-in" });

  await $.agent.offer({ agent: "Explore", description: "Read-only codebase search", source: "built-in" });

  await $.tool.call({ tool: "Agent", description: "run", prompt: "Run the spec", subagent_type: "general-purpose", tool_use_id: "a1" });

  expect(spawned).toEqual(["general-purpose"]);
  expect(keysOf(sent[0].criteria)).toEqual(["general-purpose", "Explore"]);
});

test("Compaction instructions keep relevant results and mark stale ones", async ($, on) => {
  const messages: Array<Msg> = [
    { role: "user", text: "fix the failing date test", toolUses: [] },
    {
      role: "assistant",
      text: "",
      toolUses: [
        { tool_use_id: "t1", tool: "Read", input: { file_path: "/proj/todo.js" }, text: "export function isOverdue…" },
        { tool_use_id: "t2", tool: "Bash", input: { command: "ls" }, text: "a b c" },
        { tool_use_id: "t3", tool: "Bash", input: { command: "npm test" }, text: "not ok 5 - isOverdue" },
      ],
    },
  ];

  const scores: ScoreTable = { "Read /proj/todo.js": 2.5, "Bash ls": 0.2, "Bash npm test": 2.9 };

  base(on, (q) => {
    const label = Object.keys(scores).find((l) => q.instructions.includes(`Call: ${l}.`));

    return { type: "score", score: label === undefined ? 0.3 : scores[label], probabilities: {}, confidence: 0.8 };
  }, messages);

  let instructions = "";

  on("session.compact", (_$, e) => {
    instructions = typeof e.instructions === "string" ? e.instructions : "";

    return { skip: "test" };
  });

  await $.session.compact({ trigger: "manual", messages });

  expect(instructions).toContain("Keep exact details (paths, errors, decisions, values) from: Read /proj/todo.js; Bash npm test.");
  expect(instructions).toContain("dropped: Bash ls.");
});

test("the ranking covers the newest 30 results, cut at 500 characters, and their command labels at 80", async ($, on) => {
  const uses = Array.from({ length: 35 }, (_, i) => ({ tool_use_id: `t${i + 1}`, tool: "Bash", input: { command: "x".repeat(200) }, text: "r".repeat(2000) }));

  const messages: Array<Msg> = [
    { role: "user", text: "fix the failing date test", toolUses: [] },
    { role: "assistant", text: "", toolUses: uses },
  ];

  const { sent } = base(on, () => ({ type: "score", score: 0.3, probabilities: {}, confidence: 0.8 }), messages);

  on("session.compact", () => ({ skip: "test" }));

  await $.session.compact({ trigger: "manual", messages });

  expect(sent.length).toBe(30);

  for (const q of sent) {
    expect(q.instructions).toContain(`Bash ${"x".repeat(80)}… [120 more chars]`);
    expect(q.instructions).toContain(`${"r".repeat(500)}… [1500 more chars]`);
  }
});

test("the ranking scores the last 30 of 35 results, in order", async ($, on) => {
  const uses = Array.from({ length: 35 }, (_, i) => ({ tool_use_id: `t${i + 1}`, tool: "Bash", input: { command: `cmd${i + 1}` }, text: "r" }));
  const messages: Array<Msg> = [{ role: "assistant", text: "", toolUses: uses }];
  const { sent } = base(on, () => ({ type: "score", score: 0.3, probabilities: {}, confidence: 0.8 }), messages);

  on("session.compact", () => ({ skip: "test" }));

  await $.session.compact({ trigger: "manual", messages });

  expect(sent[0].instructions).toContain("Call: Bash cmd6.");
  expect(sent[29].instructions).toContain("Call: Bash cmd35.");
});

test("session.compact passes the ranking to the summarizer", async ($, on) => {
  const messages: Array<Msg> = [
    { role: "user", text: "fix the failing date test", toolUses: [] },
    {
      role: "assistant",
      text: "",
      toolUses: ["a", "b", "c"].map((x, i) => ({ tool_use_id: `t${i}`, tool: "Bash", input: { command: `step ${x}` }, text: x })),
    },
  ];

  const { sent } = base(on, (q) => ({ type: "score", score: q.instructions.includes("Call: Bash step a.") ? 2.8 : 0.3, probabilities: {}, confidence: 0.8 }));
  let instructions = "";

  on("session.compact", (_$, e) => {
    instructions = typeof e.instructions === "string" ? e.instructions : "";

    return { skip: "test" };
  });

  await $.session.compact({ trigger: "manual", messages });

  expect(instructions).toContain("Keep exact details (paths, errors, decisions, values) from: Bash step a.");
  expect(sent.map((q) => q.type)).toEqual(["score", "score", "score"]);
});

test("compaction: false sends no ranking call and no ranking instructions", { options: { compaction: false } }, async ($, on) => {
  const messages: Array<Msg> = [
    { role: "user", text: "fix the failing date test", toolUses: [] },
    { role: "assistant", text: "", toolUses: ["a", "b", "c"].map((x, i) => ({ tool_use_id: `t${i}`, tool: "Bash", input: { command: `step ${x}` }, text: x })) },
  ];

  const { sent } = base(on, () => ({ type: "score", score: 2.8, probabilities: {}, confidence: 0.8 }));
  let instructions: unknown;

  on("session.compact", (_$, e) => {
    instructions = e.instructions;

    return { skip: "test" };
  });

  await $.session.compact({ trigger: "manual", messages });

  expect(sent.length).toBe(0);
  expect(instructions).toBeUndefined();
});

test("session.compact waits longer for Jev than an interactive call, and tells jev-api so", async ($, on) => {
  const messages: Array<Msg> = [
    { role: "user", text: "fix the failing date test", toolUses: [] },
    {
      role: "assistant",
      text: "",
      toolUses: ["a", "b", "c"].map((x, i) => ({ tool_use_id: `t${i}`, tool: "Bash", input: { command: `step ${x}` }, text: x })),
    },
  ];

  mock.store(on, {});

  mock.env(on, { TYPESAFE_API_KEY: "k" });

  const clock = mock.clock(on);

  on("session.cwd", () => ({ value: CWD }));

  on("session.messages", () => ({ value: messages }));

  on("ui.status", () => ({ value: undefined }));

  on("tool.list", () => ({ value: JEV_TOOLS }));

  let apiTimeout: unknown;

  on("tool.call", async (_$, e) => {
    if (e.tool !== REQUEST_TOOL) {
      return { result: undefined };
    }

    apiTimeout = e.timeout;

    await clock.sleep(4500);

    const asked = questionsOf(e.questions);

    return { result: JSON.stringify(asked.map((q) => ({ type: "score", score: q.instructions.includes("Call: Bash step a.") ? 2.8 : 0.3, probabilities: {}, confidence: 0.8 }))) };
  });

  let instructions = "";

  on("session.compact", (_$, e) => {
    instructions = typeof e.instructions === "string" ? e.instructions : "";

    return { skip: "test" };
  });

  const done = $.session.compact({ trigger: "manual", messages });

  while (apiTimeout === undefined) {
    await clock.advance(0);
  }

  await clock.advance(4600);

  await done;

  expect(apiTimeout).toBe(9);
  expect(instructions).toContain("Keep exact details (paths, errors, decisions, values) from: Bash step a.");
});

for (const [label, env, ms, s] of [["Jev", { TYPESAFE_API_KEY: "k" }, 9000, 9], ["Haiku", {}, 15_000, 14]] as const) {
  test(`JJ session.compact gives a ${label} ranking ${ms} ms and jev-api ${s} s`, async ($, on) => {
    const messages: Array<Msg> = [
      { role: "user", text: "fix the failing date test", toolUses: [] },
      { role: "assistant", text: "", toolUses: ["a", "b", "c"].map((x, i) => ({ tool_use_id: `t${i}`, tool: "Bash", input: { command: `step ${x}` }, text: x })) },
    ];

    mock.store(on, {});

    mock.env(on, env);

    const clock = mock.clock(on);

    on("session.cwd", () => ({ value: CWD }));

    on("session.messages", () => ({ value: messages }));

    on("ui.status", () => ({ value: undefined }));

    on("tool.list", () => ({ value: JEV_TOOLS }));

    let apiTimeout: unknown;

    on("tool.call", (_$, e) => {
      if (e.tool !== REQUEST_TOOL) {
        return { result: undefined };
      }

      apiTimeout = e.timeout;

      return new Promise<never>(() => {});
    });

    let compacted = false;

    on("session.compact", () => {
      compacted = true;

      return { skip: "test" };
    });

    const done = $.session.compact({ trigger: "manual", messages });

    while (apiTimeout === undefined) {
      await clock.advance(0);
    }

    await clock.advance(ms - 1);

    expect(compacted).toBe(false);

    await clock.advance(1);

    await done;

    expect(compacted).toBe(true);
    expect(apiTimeout).toBe(s);
  });
}
