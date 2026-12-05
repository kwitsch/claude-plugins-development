import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { STATE_CAP } from "../core/limits.ts";
import { ownerOf } from "./records.ts";
import { POOL_AGENT, poolOwnerOf } from "./pool.ts";
import { activeAgents, endSubagent, markActive, refreshActive, SUBAGENT_STALE_MS } from "./subagents.ts";

afterEach(() => {
  vi.useRealTimers();
});

let sessions = 0;
const session = () => `sub-session-${sessions++}`;

test("constants: the pool agent cannot clash with a real agent id, the stale bound is one hour", () => {
  assert.equal(POOL_AGENT, "\0pool");

  assert.equal(SUBAGENT_STALE_MS, 3_600_000);
});

test("markActive and activeAgents: a set per session, the same id twice counts once, sessions are isolated", () => {
  const s = session();
  const t = session();

  markActive(s, "A1");

  markActive(s, "A1");

  markActive(s, "A2");

  markActive(t, "B1");

  assert.deepEqual(activeAgents(s).sort(), ["A1", "A2"]);

  assert.deepEqual(activeAgents(t), ["B1"]);

  assert.deepEqual(activeAgents(session()), []);
});

test("activeAgents: a session id that is not a string has no agents", () => {
  assert.deepEqual(activeAgents(undefined), []);

  assert.deepEqual(activeAgents(7), []);
});

test("endSubagent: ends one agent, an unknown id is a no-op", () => {
  const s = session();

  markActive(s, "A1");

  markActive(s, "A2");

  endSubagent(s, "nobody");

  assert.deepEqual(activeAgents(s).sort(), ["A1", "A2"]);

  endSubagent(s, "A1");

  assert.deepEqual(activeAgents(s), ["A2"]);

  endSubagent(session(), "A2");

  assert.deepEqual(activeAgents(s), ["A2"]);
});

test("refreshActive: an unknown id creates nothing", () => {
  const s = session();

  refreshActive(s, "ghost");

  assert.deepEqual(activeAgents(s), []);
});

test("activeAgents: an entry exactly SUBAGENT_STALE_MS old is kept, one millisecond older is dropped", () => {
  const s = session();
  const t0 = Date.now();

  vi.useFakeTimers({ toFake: ["Date"] });

  vi.setSystemTime(t0);

  markActive(s, "A1");

  vi.setSystemTime(t0 + SUBAGENT_STALE_MS);

  assert.deepEqual(activeAgents(s), ["A1"]);

  vi.setSystemTime(t0 + SUBAGENT_STALE_MS + 1);

  assert.deepEqual(activeAgents(s), []);
});

test("refreshActive: a known id gets a new time, so it outlives the bound counted from its start", () => {
  const s = session();
  const t0 = Date.now();

  vi.useFakeTimers({ toFake: ["Date"] });

  vi.setSystemTime(t0);

  markActive(s, "A1");

  markActive(s, "A2");

  vi.setSystemTime(t0 + SUBAGENT_STALE_MS - 1000);

  refreshActive(s, "A1");

  vi.setSystemTime(t0 + SUBAGENT_STALE_MS + 1000);

  assert.deepEqual(activeAgents(s), ["A1"], "A2 was never refreshed and is stale; A1 was refreshed 2 s ago");
});

test("poolOwnerOf: 16 hex characters, stable, differs from the main owner, from any agent owner and between sessions", () => {
  const s = session();
  const pool = poolOwnerOf(s);

  assert.match(pool, /^[0-9a-f]{16}$/);

  assert.equal(poolOwnerOf(s), pool);

  assert.notEqual(pool, ownerOf({ cwd: "", session_id: s }));

  assert.notEqual(pool, ownerOf({ cwd: "", session_id: s, agent_id: "A1" }));

  assert.notEqual(pool, poolOwnerOf(session()));

  assert.equal(pool, ownerOf({ cwd: "", session_id: s, agent_id: POOL_AGENT }));
});

test("the active map is capped: past STATE_CAP entries the oldest is dropped", () => {
  const s = "cap-session";

  for (let i = 0; i <= STATE_CAP; i++) {
    markActive(s, `a${i}`);
  }

  const ids = activeAgents(s);

  assert.equal(ids.length, STATE_CAP);

  assert.equal(ids.includes("a0"), false);

  assert.equal(ids.includes(`a${STATE_CAP}`), true);
});
