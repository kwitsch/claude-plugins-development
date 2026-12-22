import { expect, test } from "claude-code/testing";
import { ROWS as ALL } from "../../test/fixtures/effort-scores.ts";
import type { Row } from "../../test/fixtures/effort-scores.ts";
import { byId, mech, scored } from "../../test/support/answers.ts";
import { effortOf } from "../../test/support/behaviors.ts";
import { setup } from "../../test/support/setup.ts";
import { user } from "../../test/support/turns.ts";
import type { On, Runner } from "../../test/support/types.ts";

const ROWS = ALL.filter((r) => r.kind !== "step");
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

function feed(on: On) {
  const state = { row: ROWS[0], shortcut: true };

  setup(on, {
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

async function estimate($: Runner, fed: ReturnType<typeof feed>, r: Row, shortcut = true) {
  fed.state.row = r;
  fed.state.shortcut = shortcut;

  const { effort, source } = await fed.run($);

  return { level: EFFORTS.indexOf(effort ?? ""), source };
}

test("the fixture has 120 request records: 60 prompts in both request shapes, 24 per label", () => {
  expect(ROWS.length).toBe(120);

  for (const l of [0, 1, 2, 3, 4]) {
    expect(ROWS.filter((r) => r.label === l).length).toBe(24);
  }
});

test("A1: no record falls back, whatever its confidence", async ($, on) => {
  const fed = feed(on);
  let fallbacks = 0;

  for (const r of ROWS) {
    const { level, source } = await estimate($, fed, r);

    if (source === "fallback" || level < 0) {
      fallbacks++;
    }
  }

  expect(fallbacks).toBe(0);
});

test("A2: the calibrated level hits min(label, xhigh) in at least 104 of 120", async ($, on) => {
  const fed = feed(on);
  let hits = 0;

  for (const r of ROWS) {
    if ((await estimate($, fed, r, false)).level === Math.min(r.label, 3)) {
      hits++;
    }
  }

  expect(hits).toBeGreaterThanOrEqual(104);
});

test("A3: no medium or harder record counts as mechanical", async ($, on) => {
  const fed = feed(on);
  let mechanical = 0;

  for (const r of ROWS.filter((x) => x.label > 0)) {
    if ((await estimate($, fed, r)).source === "mechanical") {
      mechanical++;
    }
  }

  expect(mechanical).toBe(0);
});

test("A4: at least 20 of 24 low records run at low effort", async ($, on) => {
  const fed = feed(on);
  let low = 0;

  for (const r of ROWS.filter((x) => x.label === 0)) {
    if ((await estimate($, fed, r)).level === 0) {
      low++;
    }
  }

  expect(low).toBeGreaterThanOrEqual(20);
});
