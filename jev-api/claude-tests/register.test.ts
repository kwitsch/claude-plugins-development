// Mod tests of jev-api's src/hooks/register.ts: the System One tool request (noul, choice and score questions). One set:
// it runs under vitest on src/ (`pnpm test`) and under `claude plugin test` on the built plugin (`pnpm test:plugin`),
// with identical names. Hooks driven directly with a hand-made `$` (abandoned calls, registration back-off, redaction) are
// in tests/direct.test.ts.
import { expect, mock, test } from "claude-code/testing";
import { call, one, QUESTION, START, TOOL } from "./kit.js";
import type { On, Runner } from "./kit.js";

type Reply = { value: { status: number; ok: boolean; headers: Record<string, string>; text: string } } | { deny: string } | Promise<never>;

type Fetched = { url: string; method: string; headers: Record<string, string>; body: { model: string; state: string; questions: Record<string, Record<string, unknown>> } };

// The API's answer object per type (shapes as the live server answers: score is the expected level, legend and probabilities are keyed by level index).
const ANSWERS: Record<string, unknown> = {
  noul: { type: "noul", noul: 0.9 },
  choice: { type: "choice", choice: "greeting", confidence: 0.8, probabilities: { greeting: 0.8, question: 0.2 } },
  score: { type: "score", score: 1.6, confidence: 0.4, legend: { 0: "negative", 1: "neutral", 2: "positive" }, probabilities: { 0: 0.04, 1: 0.31, 2: 0.65 } },
};

// A stubbed http.fetch answer with this status and body.
const httpReply = (status: number, text: string) => (): Reply => ({ value: { status, ok: status < 300, headers: {}, text } });

const answerReply = (type: string): Reply => httpReply(200, JSON.stringify({ model: "jev-1", answers: { q0: ANSWERS[type] }, usage: {} }))();

/**
 * The tool result of a request: its answers as a JSON array in question order.
 *
 * @param answers - The answers, in question order.
 * @returns The `{ result }` the hook answers with.
 */
const result = (...answers: Array<unknown>) => ({ result: JSON.stringify(answers) });

/** What `setup` stubs. */
type Setup = {
  /** The env variables; unlisted names are unset. */
  env: Record<string, string>;
  /** Answers `http.fetch` for the question type of the request (default: the type's answer). */
  reply?: (type: string) => Reply;
  /** The full tool name a registration answers with (default: `mcp__jev-api__<name>`). */
  toolName?: (name: string) => string;
  /** Answers `env.get` itself instead of the fixed `env` (the engine takes one hook per event, so the test cannot add a second). */
  envGet?: () => unknown;
  /** Leaves `clock.*` to the test (the engine takes one hook per event, so the test cannot add a second). */
  noClock?: boolean;
};

// Stubs every `$` op the module uses. `env` is explicit (unlisted names are unset); `reply` answers http.fetch. The engine
// takes one hook per event for a test, so a test that needs its own `env.get`, `clock.*` or `tool.register` says so here.
function setup(on: On, opts: Setup) {
  const specs: Array<Record<string, unknown>> = [];
  const fetched: Array<Fetched> = [];

  if (opts.envGet) {
    on("env.get", opts.envGet);
  } else {
    mock.env(on, opts.env);
  }

  const clock = opts.noClock ? undefined : mock.clock(on);

  on("tool.register", async (_$, e) => {
    specs.push(e);

    return { value: { tool: (opts.toolName ?? TOOL)(String(e.name)) } };
  });

  on("http.fetch", (_$, e) => {
    const init = e.init as { method: string; headers: Record<string, string>; body: string };
    const body = JSON.parse(init.body) as Fetched["body"];

    fetched.push({ url: String(e.url), method: init.method, headers: init.headers, body });

    return (opts.reply ?? answerReply)(String(body.questions.q0?.type));
  });

  // The engine refuses a session.start answer without { cwd }.
  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  return { specs, fetched, clock: clock as NonNullable<typeof clock> };
}

// The request goes through the bundled MCP server: `$.mcp.connect` and `$.mcp.call` are stubs (no live server).
/** The transport server's name, as `$.mcp.connect` answers it. */
const SERVER = "plugin:jev-api:http";

/**
 * Stubs the transport server: connected, and answering every `request` with System One's noul answer.
 *
 * @param on - The test's `on`.
 * @returns The tools of the server that were called.
 */
function transport(on: On) {
  const outcome = { kind: "ok", status: 200, text: JSON.stringify({ answers: { q0: ANSWERS.noul }, usage: {} }) };
  const called: Array<string> = [];

  on("mcp.connect", () => ({ value: { isConnected: true, server: SERVER } }));

  on("mcp.call", (_$, e) => {
    called.push(String(e.tool));

    return { value: { isError: false, content: [{ type: "text", text: JSON.stringify(outcome) }], structuredContent: outcome } };
  });

  return called;
}

test("a request call is answered through the transport server with the answers in question order", async ($, on) => {
  const { fetched } = setup(on, { env: { JEV_URL: "https://jev.example/x" } });
  const called = transport(on);

  await $.session.start(START);

  expect(await call($, "noul")).toEqual(result(ANSWERS.noul));

  expect(called).toContain("request");
  expect(fetched.length).toBe(0);
});

