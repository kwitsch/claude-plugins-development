import { expect, test } from "vitest";
import { freshStopState, holdsTurn, stopsTurn } from "./stop.ts";

const LIMITS = { coldCache: 20, weakLimit: 60, hardLimit: 95 };

test("the weak limit stops only the first step of a headless turn", () => {
  expect(stopsTurn(freshStopState(), 70, LIMITS, 0)).toBe(false);
  expect(stopsTurn({ ...freshStopState(), isHeadless: true }, 70, LIMITS, 1)).toBe(false);
  expect(stopsTurn({ ...freshStopState(), isHeadless: true }, 70, LIMITS, 0)).toBe(true);
});

test("a weak stop without effect does not repeat, but the hard limit still stops", () => {
  const st = { ...freshStopState(), isHeadless: true };

  expect(stopsTurn(st, 70, LIMITS, 0)).toBe(true);
  expect(stopsTurn(st, 70, LIMITS, 0)).toBe(false);
  expect(stopsTurn(st, 95, LIMITS, 3)).toBe(true);
  expect(stopsTurn(st, 95, LIMITS, 4)).toBe(false);
});

test("a turn is held at most five times in a row while a headless compaction is queued", () => {
  const st = { ...freshStopState(), isHeadless: true, queued: true };

  expect(Array.from({ length: 6 }, () => holdsTurn(st))).toEqual([true, true, true, true, true, false]);
  expect(st.owesFollowUp).toBe(true);
});

test("an interactive turn is not held while a compaction is queued", () => {
  const st = { ...freshStopState(), queued: true };

  expect(holdsTurn(st)).toBe(false);
  expect(st.owesFollowUp).toBe(false);
});
