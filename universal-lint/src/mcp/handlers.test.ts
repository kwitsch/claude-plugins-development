import assert from "node:assert/strict";
import path from "node:path";
import { afterEach, test, vi } from "vitest";
import { makeEnv } from "../../test/support/lint-hook.ts";
import type { LintEnv } from "../../test/support/lint-hook.ts";
import { CANCELLED } from "../shared/core/call-context.ts";
import { poolOwnerOf } from "../shared/edits/pool.ts";
import { journal, ownerOf } from "../shared/edits/records.ts";
import { activeAgents, SUBAGENT_IDLE_MS, SUBAGENT_STALE_MS } from "../shared/edits/subagents.ts";
import { createHandlers } from "./handlers.ts";
import type { Answer } from "./handlers.ts";

afterEach(() => {
  vi.useRealTimers();
});

const sig = () => new AbortController().signal;

let sessions = 0;
const sid = () => `handlers-test-${sessions++}`;

type Handlers = ReturnType<typeof createHandlers>;

async function scenario(body: (e: LintEnv, h: Handlers) => Promise<void>) {
  const e = makeEnv();

  e.recStub("shellcheck", 1);

  const keys = ["PATH", "OUT", "RECORD", "HOME", "GIT_CONFIG_NOSYSTEM", "UNIVERSAL_LINT_SETTLE_MS", "CLAUDE_PLUGIN_DATA"];
  const keep = keys.map((k) => [k, process.env[k]] as const);

  Object.assign(process.env, { PATH: `${e.bin}${path.delimiter}${process.env.PATH ?? ""}`, OUT: "a.sh:1:6: note: m [SC2086]", RECORD: e.record, HOME: e.home, GIT_CONFIG_NOSYSTEM: "1", UNIVERSAL_LINT_SETTLE_MS: "0", CLAUDE_PLUGIN_DATA: e.data });

  const h = createHandlers();

  try {
    await body(e, h);
  } finally {
    h.closeAll();

    for (const [k, v] of keep) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

const changed = (e: LintEnv, session_id: string, file_path: string) => ({ cwd: e.cwd, session_id, file_path, event: "change", hook_event_name: "FileChanged" });
const started = (e: LintEnv, session_id: string, agent_id: string) => ({ cwd: e.cwd, session_id, agent_id });
const owned = (owner: string) => [...journal.keys()].filter((n) => n.endsWith(`-${owner}.json`));
const mainOf = (session_id: string) => ownerOf({ cwd: "", session_id });

const field = (answer: Answer, name: string) => answer[name];

const edited = (e: LintEnv, session_id: string, key: unknown, file_path: string, agent_id?: string) => {
  const a = { cwd: e.cwd, session_id, key, tool_name: "Write", tool_input: { file_path, content: "echo a\n" }, tool_response: {} };

  if (agent_id !== undefined) {
    Object.assign(a, { agent_id });
  }

  return a;
};

async function keyOf(h: Handlers, e: LintEnv, session_id: string) {
  const first = await h.file_edited({ cwd: e.cwd, session_id, tool_name: "Write", tool_input: {} }, sig());

  const key = field(first, "key");

  assert.equal(typeof key, "string");

  return key;
}

test("file_changed with no active subagent lints under the main owner and reports to the main conversation (unchanged behaviour)", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");

    assert.deepEqual(await h.file_changed(changed(e, s, fp), sig()), {});

    assert.equal(e.lines().length, 1, "the file was linted at once");

    assert.deepEqual(owned(poolOwnerOf(s)), []);

    assert.match(JSON.stringify(h.prompt_submitted({ cwd: e.cwd, session_id: s })), /SC2086/);
  });
});

