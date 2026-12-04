// Hooks of jev-api's src/hooks/register.ts driven directly with a hand-made `$`: what the kit cannot do (abandon a dispatch,
// count listeners, leave a registration pending, step the wall clock). Vitest only, no kit; the mod's kit-based tests are in
// claude-tests/register.test.ts.
import { expect, it, vi } from "vitest";
import { register } from "../src/hooks/register.ts";
import { one, TOOL } from "./support/questions.js";

/** Lets pending promise callbacks and queued I/O callbacks run once. */
const flush = (): Promise<void> =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

// The API's answer object per type (shapes as the live server answers: score is the expected level, legend and probabilities are keyed by level index).
const ANSWERS: Record<string, unknown> = {
  noul: { type: "noul", noul: 0.9 },
  choice: { type: "choice", choice: "greeting", confidence: 0.8, probabilities: { greeting: 0.8, question: 0.2 } },
  score: { type: "score", score: 1.6, confidence: 0.4, legend: { 0: "negative", 1: "neutral", 2: "positive" }, probabilities: { 0: 0.04, 1: 0.31, 2: 0.65 } },
};

/**
 * The tool result of a request: its answers as a JSON array in question order.
 *
 * @param answers - The answers, in question order.
 * @returns The `{ result }` the hook answers with.
 */
const result = (...answers: Array<unknown>) => ({ result: JSON.stringify(answers) });

// The kit cannot abandon a dispatch, so this drives the hook directly: an abort answers at once although the request hangs.
it("an abandoned call answers at once instead of waiting for the request", async () => {
  const hooks = new Map<string, (...args: Array<unknown>) => Promise<unknown>>();

  // oxlint-disable-next-line quality/no-chained-type-assertions -- test double: only the engine members this test reaches are faked
  register(((event: string, hook: (...args: Array<unknown>) => Promise<unknown>) => void hooks.set(event, hook)) as unknown as Parameters<typeof register>[0]);

  let sent = false;

  const $ = {
    env: { get: async (name: string) => (name === "JEV_URL" ? "https://jev.example/x" : undefined) },
    http: { fetch: () => ((sent = true), new Promise(() => {})) },
    clock: { after: () => ({ cancel() {} }) },
  };

  const ctl = new AbortController();
  const pending = hooks.get("tool.call")?.($, one("noul"), Object.assign(async () => ({}), { signal: ctl.signal }));

  while (!sent) {
    await new Promise((r) => {
      setImmediate(r);
    });
  }

  ctl.abort();

  expect(await pending).toEqual({ deny: "request: the call was abandoned" });
});

/** The module's hooks driven directly (the kit cannot abandon a dispatch, count listeners or leave a registration pending). */
async function direct(overrides: Record<string, unknown>, options?: Record<string, unknown>) {
  const hooks = new Map<string, (...args: Array<unknown>) => Promise<unknown>>();

  // oxlint-disable-next-line quality/no-chained-type-assertions -- test double: only the engine members this test reaches are faked
  register(((event: string, hook: (...args: Array<unknown>) => Promise<unknown>) => void hooks.set(event, hook)) as unknown as Parameters<typeof register>[0], options);

  const fetched: Array<unknown> = [];

  const $ = {
    env: { get: async (name: string) => (name === "TYPESAFE_API_KEY" ? "k" : undefined) },
    http: { fetch: (...a: Array<unknown>) => (fetched.push(a), Promise.resolve({ status: 200, ok: true, headers: {}, text: JSON.stringify({ answers: { q0: ANSWERS["noul"] } }) })) },
    clock: { after: () => ({ cancel() {} }) },
    store: { get: async () => undefined, set: async () => undefined },
    ...overrides,
  };

  // an HTTP error is taken over by Haiku, which these hand-made engines lack: its failure text is cut off
  const run = async (type: string, signal: unknown = new AbortController().signal, input: Record<string, unknown> = {}) => {
    const r = (await hooks.get("tool.call")?.($, one(type, input), Object.assign(async () => ({}), { signal }))) as { result?: string; deny?: string };

    return r.deny === undefined ? r : { ...r, deny: r.deny.replace(/; fallback: [\s\S]*$/, "") };
  };

  return { run, fetched, hooks, $ };
}

// F21: a truncate call abandoned while its request is out sends no second request, whether the server refused the full
// state (it passed the preflight) or the first cut (the preflight said no). System One never cancels a request.
for (const [label, state, timeout] of [["a refused full state", "word ".repeat(20_000), 30], ["a refused first cut", "x".repeat(150_000), 20]] as const) {
  it(`an abandoned truncate call sends no retry after ${label}`, async () => {
    const ctl = new AbortController();
    const refusal = JSON.stringify({ error: { type: "exceed_context_size_error", n_prompt_tokens: 46_000, n_ctx: 32_768, message: "too big" } });
    let sent = 0;

    const { hooks, $ } = await direct({
      store: { get: async () => undefined, set: async () => undefined },
      // the user interrupts while the request is out; the server's refusal arrives at the same moment
      http: { fetch: () => (sent++, ctl.abort(), Promise.resolve({ status: 400, ok: false, headers: {}, text: refusal })) },
    });

    const r = await hooks.get("tool.call")?.($, one("noul", { state, timeout, overflow: "truncate" }), Object.assign(async () => ({}), { signal: ctl.signal }));

    expect(r).toEqual({ deny: "request: the call was abandoned" });
    expect(sent).toBe(1);
  });
}

