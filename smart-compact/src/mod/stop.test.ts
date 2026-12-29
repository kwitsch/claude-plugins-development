import { expect, test } from "vitest";
import { freshStopState, stopsTurn } from "./stop.ts";

const LIMITS = { coldCache: 20, weakLimit: 60, hardLimit: 95 };

test("a stopped turn that goes on is stopped again five times at most", () => {
  const st = freshStopState();

  expect(Array.from({ length: 7 }, () => stopsTurn(st, 95, LIMITS))).toEqual([true, true, true, true, true, true, false]);
});

test("the weak limit does not stop a turn", () => {
  expect(stopsTurn(freshStopState(), 94, LIMITS)).toBe(false);
});