test("after subagent_started file_changed journals under the pool owner: no lint, nothing for the main conversation", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");

    assert.deepEqual(h.subagent_started(started(e, s, "A1")), {});

    assert.deepEqual(await h.file_changed(changed(e, s, fp), sig()), {});

    assert.deepEqual(e.lines(), [], "no linter ran");

    assert.equal(owned(poolOwnerOf(s)).length, 1);

    assert.deepEqual(owned(mainOf(s)), []);

    assert.deepEqual(h.prompt_submitted({ cwd: e.cwd, session_id: s }), {}, "prompt_submitted never sees the pool");

    const key = field(await h.next_report({ cwd: e.cwd, session_id: s }, sig()), "key");

    assert.equal(typeof key, "string");

    assert.deepEqual(await h.next_report({ cwd: e.cwd, session_id: s, key, wait_ms: 0 }, sig()), { state: "timeout" }, "next_report has nothing ready");
  });
});

test("file_changed of another session routes to main: an active subagent of session one pools nothing of session two", async () => {
  await scenario(async (e, h) => {
    const one = sid();
    const two = sid();
    const fp = e.file("a.sh", "echo a\n");

    h.subagent_started(started(e, one, "A1"));

    assert.deepEqual(await h.file_changed(changed(e, two, fp), sig()), {});

    assert.equal(e.lines().length, 1, "linted at once under session two's main owner");

    assert.deepEqual(owned(poolOwnerOf(one)), []);

    assert.deepEqual(owned(poolOwnerOf(two)), []);
  });
});

test("subagent_started with a missing or empty session_id or agent_id changes nothing and still answers {}", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");

    for (const bad of [{ session_id: "", agent_id: "A1" }, { agent_id: "A1" }, { session_id: s, agent_id: "" }, { session_id: s }, {}]) {
      assert.deepEqual(h.subagent_started({ cwd: e.cwd, ...bad }), {});
    }

    assert.deepEqual(activeAgents(s), []);

    assert.deepEqual(activeAgents(""), []);

    assert.deepEqual(activeAgents(undefined), []);

    assert.deepEqual(await h.file_changed(changed(e, s, fp), sig()), {});

    assert.equal(e.lines().length, 1, "routed to main");
  });
});

test("file_edited of an active agent renews it, of an unknown agent creates nothing", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");
    const t0 = Date.now();

    vi.useFakeTimers({ toFake: ["Date"] });

    vi.setSystemTime(t0);

    const key = await keyOf(h, e, s);

    h.subagent_started(started(e, s, "A1"));

    vi.setSystemTime(t0 + SUBAGENT_STALE_MS - 1000);

    assert.deepEqual(await h.file_edited(edited(e, s, key, fp, "A1"), sig()), {});

    assert.deepEqual(await h.file_edited(edited(e, s, key, fp, "Z9"), sig()), {});

    vi.setSystemTime(t0 + SUBAGENT_STALE_MS + 1000);

    assert.deepEqual(activeAgents(s), ["A1"], "A1 was renewed 2 s ago; Z9 was never started and is not created by its edit");
  });
});

test("file_edited with an agent_id journals under the agent's owner, is not linted, and never returns the main outbox", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const a = e.file("a.sh", "echo a\n");
    const b = e.file("b.sh", "echo b\n");

    assert.deepEqual(await h.file_changed(changed(e, s, a), sig()), {}, "a main lint puts its report into the main outbox");

    const key = await keyOf(h, e, s);

    const agentOwner = ownerOf({ cwd: "", session_id: s, agent_id: "A1" });

    assert.deepEqual(await h.file_edited(edited(e, s, key, b, "A1"), sig()), {}, "no `context` for a subagent's edit");

    assert.equal(owned(agentOwner).length, 1, "journaled under the agent");

    assert.deepEqual(owned(mainOf(s)), [], "never under the main owner");

    assert.equal(e.lines().length, 1, "the subagent's edit was not linted");

    const main = await h.file_edited(edited(e, s, key, b), sig());

    assert.match(JSON.stringify(field(main, "context")), /SC2086/, "the main conversation's own edit gets the outbox");
  });
});

