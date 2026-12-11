import { expect, test } from "claude-code/testing";
import { WAKE_TEXT } from "./register.ts";
import { contextOf, CLEAR, DONE, gateServer, noop, pollingServer, polls, RESULT, SERVER, START, TYPED, world, write } from "../../test/support/world.ts";
import type { ToolCallResult } from "claude-code";
import type { Answer, Options } from "../../test/support/world.ts";

test("session.start fetches the key with two next_report calls", async ($, on) => {
  const w = world(on);

  await $.session.start(START);

  expect(w.calls.length).toBe(2);

  for (const c of w.calls) {
    expect(c.server).toBe(SERVER);
    expect(c.tool).toBe("next_report");
    expect(c.args.session_id).toBe("S1");
    expect(c.args.wait_ms).toBe(0);
  }

  expect(w.calls[0]?.args.key).toBe(undefined);
  expect(w.calls[1]?.args.key).toBe("K1");
});

test("a throwing env.get does not skip the key call", async ($, on) => {
  const w = world(on, { entrypoint: new Error("x") });

  await $.session.start(START);

  expect(w.calls.length).toBe(2);
  expect(w.logs).toEqual(["universal-lint: reading CLAUDE_CODE_ENTRYPOINT failed: universal-lint: $.env.get: x"]);
});

test("a failing key call keeps the env.get result", async ($, on) => {
  const w = world(on, { entrypoint: "cli", answer: () => new Error("down") });

  await $.session.start(START);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.calls.at(-1)?.tool).toBe("next_report");
  expect(w.calls.at(-1)?.args.wait_ms).toBe(undefined);
});

test("every later call carries the key; a second session.start keeps it", async ($, on) => {
  const w = world(on);

  await $.session.start(START);

  await $.tool.call({ tool: "Write", file_path: "/proj/a.sh", content: "x" });

  expect(w.calls.at(-1)?.args.key).toBe("K1");

  const before = w.calls.length;

  await $.session.start(START);

  expect(w.calls.length).toBe(before + 1);
  expect(w.calls.at(-1)?.args.key).toBe("K1");
});

test("a key answer is stored and the call repeated exactly once", async ($, on) => {
  const w = world(on, { answer: () => ({ key: "K2", headless: false }) });

  await $.session.start(START);

  const r = await $.tool.call({ tool: "Write", file_path: "/proj/a.sh", content: "x" });

  const edits = w.calls.filter((c) => c.tool === "file_edited");

  expect(edits.length).toBe(2);
  expect(edits[1]?.args.key).toBe("K2");
  expect(r).toEqual(RESULT);
});

test("file_edited payload follows the session cwd per edit", async ($, on) => {
  const w = world(on);

  await $.session.start(START);

  await $.tool.call({ tool: "Edit", file_path: "/proj/a.sh", old_string: "a", new_string: "b" });

  expect(structuredClone(w.calls.at(-1)?.args)).toEqual({
    cwd: "/proj",
    session_id: "S1",
    tool_name: "Edit",
    tool_input: { file_path: "/proj/a.sh" },
    tool_response: { structuredPatch: [{ newStart: 1, lines: ["+x"] }], originalFile: "old\n" },
    key: "K1",
  });

  w.state.cwd = "/proj/.claude/worktrees/w1";

  await $.tool.call({ tool: "Edit", file_path: "/proj/.claude/worktrees/w1/a.sh", old_string: "a", new_string: "b" });

  expect(w.calls.at(-1)?.args.cwd).toBe("/proj/.claude/worktrees/w1");
});


test("overlapping edits of a session the mod has no key for both reach the server with the issued key", async ($, on) => {
  const w = world(on, { answer: gateServer() });

  await $.session.start(START);

  w.state.session = "S2";

  const [a, b] = await Promise.all([write($.tool.call, "/proj/a.sh"), write($.tool.call, "/proj/b.sh")]);

  expect([a.context, b.context]).toEqual([["FINDING S2 K2-S2"], ["FINDING S2 K2-S2"]]);
});

test("a server respawn: overlapping edits with the stale key both end up linted, the rejected one is repeated with the new key", async ($, on) => {
  let server = gateServer();
  const w = world(on, { answer: (c) => server(c) });

  await $.session.start(START);

  server = gateServer("b");

  const [a, b] = await Promise.all([write($.tool.call, "/proj/a.sh"), write($.tool.call, "/proj/b.sh")]);

  expect([a.context, b.context]).toEqual([["FINDING S1 K1b-S1"], ["FINDING S1 K1b-S1"]]);
  expect(w.calls.filter((c) => c.tool === "file_edited" && c.args.key === "K1b-S1").length).toBe(2);
});