// F02: a registration that failed is registered again by the next hook; one that succeeded is not registered twice.
it("a failed registration is retried by the next call, a successful one is not registered twice", async () => {
  const tries: Array<string> = [];
  let failRequest = true;

  const { run } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        tries.push(spec.name);

        if (failRequest) {
          throw new Error("boom");
        }

        return { tool: TOOL(spec.name) };
      },
    },
    ui: { log: async () => undefined },
  });

  await run("noul");

  expect(tries).toEqual(["request"]);

  failRequest = false;

  await run("noul");

  expect(tries).toEqual(["request", "request"]);

  await run("noul");

  expect(tries).toHaveLength(2); // nothing is missing any more
});

// Refusals before the session is bound must not back off the retry in session.start.
it("session.start retries tools refused before the session was bound", async () => {
  let bound = false;
  const tries: Array<boolean> = [];

  const { run, hooks, $ } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        tries.push(bound);

        if (!bound) {
          throw new Error("session not bound");
        }

        return { tool: TOOL(spec.name) };
      },
    },
    ui: { log: async () => undefined },
  });

  await run("noul");

  await run("noul");

  bound = true;

  await hooks.get("session.start")?.($, { cwd: "/p" }, Object.assign(async (e: unknown) => e, { signal: new AbortController().signal }));

  expect(tries.filter(Boolean)).toHaveLength(1);
});

// A pre-bind refusal must not use up the once-only log: a real failure after the bind is logged.
it("session.start logs a real failure after a pre-bind refusal", async () => {
  let bound = false;
  const logs: Array<string> = [];

  const { run, hooks, $ } = await direct({
    tool: {
      register: async () => {
        if (!bound) {
          throw new Error("session not bound");
        }

        throw new Error("invalid input schema (real failure)");
      },
    },
    ui: { log: async (t: string) => void logs.push(t) },
  });

  await run("noul");

  bound = true;

  await hooks.get("session.start")?.($, { cwd: "/p" }, Object.assign(async (e: unknown) => e, { signal: new AbortController().signal }));

  expect(logs).toContain("registering request failed: invalid input schema (real failure)");
});

// A registration begun before the bind and still in flight at session.start fails after it: session.start retries it.
it("session.start retries tools whose pre-bind attempt fails during its wait", async () => {
  let bound = false;
  const tries: Array<boolean> = [];

  const { run, hooks, $ } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        const b = bound;

        tries.push(b);

        await new Promise((r) => {
          setTimeout(r, 50);
        });

        if (!b) {
          throw new Error("session not bound");
        }

        return { tool: TOOL(spec.name) };
      },
    },
    ui: { log: async () => undefined },
  });

  const call = run("noul");

  await flush();

  bound = true;

  await hooks.get("session.start")?.($, { cwd: "/p" }, Object.assign(async (e: unknown) => e, { signal: new AbortController().signal }));

  await call;

  expect(tries.filter(Boolean)).toHaveLength(1);
});

// The in-flight pre-bind attempt is the tool's second refusal (5 s back-off): session.start still retries it.
it("session.start retries a pre-bind attempt that was the tool's second refusal", async () => {
  let bound = false;
  let slow = false;
  const tries: Array<boolean> = [];

  const { run, hooks, $ } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        const b = bound;

        tries.push(b);

        if (slow) {
          await new Promise((r) => {
            setTimeout(r, 50);
          });
        }

        if (!b) {
          throw new Error("session not bound");
        }

        return { tool: TOOL(spec.name) };
      },
    },
    ui: { log: async () => undefined },
  });

  await run("noul"); // the first refusal, fast

  slow = true;

  const call = run("noul"); // second attempt, in flight at the bind

  await flush();

  bound = true;

  await hooks.get("session.start")?.($, { cwd: "/p" }, Object.assign(async (e: unknown) => e, { signal: new AbortController().signal }));

  await call;

  expect(tries.filter(Boolean)).toHaveLength(1);
});

// A pre-bind attempt that outlasts the call's wait is marked stuck: session.start waits for it and retries it too.
it("session.start retries tools whose pre-bind attempt outlasts the call's wait", async () => {
  let bound = false;
  let done = 0;

  const { run, hooks, $ } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        const b = bound;

        await new Promise((r) => {
          setTimeout(r, 50);
        });

        if (!b) {
          throw new Error("session not bound");
        }

        done++;

        return { tool: TOOL(spec.name) };
      },
    },
    ui: { log: async () => undefined },
    clock: {
      after: (ms: number, fn: () => void) => {
        const t = ms === 1000 ? setTimeout(fn, 0) : setTimeout(fn, ms);

        return { cancel: () => clearTimeout(t) };
      },
    },
  });

  await run("noul");

  bound = true;

  await hooks.get("session.start")?.($, { cwd: "/p" }, Object.assign(async (e: unknown) => e, { signal: new AbortController().signal }));

  // session.start must wait for the fresh registration (needs `st.stuck = false`).
  expect(done).toBe(1);
});

// F03: a registration that never answers must not hold the call.
it("a registration that never answers does not hold the call", async () => {
  const { run, fetched } = await direct({
    tool: { register: () => new Promise(() => {}) },
    clock: {
      after: (ms: number, fn: () => void) => {
        const t = ms === 1000 ? setTimeout(fn, 0) : undefined;

        return { cancel: () => clearTimeout(t) };
      },
    },
  });

  expect(await run("noul")).toEqual(result(ANSWERS["noul"]));

  expect(fetched).toHaveLength(1);
});