const stopOf = (e: LintEnv, session_id: string, agent_id?: string, stop_hook_active = false) => {
  const a = { cwd: e.cwd, session_id, hook_event_name: agent_id === undefined ? "Stop" : "SubagentStop", stop_hook_active };

  if (agent_id !== undefined) {
    Object.assign(a, { agent_id });
  }

  return a;
};

const reasonOf = (r: Answer) => JSON.stringify(field(r, "reason"));

test("stop of the only active agent blocks it with the pool findings and keeps it active; its stop_hook_active pass-through ends it", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");

    h.subagent_started(started(e, s, "A1"));

    await h.file_changed(changed(e, s, fp), sig());

    const r = await h.stop(stopOf(e, s, "A1"), sig());

    assert.equal(field(r, "decision"), "block");

    assert.match(reasonOf(r), /SC2086/);

    assert.equal(e.lines().length, 1, "linted once, at the stop");

    assert.deepEqual(owned(poolOwnerOf(s)), [], "the pool was claimed");

    assert.deepEqual(activeAgents(s), ["A1"], "a blocked agent keeps working and stays active");

    assert.deepEqual(await h.stop(stopOf(e, s, "A1", true), sig()), {}, "the second stop passes");

    assert.deepEqual(activeAgents(s), [], "and ends the agent");

    assert.deepEqual(await h.file_changed(changed(e, s, fp), sig()), {});

    assert.equal(e.lines().length, 2, "with no active subagent the next change lints at once under main again");

    assert.deepEqual(owned(poolOwnerOf(s)), []);
  });
});

test("two active agents: the first stop leaves the pool and ends only itself, the last stop claims it", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");

    h.subagent_started(started(e, s, "A1"));

    h.subagent_started(started(e, s, "A2"));

    await h.file_changed(changed(e, s, fp), sig());

    assert.deepEqual(await h.stop(stopOf(e, s, "A1"), sig()), {});

    assert.deepEqual(activeAgents(s), ["A2"]);

    assert.equal(owned(poolOwnerOf(s)).length, 1, "the pool is still there");

    const last = await h.stop(stopOf(e, s, "A2"), sig());

    assert.equal(field(last, "decision"), "block");

    assert.match(reasonOf(last), /SC2086/);

    assert.deepEqual(owned(poolOwnerOf(s)), []);
  });
});

test("the SubagentStop of an agent that never started never claims the pool", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");

    h.subagent_started(started(e, s, "A1"));

    await h.file_changed(changed(e, s, fp), sig());

    assert.deepEqual(await h.stop(stopOf(e, s, "X1"), sig()), {});

    assert.equal(owned(poolOwnerOf(s)).length, 1);

    assert.deepEqual(activeAgents(s), ["A1"]);
  });
});

test("main Stop while a subagent is active leaves the pool; with none active (stale bound) it claims the pool and blocks the main conversation", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");
    const t0 = Date.now();

    vi.useFakeTimers({ toFake: ["Date"] });

    vi.setSystemTime(t0);

    h.subagent_started(started(e, s, "A1"));

    await h.file_changed(changed(e, s, fp), sig());

    assert.deepEqual(await h.stop(stopOf(e, s), sig()), {}, "a subagent is active: the pool is not main's");

    assert.equal(owned(poolOwnerOf(s)).length, 1);

    vi.setSystemTime(t0 + SUBAGENT_STALE_MS + 1);

    const r = await h.stop(stopOf(e, s), sig());

    assert.equal(field(r, "decision"), "block");

    assert.match(reasonOf(r), /SC2086/);

    assert.deepEqual(owned(poolOwnerOf(s)), []);
  });
});

test("a cancelled stop ends the agent and keeps the pool records for the main Stop fallback", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");

    h.subagent_started(started(e, s, "A1"));

    await h.file_changed(changed(e, s, fp), sig());

    const ac = new AbortController();
    const p = h.stop(stopOf(e, s, "A1"), ac.signal);

    ac.abort(CANCELLED);

    assert.deepEqual(await p, {});

    assert.deepEqual(activeAgents(s), []);

    assert.equal(owned(poolOwnerOf(s)).length, 1, "restored by the cancelled sweep");

    const r = await h.stop(stopOf(e, s), sig());

    assert.equal(field(r, "decision"), "block", "the main Stop finds the orphaned record");
  });
});