test("the mod keeps the keys of 5000 session ids (the server's cap); the 5001st drops the oldest", { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, { answer: gateServer() });

  for (let i = 0; i < 5001; i++) {
    w.state.session = `T${i}`;

    await write($.tool.call);
  }

  w.state.session = "T1";

  expect((await write($.tool.call)).context).toEqual(["FINDING T1 K2-T1"]);

  w.state.session = "T0";

  expect((await write($.tool.call)).context).toBe(undefined);
});

test("returning to a session id the server keyed before sends that session's own key", async ($, on) => {
  const w = world(on, { answer: gateServer() });

  await $.session.start(START);

  w.state.session = "S2";

  expect((await write($.tool.call)).context).toEqual(["FINDING S2 K2-S2"]);

  w.state.session = "S1";

  expect((await write($.tool.call)).context).toEqual(["FINDING S1 K1-S1"]);
});

test("a Write sends the text that landed (the result's content), not the model's text from before a PreToolUse rewrite", async ($, on) => {
  const w = world(on, { toolResult: { ...RESULT, result: { ...RESULT.result, content: "REWRITTEN" } } });

  await write($.tool.call, "/proj/a.sh", "ORIGINAL");

  expect(w.calls.at(-1)?.args.tool_input).toEqual({ file_path: "/proj/a.sh", content: "REWRITTEN" });
});

test("a Write whose result carries no content sends the model's text", async ($, on) => {
  const w = world(on);

  await write($.tool.call, "/proj/a.sh", "ORIGINAL");

  expect(w.calls.at(-1)?.args.tool_input).toEqual({ file_path: "/proj/a.sh", content: "ORIGINAL" });
});

test("agent_id is sent for a subagent's edit", async ($, on) => {
  const w = world(on);

  await $.tool.call({ tool: "Write", file_path: "/proj/a.sh", content: "x", agentId: "A1" });

  expect(w.calls.at(-1)?.args.agent_id).toBe("A1");
});

test("a context answer is appended to the tool result", async ($, on) => {
  world(on, { answer: (c) => (c.args.key === undefined ? { key: "K1", headless: false } : { context: "FINDING" }) });

  const r = contextOf(await $.tool.call({ tool: "Write", file_path: "/proj/a.sh", content: "x" }));

  expect(r.context).toEqual(["FINDING"]);
});

test("a context answer is appended after the tool's own context", async ($, on) => {
  world(on, { answer: (c) => (c.args.key === undefined ? { key: "K1", headless: false } : { context: "FINDING" }), toolResult: { ...RESULT, context: ["x"] } });

  const r = contextOf(await $.tool.call({ tool: "Write", file_path: "/proj/a.sh", content: "x" }));

  expect(r.context).toEqual(["x", "FINDING"]);
});

test("an empty answer leaves the tool result alone", async ($, on) => {
  world(on);

  expect(await $.tool.call({ tool: "Write", file_path: "/proj/a.sh", content: "x" })).toEqual(RESULT);
});

const passThrough: Array<ToolCallResult> = [{ deny: "no" }, { ...RESULT, isError: true }];

for (const toolResult of passThrough) {
  test(`a ${"deny" in toolResult ? "denied" : "isError"} tool result passes through without a file_edited call`, async ($, on) => {
    const w = world(on, { toolResult });

    expect(await $.tool.call({ tool: "Write", file_path: "/proj/a.sh", content: "x" })).toEqual(toolResult);

    expect(w.calls.filter((c) => c.tool === "file_edited").length).toBe(0);
  });
}

test("another tool makes no MCP call", async ($, on) => {
  const w = world(on);

  await $.tool.call({ tool: "Read", file_path: "/proj/a.sh" });

  expect(w.calls.length).toBe(0);
});

const arming: Array<{ name: string; o: Options; agentId?: string; armed: boolean }> = [
  { name: "a subagent's turn.complete", o: {}, agentId: "A1", armed: false },
  { name: "entrypoint sdk-cli", o: { entrypoint: "sdk-cli" }, armed: false },
  { name: "headless unknown", o: { entrypoint: new Error("x"), answer: () => new Error("down") }, armed: false },
  { name: "server headless true over mod cli", o: { entrypoint: "cli", answer: (c) => (c.args.key === undefined ? { key: "K1", headless: true } : { state: "busy" }) }, armed: false },
  { name: "entrypoint cli", o: { entrypoint: "cli" }, armed: true },
];

for (const row of arming) {
  test(`wake poll arming: ${row.name} ${row.armed ? "arms" : "arms nothing"}`, async ($, on) => {
    const w = world(on, row.o);

    await $.session.start(START);

    await $.turn.complete(row.agentId === undefined ? DONE : { ...DONE, agentId: row.agentId });

    await w.clock.settle();

    expect(polls(w.calls).length).toBe(row.armed ? 1 : 0);
    expect(polls(w.calls)[0]?.args.key).toBe(row.armed ? "K1" : undefined);
  });
}