test("the model is kept off the transport server's tools; other tools keep Claude Code's verdict", async ($, on) => {
  setup(on, { env: {} });

  transport(on);

  // allow, not ask: a test's own $.tool.check passes this hook last, and ask denies it (no user to ask)
  on("tool.check", () => ({ decision: "allow" }));

  await $.session.start(START);

  const own = (await $.tool.check({ tool: "mcp__plugin_jev-api_http__request", input: {} })) as { decision?: string; reason?: string };

  expect(own.decision).toBe("deny");
  expect(String(own.reason)).toContain(TOOL("request"));

  const other = (await $.tool.check({ tool: "Bash", input: { command: "ls" } })) as { decision?: string };

  expect(other.decision).toBe("allow");
});

// Errors are a `deny`: the model reads it as an error result (core drops a hook's own isError).
// Without any env var (blank counts as unset) Haiku, through `$.model.complete`, answers instead of System One.
type Completion = { value: { isAnswered: true; text: string; usage: Record<string, number> } } | { value: { isAnswered: false; reason: string } };

const said = (text: string): Completion => ({ value: { isAnswered: true, text, usage: { input_tokens: 1, output_tokens: 1 } } });

/** Stubs model.complete with `reply`, recording each request. */
function haiku(on: On, reply: () => Completion) {
  const asked: Array<Record<string, unknown>> = [];

  on("model.complete", (_$, e) => {
    asked.push(e);

    return reply();
  });

  return asked;
}

const HAIKU_ANSWERS: Record<string, unknown> = {
  noul: { type: "noul", noul: 0.9 },
  choice: { type: "choice", choice: "greeting", confidence: 0.8, probabilities: { greeting: 0.8, question: 0.2 } },
  // Haiku's own `score` is ignored: the score is derived from the probabilities (here 0.2 + 2 * 0.7 = 1.6).
  score: { type: "score", score: 3, confidence: 0.4, probabilities: { 0: 0.1, 1: 0.2, 2: 0.7 } },
};

// What the tool returns for those answers: noul stretched away from 0.5 (logit x 2.5: 0.9 -> 0.9959), score derived.
const CALIBRATED: Record<string, unknown> = {
  noul: { type: "noul", noul: 0.9959 },
  choice: HAIKU_ANSWERS["choice"],
  score: { type: "score", score: 1.6, confidence: 0.4, legend: { 0: "negative", 1: "neutral", 2: "positive" }, probabilities: { 0: 0.1, 1: 0.2, 2: 0.7 } },
};

const SYSTEMONE = "https://api.typesafe.ai/v1/systemone";

// An invalid set URL is an error naming the variable and sends nothing.
const URL_RULE: Record<string, string> = { JEV_URL: "an http(s) URL", TYPESAFE_BASE_URL: "an http(s) URL without query or fragment" };
// Several questions in one request, keyed q0, q1, ... by index; the answers come back as an array in question order.
/** The default questions of a several-question request: one valid question per type. */
const QUESTIONS = (["noul", "choice", "score"] as const).map((type) => QUESTION[type]);
/**
 * Calls request with the default questions.
 *
 * @param $ - The test's engine.
 * @param input - Call fields merged over the default input (a `questions` array replaces the default questions).
 * @returns The tool result.
 */
const many = ($: Runner, input: Record<string, unknown> = {}) => call($, "noul", { questions: QUESTIONS, ...input });
/**
 * A stubbed 200 http.fetch answer carrying these answers.
 *
 * @param answers - The answers by question key (`q0`, `q1`, ...).
 * @returns The reply function for `setup`.
 */
const answersReply = (answers: Record<string, unknown>) => httpReply(200, JSON.stringify({ model: "jev-1", answers, usage: {} }));

// Case 1: the tool is always registered, whatever the env.
// Case 12: the timeout is the call's `timeout` in seconds, else the `timeout` option, else 20 s; invalid values fall through.
/**
 * Calls a tool against a request that never answers and checks that the call times out after exactly `ms`.
 *
 * @param $ - The test's engine.
 * @param on - The test's hook registrar.
 * @param ms - The expected timeout in milliseconds.
 * @param input - Input fields merged over the tool's default input.
 * @param type - The question type.
 */
async function timesOutAfter($: Runner, on: On, ms: number, input: Record<string, unknown> = {}, type = "noul") {
  const { clock, fetched } = setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: () => new Promise<never>(() => {}) });
  let settled = false;
  const pending = call($, type, input).finally(() => (settled = true));

  // The module loads by dynamic import (file I/O), which one settle does not wait for: flush until the request is out.
  while (fetched.length === 0) {
    await clock.advance(0);
  }

  await clock.advance(ms - 1);

  expect(settled).toBe(false);

  await clock.advance(1);

  expect(await pending).toEqual({ deny: `request: timeout after ${ms}ms` });
}

test("session.start registers request without any env var", async ($, on) => {
  const { specs } = setup(on, { env: {} });

  await $.session.start(START);

  expect(specs.map((s) => s.name)).toEqual(["request"]);
  expect(specs[0]).toMatchObject({ inputSchema: { type: "object", required: ["state", "questions"] } });

  const q = (specs[0] as { inputSchema: { properties: { questions: { description: string } } } }).inputSchema.properties.questions.description;

  expect(q).toContain("timeout and overflow apply to the whole request");
});