// F16: a registration that hangs is waited for once; later calls do not wait for it again.
it("a hanging registration is waited for once, not by every call", async () => {
  const waits: Array<number> = [];

  const { run } = await direct({
    tool: { register: () => new Promise(() => {}) },
    clock: {
      after: (ms: number, fn: () => void) => {
        waits.push(ms);

        const t = ms === 1000 ? setTimeout(fn, 0) : undefined;

        return { cancel: () => clearTimeout(t) };
      },
    },
  });

  for (let i = 0; i < 4; i++) {
    expect(await run("noul")).toEqual(result(ANSWERS["noul"]));
  }

  // one registration wait, plus the store read's own 1 s bound (read once per instance)
  expect(waits.filter((ms) => ms === 1000)).toHaveLength(2);
});

// F17: a tool the engine keeps refusing is retried once at once, then with a growing delay, and logged once.
it("a permanently failing registration is retried with back-off and logged once", async () => {
  const tries: Array<string> = [];
  const logs: Array<string> = [];

  const { run } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        tries.push(spec.name);

        throw new Error("refused");
      },
    },
    ui: { log: async (text: string) => void logs.push(text) },
  });

  vi.useFakeTimers({ toFake: ["Date"] });

  try {
    for (let i = 0; i < 20; i++) {
      await run("noul");
    }

    expect(tries).toHaveLength(2); // the first try and the immediate retry

    vi.setSystemTime(Date.now() + 6000);

    await run("noul");

    expect(tries).toHaveLength(3); // after 5 s the next try

    for (let i = 0; i < 5; i++) {
      await run("noul");
    }

    expect(tries).toHaveLength(3); // the next delay is 10 s
  } finally {
    vi.useRealTimers();
  }

  expect(logs).toHaveLength(1);
});