test("a stop without findings ends the agent", async () => {
  await scenario(async (e, h) => {
    const s = sid();

    h.subagent_started(started(e, s, "A1"));

    assert.deepEqual(await h.stop(stopOf(e, s, "A1"), sig()), {});

    assert.deepEqual(activeAgents(s), []);
  });
});

test("edits after a blocked-then-continued stop are linted at the next stop and block again; a stop without new edits passes", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const a = e.file("a.sh", "echo a\n");
    const b = e.file("b.sh", "echo b\n");

    h.subagent_started(started(e, s, "A1"));

    await h.file_changed(changed(e, s, a), sig());

    assert.equal(field(await h.stop(stopOf(e, s, "A1"), sig()), "decision"), "block");

    const key = await keyOf(h, e, s);

    assert.deepEqual(await h.file_edited(edited(e, s, key, b, "A1"), sig()), {});

    assert.equal(owned(ownerOf({ cwd: "", session_id: s, agent_id: "A1" })).length, 1, "the continuation edit is journaled under the agent");

    const again = await h.stop(stopOf(e, s, "A1", true), sig());

    assert.equal(field(again, "decision"), "block", "the new edit is linted and reported, not dropped");

    assert.match(reasonOf(again), /SC2086/);

    assert.deepEqual(owned(ownerOf({ cwd: "", session_id: s, agent_id: "A1" })), [], "claimed");

    assert.deepEqual(activeAgents(s), ["A1"], "a blocked agent stays active");

    assert.deepEqual(await h.stop(stopOf(e, s, "A1", true), sig()), {}, "no new edit: the stop passes");

    assert.deepEqual(activeAgents(s), [], "and ends the agent");
  });
});

test("the main Stop claims the pool once every active agent has been idle for SUBAGENT_IDLE_MS, not before", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");
    const t0 = Date.now();

    vi.useFakeTimers({ toFake: ["Date"] });

    vi.setSystemTime(t0);

    h.subagent_started(started(e, s, "A1"));

    await h.file_changed(changed(e, s, fp), sig());

    vi.setSystemTime(t0 + SUBAGENT_IDLE_MS);

    assert.deepEqual(await h.stop(stopOf(e, s), sig()), {}, "at the edge the agent still counts as live");

    assert.equal(owned(poolOwnerOf(s)).length, 1);

    vi.setSystemTime(t0 + SUBAGENT_IDLE_MS + 1);

    const r = await h.stop(stopOf(e, s), sig());

    assert.equal(field(r, "decision"), "block", "an idle agent no longer holds the pool");

    assert.match(reasonOf(r), /SC2086/);

    assert.deepEqual(owned(poolOwnerOf(s)), []);

    assert.deepEqual(activeAgents(s), ["A1"], "the idle agent stays known until the stale bound");
  });
});

test("an agent's own Write/Edit renews its idle window", async () => {
  await scenario(async (e, h) => {
    const s = sid();
    const fp = e.file("a.sh", "echo a\n");
    const b = e.file("b.sh", "echo b\n");
    const t0 = Date.now();

    vi.useFakeTimers({ toFake: ["Date"] });

    vi.setSystemTime(t0);

    h.subagent_started(started(e, s, "A1"));

    const key = await keyOf(h, e, s);

    await h.file_changed(changed(e, s, fp), sig());

    vi.setSystemTime(t0 + SUBAGENT_IDLE_MS);

    await h.file_edited(edited(e, s, key, b, "A1"), sig());

    vi.setSystemTime(t0 + SUBAGENT_IDLE_MS + 1);

    assert.deepEqual(await h.stop(stopOf(e, s), sig()), {}, "the edit renewed the agent: it is live");

    assert.equal(owned(poolOwnerOf(s)).length, 1);
  });
});