for (const type of ["noul", "choice", "score"]) {
  test(`a ${type} question without any env var (or blank ones) is answered by Haiku, no System One request`, async ($, on) => {
    const { fetched } = setup(on, { env: { TYPESAFE_API_KEY: "  ", JEV_URL: "\t" } });
    const asked = haiku(on, () => said("```json\n" + JSON.stringify({ answers: { q0: HAIKU_ANSWERS[type] } }) + "\n```"));

    const r = await call($, type);

    expect(JSON.parse(r.result ?? "null")).toMatchObject([CALIBRATED[type]]);
    expect(fetched.length).toBe(0);
    expect(asked.length).toBe(1);
    expect(asked[0]).toMatchObject({ model: "claude-haiku-5-5" });
    expect(String(asked[0]["prompt"])).toContain("Hello there!");
  });
}

test("request without any env var is answered by Haiku in question order", async ($, on) => {
  setup(on, { env: {} });

  haiku(on, () => said(JSON.stringify({ answers: { q0: HAIKU_ANSWERS["noul"], q1: HAIKU_ANSWERS["choice"] } })));

  const r = (await $.tool.call({ tool: TOOL("request"), state: "Hello", questions: [{ type: "noul", instructions: "Greeting?" }, { type: "choice", instructions: "What?", criteria: { greeting: "hi", question: "?" } }] })) as { result?: string };

  expect(JSON.parse(r.result ?? "null")).toEqual([CALIBRATED["noul"], CALIBRATED["choice"]]);
});

test("a Haiku reply that does not fit the System One format is an error, never a made-up answer", async ($, on) => {
  setup(on, { env: {} });

  let text = "";

  haiku(on, () => said(text));

  const bad = async (reply: unknown, type = "noul") => {
    text = typeof reply === "string" ? reply : JSON.stringify({ answers: { q0: reply } });

    expect((await call($, type)).deny).toMatch(/^request: fallback/);
  };

  await bad("not json");

  await bad("{}");

  await bad({ type: "noul", noul: 1.5 });

  await bad({ type: "score", noul: 0.5 });

  await bad({ type: "choice", choice: "other", confidence: 1, probabilities: { greeting: 1 } }, "choice");

  await bad({ type: "score", confidence: 1, probabilities: { 0: 0, 1: 0, 2: 0 } }, "score");
});

test("Haiku's noul is stretched away from 0.5 and its score is the mean of its normalized probabilities", async ($, on) => {
  setup(on, { env: {} });

  let reply: unknown;

  haiku(on, () => said(JSON.stringify({ answers: { q0: reply } })));

  const ask = async (type: string, answer: unknown) => {
    reply = answer;

    return (JSON.parse((await call($, type)).result ?? "[]") as Array<Record<string, unknown>>)[0];
  };

  expect((await ask("noul", { type: "noul", noul: 0.5 }))["noul"]).toBe(0.5);

  expect((await ask("noul", { type: "noul", noul: 0.1 }))["noul"]).toBe(0.0041);

  expect(Number((await ask("noul", { type: "noul", noul: 0.8 }))["noul"]) > 0.95).toBe(true);

  // Probabilities that sum to 2 are normalized: mean (0.5 + 2 * 1) / 2 = 1.25; Haiku's own score of 4 is ignored.
  expect(await ask("score", { type: "score", score: 4, confidence: 0.5, probabilities: { 0: 0.5, 1: 0.5, 2: 1 } })).toMatchObject({ score: 1.25, probabilities: { 0: 0.25, 1: 0.25, 2: 0.5 } });
});

test("the Haiku prompt carries the calibration guidance", async ($, on) => {
  setup(on, { env: {} });

  const asked = haiku(on, () => said(JSON.stringify({ answers: { q0: HAIKU_ANSWERS["noul"] } })));

  await call($, "noul");

  expect(String(asked[0]["system"])).toMatch(/calibrated estimator/);
  expect(String(asked[0]["system"])).toMatch(/lowest level that fully handles the case/);
});

test("Haiku not answering is an error", async ($, on) => {
  setup(on, { env: {} });

  haiku(on, () => ({ value: { isAnswered: false, reason: "down" } }));

  expect((await call($, "noul")).deny).toBe("request: fallback: down");
});

test("the Haiku fallback still validates input first", async ($, on) => {
  setup(on, { env: {} });

  const asked = haiku(on, () => said("{}"));

  expect(await call($, "noul", { instructions: undefined })).toEqual({ deny: "request: questions[0]: instructions must be a non-empty string" });

  expect(asked.length).toBe(0);
});

test("a configured Jev that answers with an HTTP error is taken over by Haiku, within the timeout that is left", async ($, on) => {
  setup(on, { env: { JEV_URL: "https://jev.example/v1/systemone" }, reply: httpReply(500, "{}") });

  const asked = haiku(on, () => said(JSON.stringify({ answers: { q0: HAIKU_ANSWERS["noul"] } })));

  expect(JSON.parse((await call($, "noul", { timeout: 20 })).result ?? "null")).toEqual([CALIBRATED["noul"]]);

  expect(asked.length).toBe(1);

  const ms = Number(asked[0]?.["timeoutMs"]);

  expect(ms <= 20_000).toBe(true);
  expect(ms > 0).toBe(true);
});