// F18: the Haiku call carries the abort signal as an option of $.model.complete (the second argument; the request has no signal field).
it("the Haiku call gets the abort signal as an option", async () => {
  const calls: Array<Array<unknown>> = [];

  const { run } = await direct({
    env: { get: async () => undefined },
    model: { complete: (...a: Array<unknown>) => (calls.push(a), Promise.resolve({ isAnswered: true, text: "{}", usage: {} })) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  const ctl = new AbortController();

  await run("noul", ctl.signal);

  expect(calls).toHaveLength(1);
  expect((calls[0][0] as Record<string, unknown>)["signal"]).toBeUndefined();
  expect((calls[0][1] as { signal?: AbortSignal }).signal).toBe(ctl.signal);
});

// D1: the key never reaches the model, not even in the text of a runtime that rejects the header value.
it("an error that quotes the bearer key is redacted", async () => {
  const key = "sk-SECRET-1234567890";

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://jev.example/x" : n === "TYPESAFE_API_KEY" ? key : undefined) },
    http: { fetch: () => Promise.reject(new Error(`Header 'Authorization' has invalid value: 'Bearer ${key}\nX'`)) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  const r = await run("noul");

  expect(r.deny).toMatch(/^request: /);
  expect(r.deny).not.toContain(key);
  expect(r.deny).toContain("<TYPESAFE_API_KEY>");
});

// D4: a DNS failure quotes the bare host of the endpoint (live on 2.1.325), which is redacted too.
it("a DNS error that quotes the bare host is redacted", async () => {
  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://secret-host-zq82.invalid/route/sys?token=TOK" : n === "TYPESAFE_API_KEY" ? "k" : undefined) },
    http: { fetch: () => Promise.reject(new Error("$.http.fetch(https://secret-host-zq82.invalid/route/sys?token=TOK) failed: getaddrinfo ENOTFOUND secret-host-zq82.invalid")) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  const r = await run("noul");

  expect(r.deny).not.toContain("secret-host-zq82");
  expect(r.deny).not.toContain("TOK");
  expect(r.deny).toContain("ENOTFOUND <host>");
});

// D5: the redaction order and reach: a key that contains the host text, and a host that is part of ordinary words.
it("redaction: a key containing the host is replaced whole, a host inside other words is kept", async () => {
  const key = "sk-jev-9f8e7d6c5b4a";

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://jev/v1/systemone" : n === "TYPESAFE_API_KEY" ? key : undefined) },
    http: { fetch: () => Promise.resolve({ status: 400, ok: false, headers: {}, text: JSON.stringify({ detail: `bad token Bearer ${key} for model 'jev-latest' on 110.0.0.5, host jev` }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  const r = await run("noul");

  expect(r.deny).toBe("request: HTTP 400: bad token Bearer <TYPESAFE_API_KEY> for model 'jev-latest' on 110.0.0.5, host <host>");
});

// D5 (order): the host step must come after the key step, and the host lookbehind keeps `api.jev` as it is.
it("redaction: a key like jev.<rest> is replaced whole before the host step; api.jev stays", async () => {
  const key = "jev.9f8e7d6c5b4a";

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://jev/v1/systemone" : n === "TYPESAFE_API_KEY" ? key : undefined) },
    http: { fetch: () => Promise.resolve({ status: 400, ok: false, headers: {}, text: JSON.stringify({ detail: `bad token Bearer ${key} via api.jev, host jev` }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toBe("request: HTTP 400: bad token Bearer <TYPESAFE_API_KEY> via api.jev, host <host>");
});

// IPv6 endpoint: the host carries brackets, the error text quotes the bare address.
it("redaction: an IPv6 endpoint host is hidden without its brackets", async () => {
  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "http://[2001:db8::7]:8080/v1/systemone" : undefined) },
    http: { fetch: () => Promise.reject(new Error("connect ECONNREFUSED 2001:db8::7:8080")) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).not.toContain("2001:db8");
});

// F06 (Haiku path): the abort listener is removed there too.
it("settled Haiku calls leave no abort listeners on a shared signal", async () => {
  const { run } = await direct({
    env: { get: async () => undefined },
    model: { complete: () => Promise.resolve({ isAnswered: true, text: "{}", usage: {} }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  let listeners = 0;
  const signal = { aborted: false, addEventListener: () => void listeners++, removeEventListener: () => void listeners-- };

  for (let i = 0; i < 5; i++) {
    await run("noul", signal);
  }

  expect(listeners).toBe(0);
});

// The engine reports its own model timeout as `aborted`: the model must read a timeout, not an interrupt.
it("a Haiku timeout reads as a timeout, an abandoned call as abandoned", async () => {
  const { run } = await direct({
    env: { get: async () => undefined },
    model: { complete: () => Promise.resolve({ isAnswered: false, reason: "aborted" }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toMatch(/^request: fallback: timeout after \d+ms$/);

  const ctl = new AbortController();
  const pending = run("noul", ctl.signal);

  ctl.abort();

  expect((await pending).deny).toBe("request: the call was abandoned");
});

// D2: an error body a server fills with the request URL is redacted like a fetch error.
it("an error body that echoes the endpoint is redacted", async () => {
  const url = "https://private.example/tenant-42/systemone?token=SECRET";

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? url : undefined) },
    http: { fetch: () => Promise.resolve({ status: 404, ok: false, headers: {}, text: JSON.stringify({ detail: `no route for POST ${url}` }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  const r = await run("noul");

  expect(r.deny).toBe("request: HTTP 404: no route for POST <JEV_URL>");
});

// F05: an already abandoned call sends nothing.
it("an already abandoned call sends no request", async () => {
  const { run, fetched } = await direct({ tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) } });

  const ctl = new AbortController();

  ctl.abort();

  expect(await run("noul", ctl.signal)).toEqual({ deny: "request: the call was abandoned" });

  expect(fetched).toHaveLength(0);
});

// A call whose signal is aborted before it waits answers at once, though the registration never settles (the stub clock never fires).
it("an already abandoned call does not wait for a registration that never settles", async () => {
  const { run } = await direct({ tool: { register: () => new Promise(() => {}) } });

  const ctl = new AbortController();

  ctl.abort();

  expect(await run("noul", ctl.signal)).toEqual({ deny: "request: the call was abandoned" });
});

// F06: the abort listeners of settled calls are removed from a signal shared by many calls.
it("settled calls leave no abort listeners on a shared signal", async () => {
  const { run } = await direct({ tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) } });

  let listeners = 0;
  const signal = { aborted: false, addEventListener: () => void listeners++, removeEventListener: () => void listeners-- };

  for (let i = 0; i < 5; i++) {
    await run("noul", signal);
  }

  expect(listeners).toBe(0);
});

// F07: invalid input is answered before any env read.
it("an invalid call reads no env variable", async () => {
  let reads = 0;

  const { hooks, $ } = await direct({ tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) }, env: { get: async () => (reads++, undefined) } });

  const r = (await hooks.get("tool.call")?.($, { tool: TOOL("request"), state: 1 }, Object.assign(async () => ({}), { signal: new AbortController().signal }))) as { deny?: string };

  expect(r.deny).toMatch(/^request: /);
  expect(reads).toBe(0);
});

// Gaps found by mutation testing (round 6a): each test kills at least one mutant of the shipped code.
it("a hanging registration is not started again by later calls", async () => {
  const tries: Array<string> = [];

  const { run } = await direct({
    tool: { register: (spec: { name: string }) => (tries.push(spec.name), new Promise(() => {})) },
    clock: {
      after: (ms: number, fn: () => void) => {
        const t = ms === 1000 ? setTimeout(fn, 0) : undefined;

        return { cancel: () => clearTimeout(t) };
      },
    },
  });

  for (let i = 0; i < 3; i++) {
    await run("noul");
  }

  expect(tries).toHaveLength(1);
});

it("a key inside JEV_URL: the whole URL still becomes <JEV_URL>", async () => {
  const key = "sk-SECRET-1234567890";
  const url = `https://jev.example/tenant-7?key=${key}`;

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? url : n === "TYPESAFE_API_KEY" ? key : undefined) },
    http: { fetch: () => Promise.reject(new Error(`$.http.fetch(${url}) failed: ECONNREFUSED`)) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toBe("request: $.http.fetch(<JEV_URL>) failed: ECONNREFUSED");
});

it("the bare host is hidden whatever its case", async () => {
  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://secret-host-zq82.invalid/x" : undefined) },
    http: { fetch: () => Promise.reject(new Error("getaddrinfo ENOTFOUND SECRET-HOST-ZQ82.invalid")) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toBe("request: getaddrinfo ENOTFOUND <host>");
});

it("a URL quoted as given (not as the parser spells it) becomes <JEV_URL>", async () => {
  const url = "https://jev.example/a/../tenant-7";

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? url : undefined) },
    http: { fetch: () => Promise.reject(new Error(`$.http.fetch(${url}) failed: ECONNREFUSED`)) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toBe("request: $.http.fetch(<JEV_URL>) failed: ECONNREFUSED");
});

it("a Haiku call that rejects after it was abandoned raises no unhandled rejection", async () => {
  let rejectIt: ((e: Error) => void) | undefined;

  const { run } = await direct({
    env: { get: async () => undefined },
    model: {
      complete: () =>
        new Promise((_, rej) => {
          rejectIt = rej;
        }),
    },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  const ctl = new AbortController();
  const pending = run("noul", ctl.signal);

  while (!rejectIt) {
    await new Promise((r) => {
      setImmediate(r);
    });
  }

  ctl.abort();

  expect((await pending).deny).toBe("request: the call was abandoned");

  const seen: Array<unknown> = [];
  const h = (e: unknown) => void seen.push(e);

  process.prependListener("unhandledRejection", h);

  rejectIt(new Error("late"));

  await flush();

  process.off("unhandledRejection", h);

  expect(seen).toHaveLength(0);
});

it("the registration back-off stops growing at 5 minutes", async () => {
  const tries: Array<string> = [];

  const { run } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        tries.push(spec.name);

        throw new Error("refused");
      },
    },
    ui: { log: async () => undefined },
  });

  vi.useFakeTimers({ toFake: ["Date"] });

  try {
    const t0 = Date.now();

    for (let i = 0; i < 12; i++) {
      vi.setSystemTime(t0 + 300_001 * i);

      await run("noul");
    }

    expect(tries).toHaveLength(12); // the delay stops growing

    vi.setSystemTime(t0 + 300_001 * 11 + 200_000);

    await run("noul");

    expect(tries).toHaveLength(12); // and it is 5 minutes, not less
  } finally {
    vi.useRealTimers();
  }
});

// The edge of the clock-step guard: a retry time exactly the longest back-off ahead is a back-off, not a clock that stepped back.
it("a refusal at the longest back-off is not taken for a clock that stepped back", async () => {
  const tries: Array<string> = [];

  const { run } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        tries.push(spec.name);

        throw new Error("refused");
      },
    },
    ui: { log: async () => undefined },
  });

  vi.useFakeTimers({ toFake: ["Date"] });

  try {
    const t0 = Date.now();

    for (let i = 0; i < 12; i++) {
      vi.setSystemTime(t0 + 300_001 * i);

      await run("noul");
    }

    expect(tries).toHaveLength(12); // the back-off is at its longest, 5 minutes ahead of this very millisecond

    await run("noul"); // the clock stands still

    expect(tries).toHaveLength(12);
  } finally {
    vi.useRealTimers();
  }
});

it("the first delayed retry waits 5 s, not less", async () => {
  const tries: Array<string> = [];

  const { run } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        tries.push(spec.name);

        throw new Error("refused");
      },
    },
    ui: { log: async () => undefined },
  });

  vi.useFakeTimers({ toFake: ["Date"] });

  try {
    await run("noul");

    await run("noul"); // immediate retry

    vi.setSystemTime(Date.now() + 4000);

    await run("noul");
  } finally {
    vi.useRealTimers();
  }

  expect(tries).toHaveLength(2);
});

// The retry time is wall-clock time: a clock that steps back must not pin a refused registration (no back-off is longer than 5 minutes).
it("a wall clock that steps back does not pin a refused registration past its retry time", async () => {
  const tries: Array<string> = [];

  const { run } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        tries.push(spec.name);

        throw new Error("refused");
      },
    },
    ui: { log: async () => undefined },
  });

  vi.useFakeTimers({ toFake: ["Date"] });

  try {
    await run("noul");

    await run("noul"); // the immediate retry: its refusal sets the 5 s back-off

    vi.setSystemTime(Date.now() - 3_600_000); // the clock steps back by an hour

    await run("noul");
  } finally {
    vi.useRealTimers();
  }

  expect(tries).toHaveLength(3);
});

