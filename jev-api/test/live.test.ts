import { describe, expect, mock, test } from "claude-code/testing";
import { call, QUESTION, START, TOOL } from "../claude-tests/kit.js";
import { initOf } from "../claude-tests/readers.js";
import type { On, TestJson } from "../claude-tests/shapes.js";

function live(on: On) {
  mock.env(on, { JEV_URL: process.env.JEV_URL ?? "", TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY ?? "", TYPESAFE_DEFAULT_MODEL: process.env.TYPESAFE_DEFAULT_MODEL ?? "" });

  mock.clock(on);

  on("tool.register", async (_$, e) => ({ value: { tool: TOOL(String(e.name)) } }));

  on("session.start", async (_$, e) => ({ cwd: e.cwd }));

  on("http.fetch", async (_$, e) => {
    const r = await fetch(String(e.url), initOf(e.init));

    return { value: { status: r.status, ok: r.ok, headers: Object.fromEntries(r.headers), text: await r.text() } };
  });
}

describe.skipIf(!process.env.JEV_URL)("live JEV System One (JEV_URL)", () => {
  test("request answers a noul, a choice and a score question in one request", { timeoutMs: 60_000 }, async ($, on) => {
    live(on);

    await $.session.start(START);

    const res = await call($, "noul", { questions: [QUESTION["noul"], QUESTION["choice"], QUESTION["score"]] });

    expect(res.deny).toBeUndefined();

    const [noul, choice, score]: Array<Record<string, TestJson>> = JSON.parse(String(res.result));

    expect([noul.type, choice.type, score.type]).toEqual(["noul", "choice", "score"]);
    expect(typeof noul.noul).toBe("number");
    expect(Number(noul.noul) >= 0 && Number(noul.noul) <= 1).toBe(true);
    expect(["greeting", "question"]).toContain(choice.choice);
    expect(typeof score.score).toBe("number");
    expect(Number(score.score) >= 0 && Number(score.score) <= 2).toBe(true);
  });
});