test("a configured Jev that fails without an HTTP status stays an error", async ($, on) => {
  setup(on, { env: { JEV_URL: "https://jev.example/v1/systemone" }, reply: () => ({ deny: "ECONNREFUSED" }) });

  const asked = haiku(on, () => said("{}"));

  expect((await call($, "noul")).deny).toMatch(/^request: /);

  expect(asked.length).toBe(0);
});

test("a tool call before session.start registers the tool once", async ($, on) => {
  const { specs } = setup(on, { env: {} });

  haiku(on, () => said(JSON.stringify({ answers: { q0: HAIKU_ANSWERS["noul"] } })));

  await call($, "noul");

  await call($, "noul");

  expect(specs.map((s) => s.name)).toEqual(["request"]);
});

// Case 10: invalid input, exact messages, no request.
test("invalid input is rejected without a request", async ($, on) => {
  const { fetched } = setup(on, { env: { JEV_URL: "https://jev.example/v1/systemone" } });
  const bad = (type: string, input: Record<string, unknown>, message: string) => call($, type, input).then((r) => expect(r).toEqual({ deny: `request: ${message}` }));

  await bad("noul", { instructions: undefined }, "questions[0]: instructions must be a non-empty string");

  await bad("noul", { instructions: "   " }, "questions[0]: instructions must be a non-empty string");

  await bad("noul", { state: "  " }, "state must be a non-empty string");

  await bad("noul", { criteria: { maybe: "x" } }, "questions[0]: criteria must be an object with optional string fields true and false");

  await bad("noul", { criteria: { true: 1 } }, "questions[0]: criteria must be an object with optional string fields true and false");

  await bad("noul", { criteria: { false: 5 } }, "questions[0]: criteria must be an object with optional string fields true and false");

  await bad("noul", { criteria: { true: "a", false: [] } }, "questions[0]: criteria must be an object with optional string fields true and false");

  await bad("noul", { criteria: ["x"] }, "questions[0]: criteria must be an object with optional string fields true and false");

  await bad("noul", { criteria: null }, "questions[0]: criteria must be an object with optional string fields true and false");

  await bad("choice", { criteria: {} }, "questions[0]: criteria must map 1 to 255 non-blank option names to string descriptions");

  await bad("choice", { criteria: { a: 1 } }, "questions[0]: criteria must map 1 to 255 non-blank option names to string descriptions");

  await bad("choice", { criteria: { " ": "x" } }, "questions[0]: criteria must map 1 to 255 non-blank option names to string descriptions");

  await bad("choice", { criteria: undefined }, "questions[0]: criteria must map 1 to 255 non-blank option names to string descriptions");

  await bad("choice", { criteria: Object.fromEntries(Array.from({ length: 256 }, (_, i) => [`o${i}`, "d"])) }, "questions[0]: criteria must map 1 to 255 non-blank option names to string descriptions");

  await bad("score", { criteria: Array.from({ length: 11 }, (_, i) => `l${i}`) }, "questions[0]: criteria must be an array of 2 to 10 strings");

  await bad("score", { criteria: ["only"] }, "questions[0]: criteria must be an array of 2 to 10 strings");

  await bad("score", { criteria: [] }, "questions[0]: criteria must be an array of 2 to 10 strings");

  await bad("score", { criteria: ["a", 2] }, "questions[0]: criteria must be an array of 2 to 10 strings");

  expect(fetched.length).toBe(0);
});

// Case 14: other tools pass through to the next hook untouched.
test("a call to another tool reaches the next hook unchanged", async ($, on) => {
  setup(on, { env: {} });

  on("tool.call", async (_$, e) => ({ result: e }));

  // the engine adds a tool_use_id to a call's input: the rest must arrive unchanged
  const r = (await $.tool.call({ tool: "Read", file_path: "/x" })) as { result: Record<string, unknown> };

  const { tool_use_id: _id, ...rest } = r.result;

  expect(rest).toEqual({ tool: "Read", file_path: "/x" });
});

// Case 4: any one of the three variables opens the gate.
for (const env of [{ TYPESAFE_API_KEY: "k" }, { TYPESAFE_BASE_URL: "https://proxy.example" }, { JEV_URL: "https://jev.example/x" }] as Array<Record<string, string>>) {
  test(`noul sends one request with only ${Object.keys(env)[0]} set`, async ($, on) => {
    const { fetched } = setup(on, { env });

    expect(await call($, "noul")).toEqual(result(ANSWERS.noul));

    expect(fetched.length).toBe(1);
  });
}

// Case 5
test("noul posts to the default endpoint with the bearer key", async ($, on) => {
  const { fetched } = setup(on, { env: { TYPESAFE_API_KEY: "test-key" } });

  const res = await call($, "noul");

  expect(fetched).toEqual([
    {
      url: SYSTEMONE,
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-key" },
      body: { model: "jev-latest", state: "Hello there!", questions: { q0: QUESTION.noul } },
    },
  ]);

  expect(res).toEqual(result({ type: "noul", noul: 0.9 }));
});

