import { expect, test } from "claude-code/testing";
import { byId, mech, scored } from "../../test/support/answers.ts";
import { criteriaOf } from "../../test/support/asked.ts";
import { claudeBeneath, effortOf } from "../../test/support/behaviors.ts";
import { CWD, sessionStubs, START } from "../../test/support/constants.ts";
import { keysOf } from "../../test/support/records.ts";
import { setup } from "../../test/support/setup.ts";
import { drain, step, user } from "../../test/support/turns.ts";
import type { Dict } from "../../test/support/world.ts";

const PROMPT = [user("add a retry to the HTTP client")];

test("without a usable score the session effort stays, unclamped", async ($, on) => {
  setup(on, { messages: PROMPT, jev: byId({ effort: scored(Number.NaN), mechanical: mech(0.1) }) });

  const run = effortOf(on);

  expect((await run($)).effort).toBe("unchanged");

  expect((await run($, { effort: "max" })).effort).toBe("unchanged");
});

test("a low confidence score still counts, a NaN score does not", async ($, on) => {
  let answer: Dict = scored(0.2, 0.4);

  setup(on, {
    messages: PROMPT,
    jev: byId({
      get effort() {
        return answer;
      },
      mechanical: mech(0.1),
    }),
  });

  const run = effortOf(on);

  expect(await run($)).toEqual({ effort: "low", source: "jev" });

  answer = scored(Number.NaN);

  expect((await run($)).effort).toBe("unchanged");
});

test("estimateEffort gives a mechanical prompt minEffort, whatever the score", async ($, on) => {
  setup(on, { messages: PROMPT, jev: byId({ mechanical: mech(0.9) }) });

  expect(await effortOf(on)($)).toEqual({ effort: "low", source: "mechanical" });
});

test("estimateEffort gives a mechanical prompt a raised minEffort", { options: { minEffort: "medium" } }, async ($, on) => {
  setup(on, { messages: PROMPT, jev: byId({ mechanical: mech(0.9) }) });

  expect(await effortOf(on)($)).toEqual({ effort: "medium", source: "mechanical" });
});

test("below MECHANICAL_FROM (0.9) the score decides: 0.89 and 0.5 do not count as mechanical", async ($, on) => {
  let mechanical = 0.89;

  setup(on, {
    messages: PROMPT,
    jev: byId({
      effort: scored(2.4),
      get mechanical() {
        return mech(mechanical);
      },
    }),
  });

  const run = effortOf(on);

  expect(await run($)).toEqual({ effort: "high", source: "jev" });

  mechanical = 0.5;

  expect(await run($)).toEqual({ effort: "high", source: "jev" });
});

test("the score's cut points map to the rounded levels, clamped to 0..4", { options: { maxEffort: "max" } }, async ($, on) => {
  let score = 0;

  setup(on, {
    messages: PROMPT,
    jev: byId({
      get effort() {
        return scored(score);
      },
      mechanical: mech(0.1),
    }),
  });

  const run = effortOf(on);

  const levels: Array<[number, string]> = [
    [-1, "low"],
    [0, "low"],
    [1.06, "low"],
    [1.07, "medium"],
    [2.17, "medium"],
    [2.18, "high"],
    [2.98, "high"],
    [2.99, "xhigh"],
    [3.42, "xhigh"],
    [3.43, "max"],
    [9, "max"],
  ];

  for (const [s, effort] of levels) {
    score = s;

    expect(await run($), `score ${s}`).toEqual({ effort, source: "jev" });
  }
});

test("the same score gives every model the same level", async ($, on) => {
  let score = 1.6;

  setup(on, {
    messages: PROMPT,
    jev: byId({
      get effort() {
        return scored(score);
      },
      mechanical: mech(0.1),
    }),
  });

  sessionStubs(on);

  const run = effortOf(on);

  for (const model of ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5", "claude-fable-5"]) {
    await $.session.start(START);

    score = 1.6;

    expect((await run($, { model })).effort, model).toBe("medium");

    await $.session.start(START);

    score = 2.2;

    expect((await run($, { model })).effort, model).toBe("high");
  }
});

test("Jev's estimate stays within maxEffort", async ($, on) => {
  setup(on, { messages: PROMPT, jev: byId({ effort: scored(4), mechanical: mech(0.1) }) });

  expect(await effortOf(on)($, { model: "claude-haiku-5-5" })).toEqual({ effort: "xhigh", source: "jev" });
});

test("Jev's estimate stays within a raised minEffort", { options: { minEffort: "medium" } }, async ($, on) => {
  setup(on, { messages: PROMPT, jev: byId({ effort: scored(0), mechanical: mech(0.1) }) });

  expect(await effortOf(on)($, { model: "claude-fable-5" })).toEqual({ effort: "medium", source: "jev" });
});

test("a turn's next-action question has string instructions and one string criterion per option", async ($, on) => {
  const { sent } = setup(on, { messages: [user("what does src/app.ts export?")], files: [`${CWD}/src/app.ts`], jev: () => undefined });

  claudeBeneath(on, []);

  await drain($.turn.step(step));

  const q = sent.find((x) => x.id === "next_action");

  expect(q?.type).toBe("choice");
  expect(q?.instructions).toMatch(/^An AI coding assistant is working on the user request in `request`; .* pick claude\.$/);
  expect(keysOf(q?.criteria)).toEqual(["claude", "read src/app.ts"]);
  expect(criteriaOf(q)["read src/app.ts"]).toBe("Read the file src/app.ts");
});