it("session.start waits up to 5 s for a registration", async () => {
  const waits: Array<number> = [];

  const { hooks, $ } = await direct({
    tool: { register: () => new Promise(() => {}) },
    clock: {
      after: (ms: number, fn: () => void) => {
        waits.push(ms);

        const t = setTimeout(fn, 0);

        return { cancel: () => clearTimeout(t) };
      },
    },
  });

  await hooks.get("session.start")?.($, { cwd: "/p" }, async () => ({}));

  expect(waits).toEqual([5000]);
});

it("a key shorter than 6 characters is not redacted", async () => {
  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://jev.example/x" : n === "TYPESAFE_API_KEY" ? "abc" : undefined) },
    http: { fetch: () => Promise.resolve({ status: 400, ok: false, headers: {}, text: JSON.stringify({ detail: "abc is wrong" }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toBe("request: HTTP 400: abc is wrong");
});

// An error body of megabytes reaches the model cut, and a key at the cut is gone whole.
it("an oversized error reason is cut after the redaction", async () => {
  const key = "sk-SECRET-1234567890";

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://jev.example/x" : n === "TYPESAFE_API_KEY" ? key : undefined) },
    http: { fetch: () => Promise.resolve({ status: 500, ok: false, headers: {}, text: JSON.stringify({ detail: "x".repeat(995) + key + "y".repeat(5_000_000) }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  const r = await run("noul");

  expect(r.deny?.length).toBeLessThanOrEqual("request: HTTP 500: ".length + 1001);
  expect(r.deny).not.toContain("sk-SECRET");
  expect(r.deny).toContain("<TYPESAFE_API_KEY>".slice(0, 5));
});

// A blank reason has no dangling colon, the cut leaves no lone surrogate.
it("a blank error reason adds nothing, a cut astral text stays valid", async () => {
  const reply = (detail: string) =>
    direct({
      env: { get: async (n: string) => (n === "JEV_URL" ? "https://jev.example/x" : undefined) },
      http: { fetch: () => Promise.resolve({ status: 500, ok: false, headers: {}, text: JSON.stringify({ detail }) }) },
      tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
    }).then(({ run }) => run("noul"));

  expect((await reply("  ")).deny).toBe("request: HTTP 500");

  const cut = (await reply("x" + "😀".repeat(1500))).deny ?? "";

  expect(cut).not.toMatch(/[\uD800-\uDBFF]…$/);
});

// An engine that resolves `aborted` first on an abandoned call still reads as abandoned.
it("a Haiku reply `aborted` with the signal aborted reads as abandoned", async () => {
  const ctl = new AbortController();

  const { run } = await direct({
    env: { get: async () => undefined },
    model: { complete: () => (ctl.abort(), Promise.resolve({ isAnswered: false, reason: "aborted" })) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul", ctl.signal)).deny).toBe("request: the call was abandoned");
});

// A log call that never settles must not keep a refused tool from being retried.
it("a hanging ui.log does not keep a failed registration pending", async () => {
  const tries: Array<string> = [];
  let fail = true;

  const { run } = await direct({
    tool: { register: async (s: { name: string }) => (tries.push(s.name), fail ? Promise.reject(new Error("refused")) : { tool: TOOL(s.name) }) },
    ui: { log: () => new Promise(() => {}) },
  });

  await run("noul");

  fail = false;

  await run("noul");

  expect(tries).toHaveLength(2);
});

// A tool that hangs, is marked stuck and later fails is waited for again when it is retried (once per retry, not per call).
it("a tool that hung once is waited for again at its next retry", async () => {
  const waits: Array<number> = [];
  let rejectFirst: (() => void) | undefined;
  let tries = 0;

  const { run } = await direct({
    tool: {
      register: () => {
        tries++;

        return tries === 1
          ? new Promise((_, rej) => {
            rejectFirst = () => rej(new Error("late"));
          })
          : new Promise(() => {});
      },
    },
    ui: { log: async () => undefined },
    clock: {
      after: (ms: number, fn: () => void) => {
        waits.push(ms);

        const t = ms === 1000 ? setTimeout(fn, 0) : undefined;

        return { cancel: () => clearTimeout(t) };
      },
    },
  });

  await run("noul"); // the first wait: the registration hangs, is marked stuck

  rejectFirst?.();

  await flush();

  await run("noul"); // the retry is waited for again

  // two registration waits, plus the store read's one 1 s bound
  expect(waits.filter((ms) => ms === 1000)).toHaveLength(3);
});

// A registration refused in the turn in which its wait ends has settled (its pending entry is cleared) before the wait reads "late": it did not hang, so it is not marked stuck and its retry is waited for again.
it("a registration that fails as its wait ends is not marked stuck", async () => {
  const waits: Array<number> = [];
  let refuse: () => void = () => undefined;
  let tries = 0;

  const { run } = await direct({
    tool: {
      register: () => (++tries === 1
        ? new Promise((_, rej) => {
          refuse = () => rej(new Error("late"));
        })
        : new Promise(() => {})),
    },
    ui: { log: async () => undefined },
    clock: {
      after: (ms: number, fn: () => void) => {
        waits.push(ms);

        const t = ms === 1000 ? setTimeout(() => (refuse(), fn()), 0) : undefined; // the refusal first, then the wait ends

        return { cancel: () => clearTimeout(t) };
      },
    },
  });

  await run("noul"); // refused as the wait ends

  await run("noul"); // its retry hangs: waited for again

  // two registration waits, plus the store read's own 1 s bound (read once per instance)
  expect(waits.filter((ms) => ms === 1000)).toHaveLength(3);
});

// A wait that ends after session.start belongs to the old attempt: it must not mark the fresh attempt stuck.
it("a late wait of a stale attempt does not mark the fresh registration stuck", async () => {
  const timers: Array<{ ms: number; fn: () => void }> = [];

  const { hooks, $ } = await direct({
    tool: { register: () => new Promise(() => {}) }, // never answers
    clock: { after: (ms: number, fn: () => void) => (timers.push({ ms, fn }), { cancel() {} }) },
  });

  const next = () => Object.assign(async (e: unknown) => e, { signal: new AbortController().signal });
  const call = () => hooks.get("tool.call")?.($, one("noul"), next());

  const tick = () =>
    new Promise((r) => {
      setImmediate(r);
    });

  const a = call(); // an attempt of generation 0, waited for 1 s

  await tick();

  const started = hooks.get("session.start")?.($, { cwd: "/p" }, next()); // generation 1: a fresh attempt, waited for 5 s

  await tick();

  timers.find((x) => x.ms === 1000)?.fn(); // the old wait ends now

  await tick();

  const before = timers.length;
  const b = call();

  await tick();

  expect(timers.slice(before).map((x) => x.ms)).toEqual([1000]); // the next call still waits for the fresh attempt

  for (const x of timers) {
    x.fn();
  }

  await Promise.race([
    Promise.all([a, started, b]),
    new Promise((r) => {
      setTimeout(r, 200);
    }),
  ]);
});

// A hook above refusing $.clock must not stop the session.start chain.
it("session.start goes on when waiting for the registration throws", async () => {
  const { hooks, $ } = await direct({
    tool: { register: () => new Promise(() => {}) },
    clock: {
      after: () => {
        throw new Error("refused");
      },
    },
  });

  let called = false;

  await hooks.get("session.start")?.($, { cwd: "/p" }, Object.assign(async () => ((called = true), { cwd: "/p" }), { signal: new AbortController().signal }));

  expect(called).toBe(true);
});

// The cut reason ends with an ellipsis.
it("an oversized error reason ends with an ellipsis", async () => {
  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://jev.example/x" : undefined) },
    http: { fetch: () => Promise.resolve({ status: 500, ok: false, headers: {}, text: JSON.stringify({ detail: "z".repeat(5000) }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toMatch(/z…$/);
});

// A key or URL with a quote or backslash inside an object reason: JSON would escape it, so the strings are redacted first.
it("a key containing a quote is redacted inside an object error reason", async () => {
  const key = "tok\"en12345";

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://jev.internal/x" : n === "TYPESAFE_API_KEY" ? key : undefined) },
    http: { fetch: () => Promise.resolve({ status: 401, ok: false, headers: {}, text: JSON.stringify({ detail: { msg: `bad key: Bearer ${key}` } }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  const r = await run("noul");

  expect(r.deny).not.toContain("en12345");
  expect(r.deny).toContain("<TYPESAFE_API_KEY>");
});

// An object KEY holding the secret is redacted too, and a host named like a word is replaced once (no nested placeholder).
it("a secret used as an object key in an error reason is redacted, the host placeholder is not nested", async () => {
  const key = "tok\"en12345";

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://host/x" : n === "TYPESAFE_API_KEY" ? key : undefined) },
    http: { fetch: () => Promise.resolve({ status: 401, ok: false, headers: {}, text: JSON.stringify({ detail: { [`Bearer ${key}`]: "rejected" } }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toBe("request: HTTP 401: {\"Bearer <TYPESAFE_API_KEY>\":\"rejected\"}");

  const plain = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://host/x" : undefined) },
    http: { fetch: () => Promise.resolve({ status: 401, ok: false, headers: {}, text: JSON.stringify({ detail: "cannot reach host" }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await plain.run("noul")).deny).toBe("request: HTTP 401: cannot reach <host>");
});

// A numeric key echoed as a JSON number is redacted too (numbers are not strings, the replacer must look at them).
it("a numeric key echoed as a JSON number in an error reason is redacted", async () => {
  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://host/x" : n === "TYPESAFE_API_KEY" ? "12345678" : undefined) },
    http: { fetch: () => Promise.resolve({ status: 400, ok: false, headers: {}, text: JSON.stringify({ detail: { token: 12_345_678, list: [912_345_678] } }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  const r = await run("noul");

  expect(r.deny).not.toContain("12345678");
  expect(r.deny).toContain("<TYPESAFE_API_KEY>");
});

// JSON.parse rounds a 20-digit number and drops `.0` and `e0`: the key is matched on the number's source text.
it("a numeric key echoed with more digits than a double holds, or as 123456.0, is redacted", async () => {
  for (const [key, spelled] of [["12345678901234567890", "12345678901234567890"], ["123456.0", "123456.0"], ["1234567e0", "1234567e0"]]) {
    const { run } = await direct({
      env: { get: async (n: string) => (n === "JEV_URL" ? "https://host/x" : n === "TYPESAFE_API_KEY" ? key : undefined) },
      http: { fetch: () => Promise.resolve({ status: 400, ok: false, headers: {}, text: `{"detail":{"key":${spelled}}}` }) },
      tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
    });

    const r = await run("noul");

    expect(r.deny).toBe("request: HTTP 400: {\"key\":\"<TYPESAFE_API_KEY>\"}");
  }
});

// The reviver redacts every number of the body: a key that is no number cannot sit in one, so an error body of many numbers must not pay for it (1M numbers took 4 s).
it("an error body of many numbers is not redacted number by number when the key is no number", async () => {
  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://host/x" : n === "TYPESAFE_API_KEY" ? "sk-SECRET-1234567890" : undefined) },
    http: { fetch: () => Promise.resolve({ status: 500, ok: false, headers: {}, text: JSON.stringify({ detail: "down", items: Array.from({ length: 600_000 }, (_, i) => i + 100_000) }) }) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toBe("request: HTTP 500: down");
});

// A rejection value that cannot be made into text must not leave the call unanswered.
it("a call is answered when the env read rejects with a value that cannot be stringified", async () => {
  const { run } = await direct({
    env: { get: () => Promise.reject(Object.create(null) as Error) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toBe("request: unknown error");
});

// A registration answer without a string tool name is a registration, not a failure.
it("a registration answering a non-string tool is not retried", async () => {
  const tries: Array<string> = [];

  const { run } = await direct({ tool: { register: async (s: { name: string }) => (tries.push(s.name), { tool: 42 }) } });

  await run("noul");

  await run("noul");

  expect(tries).toHaveLength(1);
});

// A hook above refusing $.clock must not fail an owned call (the Haiku path needs no clock).
it("an owned call is answered when waiting for the registration throws", async () => {
  const { run } = await direct({
    env: { get: async () => undefined },
    model: { complete: () => Promise.resolve({ isAnswered: true, text: JSON.stringify({ answers: { q0: { type: "noul", noul: 0.5 } } }), usage: {} }) },
    tool: { register: () => new Promise(() => {}) },
    clock: {
      after: () => {
        throw new Error("clock refused");
      },
    },
  });

  expect((await run("noul")).result).toBeDefined();
});

// Gaps found by the second mutation round (round 7a).
it("a DNS error that quotes the bare host of TYPESAFE_BASE_URL is redacted", async () => {
  const { run } = await direct({
    env: { get: async (n: string) => (n === "TYPESAFE_BASE_URL" ? "https://secret-base-zq82.invalid" : undefined) },
    http: { fetch: () => Promise.reject(new Error("getaddrinfo ENOTFOUND secret-base-zq82.invalid")) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toBe("request: getaddrinfo ENOTFOUND <host>");
});

it("a key of exactly 6 characters is redacted", async () => {
  const key = "k9Q2x7";

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https://jev.example/x" : n === "TYPESAFE_API_KEY" ? key : undefined) },
    http: { fetch: () => Promise.reject(new Error(`Header 'Authorization' has invalid value: 'Bearer ${key}\nX'`)) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  const r = await run("noul");

  expect(r.deny).not.toContain(key);
  expect(r.deny).toContain("<TYPESAFE_API_KEY>");
});

it("a JEV_URL without a host is an error, not a request", async () => {
  const fetched: Array<string> = [];

  const { run } = await direct({
    env: { get: async (n: string) => (n === "JEV_URL" ? "https:///v1/systemone" : n === "TYPESAFE_API_KEY" ? "sk-SECRET-1234567890" : undefined) },
    http: { fetch: (url: string) => (fetched.push(url), Promise.reject(new Error("x"))) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
  });

  expect((await run("noul")).deny).toBe("request: JEV_URL must be an http(s) URL");

  expect(fetched).toHaveLength(0);
});

// A pre-bind attempt that outlasts session.start's waits and fails later is stale: session.start registers after the bind, and the real failure is logged.
it("session.start registers after the bind although a pre-bind attempt fails after its waits", async () => {
  let bound = false;
  let release: () => void = () => undefined;

  const stale = new Promise<void>((r) => {
    release = r;
  });

  const tries: Array<string> = [];
  const logs: Array<string> = [];

  const { run, hooks, $ } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        if (!bound) {
          await stale;

          throw new Error("session not bound");
        }

        tries.push(spec.name);

        throw new Error("real failure");
      },
    },
    ui: { log: async (text: string) => void logs.push(text) },
    clock: {
      after: (_ms: number, fn: () => void) => {
        const t = setTimeout(fn, 0);

        return { cancel: () => clearTimeout(t) };
      },
    },
  });

  await run("noul");

  bound = true;

  await hooks.get("session.start")?.($, { cwd: "/p" }, Object.assign(async (e: unknown) => e, { signal: new AbortController().signal }));

  expect(tries).toEqual(["request"]);

  release();

  await flush();

  expect(logs).toEqual(["registering request failed: real failure"]);

  // the stale failure was not counted as a second refusal: the real failure's immediate retry is still due
  await run("noul");

  expect(tries).toEqual(["request", "request"]);
});

// A stale pre-bind attempt settling after session.start must not drop the fresh attempt's pending entry (else the next call registers the hanging tool twice).
it("a stale attempt settling does not start a duplicate registration of a hanging tool", async () => {
  let bound = false;
  let release: () => void = () => undefined;

  const stale = new Promise<void>((r) => {
    release = r;
  });

  const post: Array<string> = [];

  const { run, hooks, $ } = await direct({
    tool: {
      register: async (spec: { name: string }) => {
        if (!bound) {
          await stale;

          throw new Error("session not bound");
        }

        post.push(spec.name);

        return new Promise(() => {});
      },
    },
    clock: {
      after: (_ms: number, fn: () => void) => {
        const t = setTimeout(fn, 0);

        return { cancel: () => clearTimeout(t) };
      },
    },
  });

  await run("noul");

  bound = true;

  await hooks.get("session.start")?.($, { cwd: "/p" }, Object.assign(async (e: unknown) => e, { signal: new AbortController().signal }));

  release();

  await flush();

  await run("noul");

  await run("noul");

  expect(post).toEqual(["request"]);
});

// The engine checks an option against the plugin's userConfig, so a kit test cannot hand the mod another type than the
// declared one (claude-tests/ holds the rows of the right type): these rows drive the module with the option itself.
const HAIKU_TEXT = JSON.stringify({ answers: { q0: { type: "noul", noul: 0.5 } } });

for (const bad of [5, null]) {
  it(`an invalid overflow option ${JSON.stringify(bad)} counts as haiku`, async () => {
    const asked: Array<unknown> = [];

    const { run, fetched } = await direct({
      env: { get: async (n: string) => (n === "JEV_URL" ? "https://jev.example/v1/systemone" : n === "TYPESAFE_API_KEY" ? "sk-test-key-123456" : undefined) },
      model: { complete: (r: unknown) => (asked.push(r), Promise.resolve({ isAnswered: true, text: HAIKU_TEXT, usage: {} })) },
      tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
    }, { overflow: bad });

    await run("noul", undefined, { state: "a".repeat(100_000), timeout: 20 });

    expect(asked.length).toBe(1);
    expect(fetched.length).toBe(0);
  });
}

it("an invalid timeout option \"10\" falls back to 20 s", async () => {
  const waits: Array<number> = [];

  const { run } = await direct({
    env: { get: async (n: string) => (n === "TYPESAFE_API_KEY" ? "k" : undefined) },
    http: { fetch: () => new Promise(() => {}) },
    tool: { register: async (s: { name: string }) => ({ tool: TOOL(s.name) }) },
    clock: {
      now: async () => 0, // a frozen clock: no time passes between the start of the call and the wait
      // the request's own wait (the only one of 5 s or more) ends at once
      after: (ms: number, fn: () => void) => {
        waits.push(ms);

        const t = ms >= 5000 ? setTimeout(fn, 0) : undefined;

        return { cancel: () => clearTimeout(t) };
      },
    },
  }, { timeout: "10" });

  expect((await run("noul")).deny).toBe("request: timeout after 20000ms");

  expect(waits.includes(20_000)).toBe(true);
});