// The key never goes out over plain http: same request, no Authorization header.
test("an http JEV_URL gets the request without the bearer key", async ($, on) => {
  const { fetched } = setup(on, { env: { TYPESAFE_API_KEY: "test-key", JEV_URL: "http://jev.test/v1/systemone" } });

  expect(await call($, "noul")).toEqual(result(ANSWERS.noul));

  expect(fetched.map((f) => f.headers)).toEqual([{ "Content-Type": "application/json" }]);
});

// tool.call follows the name the engine gave each registration, not only the default prefix.
test("tool.call answers the tool names the engine returned", async ($, on) => {
  const { fetched } = setup(on, { env: { JEV_URL: "https://jev.test/v1/systemone" }, toolName: (n) => `mcp__other__${n}` });

  await $.session.start(START);

  for (const type of ["noul", "choice", "score"]) {
    expect(await $.tool.call({ ...one(type), tool: "mcp__other__request" })).toEqual(result(ANSWERS[type]));
  }

  expect(fetched.map((f) => [f.url, f.body.questions.q0.type])).toEqual(["noul", "choice", "score"].map((type) => ["https://jev.test/v1/systemone", type]));
});

// Only an mcp__<plugin>__request answer is followed: anything else must not make the hook claim (or crash on) another tool.
for (
  const [label, name, owned] of [
    ["lacks the mcp__ prefix", "x__request", false],
    ["ends with another tool's name", "mcp__other__Bash", false],
    ["has the mcp__<plugin>__request form", "mcp__other__request", true],
  ] as const
) {
  test(`session.start follows a tool.register answer that ${label} only when it names the own tool`, async ($, on) => {
    setup(on, { env: { JEV_URL: "https://jev.test/v1/systemone" }, toolName: () => name });

    on("tool.call", async () => ({ result: "from-next" }));

    await $.session.start(START);

    expect(await $.tool.call({ tool: "Bash", command: "ls" })).toEqual({ result: "from-next" });

    expect(await $.tool.call({ ...one("noul"), tool: name })).toEqual(owned ? result(ANSWERS.noul) : { result: "from-next" });
  });
}

// A failed registration is logged.
test("a failing tool.register is logged", async ($, on) => {
  const logs: Array<string> = [];

  on("tool.register", async () => {
    throw new Error("boom");
  });

  on("ui.log", async (_$, e) => (logs.push(String(e.text)), { value: undefined }));

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  await $.session.start(START);

  // The engine itself starts the line with the plugin's name.
  expect(logs.length).toBe(1);
  expect(logs[0]).toMatch(/^registering request failed: /);
});

// Case 6
for (const type of ["choice", "score"]) {
  test(`a ${type} question sends its criteria and returns the answer object`, async ($, on) => {
    const { fetched } = setup(on, { env: { TYPESAFE_API_KEY: "k" } });

    const res = await call($, type);

    expect(fetched[0]?.body.questions.q0).toEqual(QUESTION[type]);
    expect(res).toEqual(result(ANSWERS[type]));
    expect((JSON.parse(String(res.result)) as Array<Record<string, unknown>>)[0].probabilities).toBeDefined();
  });
}

// Case 7: endpoint precedence and validation.
test("JEV_URL wins over TYPESAFE_BASE_URL", async ($, on) => {
  const { fetched } = setup(on, { env: { JEV_URL: " https://jev.example/route ", TYPESAFE_BASE_URL: "https://proxy.example" } });

  await call($, "noul");

  expect(fetched[0]?.url).toBe("https://jev.example/route");
});

test("TYPESAFE_BASE_URL gets /v1/systemone appended and trailing slashes dropped", async ($, on) => {
  const { fetched } = setup(on, { env: { TYPESAFE_BASE_URL: "https://proxy.example//" } });

  await call($, "noul");

  expect(fetched[0]?.url).toBe("https://proxy.example/v1/systemone");
});

for (
  const [name, value] of [
    ["JEV_URL", "ftp://x"],
    ["JEV_URL", "not a url"],
    ["JEV_URL", "file:///etc/passwd"],
    ["JEV_URL", "https://"],
    ["JEV_URL", "https://a b/x"],
    ["TYPESAFE_BASE_URL", "ftp://x"],
    ["TYPESAFE_BASE_URL", "https://h/api?tenant=x"],
    ["TYPESAFE_BASE_URL", "https://h/api#frag"],
  ]
) {
  test(`${name}=${value} is an error and sends nothing`, async ($, on) => {
    const a = setup(on, { env: { [name]: value } });

    expect(await call($, "noul")).toEqual({ deny: `request: ${name} must be ${URL_RULE[name]}` });

    expect(a.fetched.length).toBe(0);
  });
}

test("a 2xx non-JSON body is reported as invalid JSON", async ($, on) => {
  setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: httpReply(200, "<html>") });

  expect(await call($, "noul")).toEqual({ deny: "request: HTTP 200 response was not valid JSON" });
});

// Case 8
test("TYPESAFE_DEFAULT_MODEL overrides the model", async ($, on) => {
  const { fetched } = setup(on, { env: { TYPESAFE_API_KEY: "k", TYPESAFE_DEFAULT_MODEL: " jev-test " } });

  await call($, "noul");

  expect(fetched[0]?.body.model).toBe("jev-test");
});

