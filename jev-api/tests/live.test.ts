// Live smoke test (opt-in, vitest only: it needs the shell's environment and the network): runs the mod on src/ against the
// System One server named by JEV_URL; skipped without it. Nothing is hardcoded: the URL, key and model come only from the
// environment.
import { describe, expect, mock, test } from "claude-code/testing";
import { call, QUESTION, START, TOOL } from "../claude-tests/kit.js";
import type { On } from "../claude-tests/kit.js";

describe.skipIf(!process.env.JEV_URL)("live JEV System One (JEV_URL)", () => {
  /** Forwards the module's http.fetch to the real global fetch; the mock clock is never advanced (no timeout race). */
  function live(on: On) {
    mock.env(on, { JEV_URL: process.env.JEV_URL ?? "", TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY ?? "", TYPESAFE_DEFAULT_MODEL: process.env.TYPESAFE_DEFAULT_MODEL ?? "" });

    mock.clock(on);

    on("tool.register", async (_$, e) => ({ value: { tool: TOOL(String(e.name)) } }));

    on("session.start", async (_$, e) => ({ cwd: e.cwd }));

    on("http.fetch", async (_$, e) => {
      const r = await fetch(String(e.url), e.init as RequestInit);

      return { value: { status: r.status, ok: r.ok, headers: Object.fromEntries(r.headers), text: await r.text() } };
    });
  }

  test("request answers a noul, a choice and a score question in one request", { timeoutMs: 60_000 }, async ($, on) => {
    live(on);

    await $.session.start(START);

    const res = await call($, "noul", { questions: [QUESTION["noul"], QUESTION["choice"], QUESTION["score"]] });

    expect(res.deny).toBeUndefined();

    const [noul, choice, score] = JSON.parse(String(res.result)) as Array<Record<string, unknown>>;

    expect([noul.type, choice.type, score.type]).toEqual(["noul", "choice", "score"]);
    expect(typeof noul.noul).toBe("number");
    expect((noul.noul as number) >= 0 && (noul.noul as number) <= 1).toBe(true);
    expect(["greeting", "question"]).toContain(choice.choice);
    // An expected level: a fraction between the level indexes, so check the range.
    expect(typeof score.score).toBe("number");
    expect((score.score as number) >= 0 && (score.score as number) <= 2).toBe(true);
  });
});