test("a typed prompt before the first poll stops the wake loop", async ($, on) => {
  const w = world(on, { answer: pollingServer(["ready"]) });

  await $.session.start(START);

  await $.turn.complete(DONE);

  await $.prompt.submit(TYPED);

  await w.clock.settle();

  expect(polls(w.calls).length).toBe(0);
  expect(w.submitted.filter((t) => t === WAKE_TEXT)).toEqual([]);
});

test("a typed prompt while a poll is pending stops the loop after that poll, with no wake and no second poll", async ($, on) => {
  let release: (v: Answer) => void = noop;

  const held = new Promise<Answer>((resolve) => {
    release = resolve;
  });

  let first = true;

  const w = world(on, {
    answer: (c) => {
      if (c.args.key === undefined) {
        return { key: "K1", headless: false };
      }

      if (c.tool === "next_report" && c.args.wait_ms === undefined && first) {
        first = false;

        return held;
      }

      return { state: "ready" };
    },
  });

  await $.session.start(START);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(polls(w.calls).length).toBe(1);

  await $.prompt.submit(TYPED);

  release({ state: "timeout" });

  await w.clock.settle();

  expect(polls(w.calls).length).toBe(1);
  expect(w.submitted.filter((t) => t === WAKE_TEXT)).toEqual([]);
});

test("the next main turn.complete after a typed prompt arms the wake again", async ($, on) => {
  const w = world(on, { answer: pollingServer(["busy", "ready"]) });

  await $.session.start(START);

  await $.turn.complete(DONE);

  await w.clock.settle();

  await $.prompt.submit(TYPED);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(polls(w.calls).length).toBe(2);
  expect(w.submitted.filter((t) => t === WAKE_TEXT)).toEqual([WAKE_TEXT]);
});

test("ready submits WAKE_TEXT once and stops", async ($, on) => {
  const w = world(on, { answer: pollingServer(["ready"]) });

  await $.session.start(START);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.submitted).toEqual([WAKE_TEXT]);
  expect(polls(w.calls).length).toBe(1);
});

test("timeout polls again", async ($, on) => {
  const w = world(on, { answer: pollingServer(["timeout", "timeout", "busy"]) });

  await $.session.start(START);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(polls(w.calls).length).toBe(3);
  expect(w.submitted).toEqual([]);
});

test("busy stops after one poll", async ($, on) => {
  const w = world(on, { answer: pollingServer(["busy"]) });

  await $.session.start(START);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(polls(w.calls).length).toBe(1);
  expect(w.submitted).toEqual([]);
});

test("a session.start during a pending poll stops the old loop", async ($, on) => {
  let release: (v: Answer) => void = noop;

  const held = new Promise<Answer>((resolve) => {
    release = resolve;
  });

  const w = world(on, {
    answer: (c) => {
      if (c.args.key === undefined) {
        return { key: "K1", headless: false };
      }

      if (c.tool === "next_report" && c.args.wait_ms === undefined) {
        return held;
      }

      return { state: "busy" };
    },
  });

  await $.session.start(START);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(polls(w.calls).length).toBe(1);

  await $.session.start(START);

  release({ state: "ready" });

  await w.clock.settle();

  expect(w.submitted).toEqual([]);
});

test("session.end during a pending poll stops the loop: its late ready submits nothing and starts no new poll", async ($, on) => {
  let release: (v: Answer) => void = noop;

  const held = new Promise<Answer>((resolve) => {
    release = resolve;
  });

  const w = world(on, { answer: (c) => (c.args.key === undefined ? { key: "K1", headless: false } : c.tool === "next_report" && c.args.wait_ms === undefined ? held : { state: "busy" }) });

  await $.session.start(START);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(polls(w.calls).length).toBe(1);

  await $.session.end(CLEAR);

  release({ state: "ready" });

  await w.clock.settle();

  expect(w.submitted).toEqual([]);
  expect(polls(w.calls).length).toBe(1);
});

test("a rejecting mcp.call never throws out of a hook", async ($, on) => {
  const w = world(on, { answer: () => new Error("down") });

  await $.session.start(START);

  expect(await $.tool.call({ tool: "Write", file_path: "/proj/a.sh", content: "x" })).toEqual(RESULT);

  await $.turn.complete(DONE);

  await w.clock.settle();

  expect(w.logs).toEqual([
    "universal-lint: the server call next_report failed: universal-lint: $.mcp.call: down",
    "universal-lint: the server call file_edited failed: universal-lint: $.mcp.call: down",
    "universal-lint: the server call next_report failed: universal-lint: $.mcp.call: down",
  ]);
});

test("WAKE_TEXT is the spec's literal", () => {
  expect(WAKE_TEXT).toBe("universal-lint: files that changed while the session was idle have lint findings. They are attached to this message as hook context. Fix them, or say why not.");
});