// Case 9
test("no TYPESAFE_API_KEY means no Authorization header", async ($, on) => {
  const { fetched } = setup(on, { env: { JEV_URL: "https://jev.example/x" } });

  await call($, "noul");

  expect(fetched[0]?.headers).toEqual({ "Content-Type": "application/json" });
});

// Case 11: HTTP errors with the API's detail.
test("HTTP 400 returns the detail string", async ($, on) => {
  setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: httpReply(400, JSON.stringify({ detail: "bad" })) });

  expect(await call($, "noul")).toEqual({ deny: "request: HTTP 400: bad" });
});

test("HTTP 422 returns the stringified detail array", async ($, on) => {
  const detail = [{ loc: ["body", "state"], msg: "field required" }];

  setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: httpReply(422, JSON.stringify({ detail })) });

  expect(await call($, "noul")).toEqual({ deny: `request: HTTP 422: ${JSON.stringify(detail)}` });
});

// The live System One server answers errors as { error: { code, message, type } }.
test("HTTP 400 returns the message of an error object", async ($, on) => {
  const error = { code: 400, message: "model 'no-such-model' not found", type: "invalid_request_error" };

  setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: httpReply(400, JSON.stringify({ error })) });

  expect(await call($, "noul")).toEqual({ deny: "request: HTTP 400: model 'no-such-model' not found" });
});

test("HTTP 500 with a non-JSON body returns only the status", async ($, on) => {
  setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: httpReply(500, "oops") });

  expect(await call($, "noul")).toEqual({ deny: "request: HTTP 500" });
});

// The engine's fetch errors quote the URL, which may carry a private host or token: the result names the variable instead.
for (
  const [name, value, quoted, shown] of [
    ["JEV_URL", "https://jev.example/x?token=secret", "https://jev.example/x?token=secret", "<JEV_URL>"],
    ["JEV_URL", "https://JEV.example/x", "https://jev.example/x", "<JEV_URL>"],
    ["TYPESAFE_BASE_URL", "https://proxy.example/t0k3n", "https://proxy.example/t0k3n/v1/systemone", "<TYPESAFE_BASE_URL>/v1/systemone"],
  ]
) {
  test(`a failed request does not quote ${name}=${value}`, async ($, on) => {
    setup(on, { env: { [name]: value }, reply: () => ({ deny: `$.http.fetch(${quoted}) failed: ECONNREFUSED` }) });

    // the engine puts its own prefix before a refused fetch's text
    expect(await call($, "noul")).toEqual({ deny: `request: jev-api: $.http.fetch: $.http.fetch(${shown}) failed: ECONNREFUSED` });
  });
}

test("a hung request times out after the default 20 s", async ($, on) => {
  await timesOutAfter($, on, 20_000);
});

test("a call's timeout sets the request timeout in seconds", async ($, on) => {
  await timesOutAfter($, on, 5000, { timeout: 5 });
});

test("a request with several questions takes a timeout too", async ($, on) => {
  await timesOutAfter($, on, 2000, { timeout: 2, questions: QUESTIONS });
});

test("without a call timeout the timeout option applies", { options: { timeout: 7 } }, async ($, on) => {
  await timesOutAfter($, on, 7000);
});

test("a call's timeout wins over the timeout option", { options: { timeout: 7 } }, async ($, on) => {
  await timesOutAfter($, on, 3000, { timeout: 3 });
});

for (const timeout of ["5", 0, -2, true, null]) {
  test(`an invalid call timeout ${JSON.stringify(timeout)} falls back to the timeout option`, { options: { timeout: 7 } }, async ($, on) => {
    await timesOutAfter($, on, 7000, { timeout });
  });
}

// A string never reaches the mod: the engine checks an option against userConfig (tests/direct.test.ts holds that row).
for (const timeout of [0, -1]) {
  test(`an invalid timeout option ${JSON.stringify(timeout)} falls back to 20 s`, { options: { timeout } }, async ($, on) => {
    await timesOutAfter($, on, 20_000);
  });
}

// Above 30 s (the engine's own fetch cap) a timeout counts as 30 s: in ms past 2^31-1 a setTimeout would fire at once.
test("a call's timeout above 30 s counts as 30 s", async ($, on) => {
  await timesOutAfter($, on, 30_000, { timeout: 3_600_000 });
});

test("a timeout option above 30 s counts as 30 s", { options: { timeout: 9_999_999 } }, async ($, on) => {
  await timesOutAfter($, on, 30_000);
});

test("a settled request cancels its timeout timer", async ($, on) => {
  const signals: Array<AbortSignal> = [];

  // The test's own clock: a wait only ends when its dispatch is cancelled; its signal is what `cancel()` aborts.
  on("clock.after", (_$, _e, next) => {
    signals.push(next.signal);

    return new Promise((resolve) => {
      next.signal.addEventListener("abort", () => resolve({ value: undefined }));
    });
  });

  on("clock.now", () => ({ value: 0 }));

  setup(on, { env: { TYPESAFE_API_KEY: "k" }, noClock: true });

  expect(await call($, "noul")).toEqual(result(ANSWERS.noul));

  // the lazy registration waits behind a timer of its own: every timer, that one too, is cancelled when its wait ends
  expect(signals.length > 0).toBe(true);
  expect(signals.every((s) => s.aborted)).toBe(true);
});

