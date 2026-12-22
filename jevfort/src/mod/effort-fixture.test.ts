import { expect, test } from "claude-code/testing";
import { MODEL as D1_2B, ROWS as D1_2B_ROWS } from "../../test/fixtures/effort-scores-d1-2b.ts";
import type { Row } from "../../test/fixtures/effort-scores-d1-2b.ts";
import { MODEL as D1_3B, ROWS as D1_3B_ROWS } from "../../test/fixtures/effort-scores-d1-3b.ts";
import { byId, mech, scored } from "../../test/support/answers.ts";
import { effortOf } from "../../test/support/behaviors.ts";
import { setup } from "../../test/support/setup.ts";
import { user } from "../../test/support/turns.ts";
import type { On, Runner } from "../../test/support/types.ts";

const MEASURED = [[D1_2B, D1_2B_ROWS], [D1_3B, D1_3B_ROWS]] as const;
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

function feed(on: On, jevModel: string) {
  const state: { row: Row | undefined; shortcut: boolean } = { row: undefined, shortcut: true };

  setup(on, {
    jevModel,
    messages: [user("estimate this")],
    jev: byId({
      get effort() {
        return scored(state.row?.score ?? 0, state.row?.confidence);
      },
      get mechanical() {
        return mech(state.shortcut ? (state.row?.mechanical ?? 0) : 0);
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

for (const [model, all] of MEASURED) {
  const rows = all.filter((r) => r.kind !== "step");

  test(`${model}: the fixture has the same number of requests per label`, () => {
    expect(rows.length).toBeGreaterThanOrEqual(60);

    for (const l of [0, 1, 2, 3, 4]) {
      expect(rows.filter((r) => r.label === l).length).toBe(rows.length / 5);
    }
  });

  test(`${model}: its cuts hit min(label, xhigh) for at least 83% of the requests, none falls back`, async ($, on) => {
    const fed = feed(on, model);
    let hits = 0;

    for (const r of rows) {
      const { level, source } = await estimate($, fed, r, false);

      expect(source).toBe("jev");

      if (level === Math.min(r.label, 3)) {
        hits++;
      }
    }

    expect(hits / rows.length).toBeGreaterThanOrEqual(0.83);
  });

  test(`${model}: no medium or harder request counts as mechanical, most low ones run at low`, async ($, on) => {
    const fed = feed(on, model);
    const lows: Array<number> = [];
    const others: Array<string> = [];

    for (const r of rows) {
      const { level, source } = await estimate($, fed, r);

      if (r.label === 0) {
        lows.push(level);
      } else {
        others.push(source ?? "");
      }
    }

    expect(new Set(others)).toEqual(new Set(["jev"]));
    expect(lows.filter((level) => level === 0).length / lows.length).toBeGreaterThanOrEqual(0.8);
  });
}
