// Acceptance criteria A1 to A5 of the effort calibration, against 120 recorded Jev answers (60 prompts, German and
// English; labels 0 low .. 4 max; d1-3b, 2026-11-13), through src/hooks/register.ts: each record's score
// and mechanical answer are Jev's answers to step 0's `effort` and `mechanical` questions, and the level and source step 0 logs are checked.
import { expect, test } from "claude-code/testing";
import { ROWS } from "./fixtures/effort-scores.js";
import type { Row } from "./fixtures/effort-scores.js";
import { byId, effortOf, mech, scored, setup, user } from "./kit.js";
import type { On, Runner } from "./kit.js";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

/**
 * Feeds the fake Jev one record at a time: the record's score and, unless `shortcut` is off, its mechanical answer.
 *
 * @param on - The test's `on`.
 * @returns The state to set before each estimate, and the step-0 runner.
 */
function feed(on: On) {
  const state = { row: ROWS[0], shortcut: true };

  setup(on, {
    // The fake answers by question id: the prompt text does not matter.
    messages: [user("estimate this")],
    jev: byId({
      get effort() {
        return scored(state.row.score, state.row.confidence);
      },
      get mechanical() {
        return mech(state.shortcut ? state.row.mechanical : 0);
      },
    }),
  });

  return { state, run: effortOf(on) };
}

/**
 * The estimate of one record, as step 0 logs it (Opus, session effort high, options low..xhigh).
 *
 * @param $ - The test's `$`.
 * @param fed - The fake Jev's state and runner from `feed`.
 * @param r - The record.
 * @param shortcut - Whether the mechanical answer counts (false: the score alone decides).
 * @returns The effort's level index and the estimate's source.
 */
async function estimate($: Runner, fed: ReturnType<typeof feed>, r: Row, shortcut = true) {
  fed.state.row = r;
  fed.state.shortcut = shortcut;

  const { effort, source } = await fed.run($);

  return { level: EFFORTS.indexOf(effort ?? ""), source };
}

test("the fixture has 120 records: 60 prompts in both languages, 24 per label", () => {
  expect(ROWS.length).toBe(120);
  expect(ROWS.filter((r) => r.lang === "de").length).toBe(60);

  for (const l of [0, 1, 2, 3, 4]) {
    expect(ROWS.filter((r) => r.label === l).length).toBe(24);
  }
});

test("A1: no record falls back, whatever its confidence", async ($, on) => {
  const fed = feed(on);
  let fallbacks = 0;

  for (const r of ROWS) {
    const { level, source } = await estimate($, fed, r);

    // Level -1: step 0 chose no effort (Jev's answer was rejected: it logs `unchanged · jev unavailable`, read as source `jev`).
    if (source === "fallback" || level < 0) {
      fallbacks++;
    }
  }

  expect(fallbacks).toBe(0);
});

test("A2: the calibrated level hits min(label, xhigh) in at least 100 of 120", async ($, on) => {
  const fed = feed(on);
  let hits = 0;

  for (const r of ROWS) {
    if ((await estimate($, fed, r, false)).level === Math.min(r.label, 3)) {
      hits++;
    }
  }

  expect(hits >= 100).toBe(true);
});

test("A3: no medium record counts as mechanical", async ($, on) => {
  const fed = feed(on);
  let mechanical = 0;

  for (const r of ROWS.filter((x) => x.label === 1)) {
    if ((await estimate($, fed, r)).source === "mechanical") {
      mechanical++;
    }
  }

  expect(mechanical).toBe(0);
});

test("A4: at least 20 of 24 low records count as mechanical", async ($, on) => {
  const fed = feed(on);
  let mechanical = 0;

  for (const r of ROWS.filter((x) => x.label === 0)) {
    if ((await estimate($, fed, r)).source === "mechanical") {
      mechanical++;
    }
  }

  expect(mechanical >= 20).toBe(true);
});

test("A5: German and English of the same prompt get the same level in at least 50 of 60", async ($, on) => {
  const fed = feed(on);
  const levelOf = new Map<number, number>();

  for (const r of ROWS.filter((x) => x.lang === "en")) {
    levelOf.set(r.id, (await estimate($, fed, r, false)).level);
  }

  expect(levelOf.size).toBe(60);

  let same = 0;

  for (const r of ROWS.filter((x) => x.lang === "de")) {
    if (levelOf.get(r.id) === (await estimate($, fed, r, false)).level) {
      same++;
    }
  }

  expect(same >= 50).toBe(true);
});