// Case 13: missing or wrong-type answer.
test("a wrong-type or missing answer is an error", async ($, on) => {
  setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: httpReply(200, JSON.stringify({ answers: { q0: ANSWERS.score } })) });

  expect(await call($, "noul")).toEqual({ deny: "request: response had no valid noul answer for questions[0]" });
});

test("a System One answer with invalid fields is an error, for noul, choice and score", async ($, on) => {
  let answer: unknown;

  setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: () => httpReply(200, JSON.stringify({ answers: { q0: answer } }))() });

  const bad = async (type: string, a: unknown) => {
    answer = a;

    expect(await call($, type)).toEqual({ deny: `request: response had no valid ${type} answer for questions[0]` });
  };

  await bad("noul", { type: "noul", noul: 1.5 });

  await bad("noul", { type: "noul" });

  await bad("choice", { type: "choice", choice: "zzz", probabilities: "junk" });

  await bad("choice", { type: "choice", choice: "greeting", probabilities: { greeting: 0.8, question: 0.2 } });

  await bad("choice", { type: "choice", choice: "greeting", confidence: 0.8, probabilities: { greeting: 0.8 } });

  await bad("score", { ...ANSWERS.score as object, score: "high" });

  await bad("score", { ...ANSWERS.score as object, probabilities: { 0: 0.5 } });

  await bad("score", { ...ANSWERS.score as object, score: 99 });

  await bad("score", { ...ANSWERS.score as object, score: -0.5 });
});

test("a response without answers is an error", async ($, on) => {
  setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: httpReply(200, "{}") });

  expect(await call($, "choice")).toEqual({ deny: "request: response had no valid choice answer for questions[0]" });
});

test("request sends every question in one request and returns the answers in question order", async ($, on) => {
  const { fetched } = setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: answersReply({ q2: ANSWERS.score, q0: ANSWERS.noul, q1: ANSWERS.choice }) });

  expect(await many($)).toEqual(result(ANSWERS.noul, ANSWERS.choice, ANSWERS.score));

  expect(fetched.length).toBe(1);
  expect(fetched[0].body).toEqual({ model: "jev-latest", state: "Hello there!", questions: { q0: QUESTIONS[0], q1: QUESTIONS[1], q2: QUESTIONS[2] } });
});

test("request: one missing or wrong-type answer fails the whole call", async ($, on) => {
  setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: answersReply({ q0: ANSWERS.noul, q1: ANSWERS.score, q2: ANSWERS.score }) });

  expect(await many($)).toEqual({ deny: "request: response had no valid choice answer for questions[1]" });
});

test("request: an HTTP error is prefixed with request", async ($, on) => {
  setup(on, { env: { TYPESAFE_API_KEY: "k" }, reply: httpReply(503, "") });

  expect(await many($)).toEqual({ deny: "request: HTTP 503" });
});

test("request: invalid input names the question and sends nothing", async ($, on) => {
  const { fetched } = setup(on, { env: { TYPESAFE_API_KEY: "k" } });

  expect(await many($, { state: " " })).toEqual({ deny: "request: state must be a non-empty string" });

  expect(await many($, { questions: [] })).toEqual({ deny: "request: questions must be a non-empty array" });

  expect(await many($, { questions: "noul" })).toEqual({ deny: "request: questions must be a non-empty array" });

  expect(await many($, { questions: [QUESTIONS[0], { type: "rank", instructions: "x" }] })).toEqual({ deny: "request: questions[1]: type must be one of noul, choice, score" });

  expect(await many($, { questions: [QUESTIONS[0], null] })).toEqual({ deny: "request: questions[1]: type must be one of noul, choice, score" });

  expect(await many($, { questions: [{ ...QUESTIONS[2], criteria: ["only"] }] })).toEqual({ deny: "request: questions[0]: criteria must be an array of 2 to 10 strings" });

  expect(await many($, { questions: [{ type: "noul", instructions: "" }] })).toEqual({ deny: "request: questions[0]: instructions must be a non-empty string" });

  expect(fetched.length).toBe(0);
});

// A registered tool that no hook answers fails, so a throw before the answer must still answer.
test("a refused env read still answers the tool", async ($, on) => {
  const { fetched } = setup(on, { env: {}, envGet: async () => ({ deny: "env reads blocked" }) });

  expect(await call($, "noul")).toEqual({ deny: "request: jev-api: $.env.get: env reads blocked" });

  expect(fetched.length).toBe(0);
});

// A Haiku choice answer is normalized like a score: the probabilities sum to 1.
test("Haiku choice probabilities are normalized", async ($, on) => {
  haiku(on, () => said(JSON.stringify({ answers: { q0: { type: "choice", choice: "greeting", confidence: 0.8, probabilities: { greeting: 0.97, question: 0.195 } } } })));

  mock.env(on, {});

  const r = await call($, "choice");

  const answer = (JSON.parse(r.result ?? "[]") as Array<{ probabilities: Record<string, number> }>)[0];

  expect(Math.abs(answer.probabilities["greeting"] - 0.8325) < 0.0005).toBe(true);
  expect(Math.abs(answer.probabilities["greeting"] + answer.probabilities["question"] - 1) < 0.0005).toBe(true);
});

// D3: $.model.complete refuses a timeoutMs that is not a positive whole number; 2.01 s * 1000 is 2009.9999999999998.
test("the Haiku timeout is a whole number of milliseconds", async ($, on) => {
  const asked = haiku(on, () => said("{}"));

  mock.env(on, {});

  await call($, "noul", { timeout: 2.01 });

  await call($, "noul", { timeout: 0.0004 });

  expect(asked.map((r) => r["timeoutMs"])).toEqual([2010, 1]);
});

// The Haiku reply cleanup must not take quadratic time on a long whitespace run: no wall-clock threshold, the run is long
// enough (3*10^5 characters, about 10^11 steps if quadratic) that a quadratic cleanup stalls the run for minutes. A
// synchronous regex cannot be cut off by `timeoutMs` (probed: a quadratic `\s+$` hung vitest for over 200 s), so a
// regression shows as a stalled job, not as a fast failure; the linear cleanup finishes in milliseconds.
test("a Haiku reply with a long whitespace run is cleaned in linear time", { timeoutMs: 5000 }, async ($, on) => {
  const pad = " ".repeat(300_000);

  haiku(on, () => said(`{"answers":{"q0":{"type":"noul","noul":0.5}${pad}}}`));

  mock.env(on, {});

  const r = await call($, "noul");

  expect(r.result).toBeDefined();
});

// F04: the Haiku output budget grows with the options a choice answer has to list.
test("the Haiku output budget covers a choice with many options", async ($, on) => {
  const asked = haiku(on, () => said("{}"));

  mock.env(on, {});

  const criteria = Object.fromEntries(Array.from({ length: 255 }, (_, i) => [`option number ${i}`, "d"]));

  await call($, "choice", { criteria });

  await call($, "noul");

  expect(Number(asked[0]["maxTokens"]) > 4096).toBe(true);
  expect(Number(asked[1]["maxTokens"])).toBe(512); // unchanged for a noul question
});

// haikuTokens: 256 + 256 (one question) + per option (ceil(len/3) + 12) + the longest option once more (an echoed name).
test("the Haiku output budget counts the longest option name a second time", async ($, on) => {
  const asked = haiku(on, () => said("{}"));

  mock.env(on, {});

  await call($, "choice", { criteria: { abcdef: "d", a: "d" } });

  expect(Number(asked[0]["maxTokens"])).toBe(256 + 256 + (2 + 12) + (1 + 12) + 2);
});

test("the Haiku output budget counts non-ASCII option names at one token per character", async ($, on) => {
  const asked = haiku(on, () => said("{}"));

  mock.env(on, {});

  const criteria = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`${"あ".repeat(28)}${String(i).padStart(2, "0")}`, "d"]));

  await call($, "choice", { criteria });

  expect(Number(asked[0]["maxTokens"]) >= 2400).toBe(true);
});

test("the Haiku output budget grows with the levels of a score", async ($, on) => {
  const asked = haiku(on, () => said("{}"));

  mock.env(on, {});

  await call($, "score", { criteria: Array.from({ length: 10 }, (_, i) => `level ${i}`) });

  await call($, "score", { criteria: ["low", "high"] });

  expect(Number(asked[0]["maxTokens"]) > Number(asked[1]["maxTokens"])).toBe(true);
});

test("a Haiku choice whose probabilities are all 0 is an error", async ($, on) => {
  setup(on, { env: {} });

  haiku(on, () => said(JSON.stringify({ answers: { q0: { type: "choice", choice: "greeting", confidence: 1, probabilities: { greeting: 0, question: 0 } } } })));

  expect((await call($, "choice")).deny).toMatch(/^request: fallback/);
});

test("the Haiku output budget is capped at 16384", async ($, on) => {
  const asked = haiku(on, () => said("{}"));

  mock.env(on, {});

  const criteria = Object.fromEntries(Array.from({ length: 255 }, (_, i) => [`${"x".repeat(200)}${i}`, "d"]));

  await call($, "choice", { criteria });

  expect(asked[0]["maxTokens"]).toBe(16_384);
});

test("a blank TYPESAFE_DEFAULT_MODEL counts as unset: jev-latest", async ($, on) => {
  const { fetched } = setup(on, { env: { JEV_URL: "https://jev.example/x", TYPESAFE_DEFAULT_MODEL: "  " } });

  await call($, "noul");

  expect(fetched[0]?.body.model).toBe("jev-latest");
});

for (const [label, wrap] of [["a fenced reply with a trailing newline", (j: string) => "```json\n" + j + "\n```\n"], ["a bare fence", (j: string) => "```\n" + j + "\n```"]] as const) {
  test(`JJ Haiku: ${label} is read`, async ($, on) => {
    setup(on, { env: {} });

    haiku(on, () => said(wrap(JSON.stringify({ answers: { q0: HAIKU_ANSWERS["noul"] } }))));

    const r = await call($, "noul");

    expect(JSON.parse(r.result ?? "null")).toMatchObject([CALIBRATED["noul"]]);
  });
}
