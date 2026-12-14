import { describe, expect, it } from "vitest";
import { readReading, sharedLimits } from "./limits.js";
import type { LimitsIo, OwnReading, Reading, Window } from "./limits.js";

type Own = { current: OwnReading | undefined };

const five = (percentUsed: number, resetsAt?: string): Window => (resetsAt === undefined ? { kind: "five_hour", percentUsed } : { kind: "five_hour", percentUsed, resetsAt });

const seven = (percentUsed: number, resetsAt?: string): Window => (resetsAt === undefined ? { kind: "seven_day", percentUsed } : { kind: "seven_day", percentUsed, resetsAt });

const iso = (ms: number) => new Date(ms).toISOString();

const session = (): Own => ({ current: undefined });

function env(initial?: unknown) {
  const s = { store: initial, now: 1000, saves: [] as Array<Reading>, log: [] as Array<string>, failRead: false, failSave: false };

  const io: LimitsIo = {
    now: async () => s.now,
    readLimits: async () => {
      if (s.failRead) {
        throw new Error("boom");
      }

      return readReading(s.store);
    },
    saveLimits: async (reading) => {
      if (s.failSave) {
        throw new Error("boom");
      }

      s.saves.push(reading);

      s.store = reading;
    },
    debug: (text) => void s.log.push(text),
  };

  return { s, io };
}

describe("sharedLimits", () => {
  it("returns the own reading and publishes nothing on the first sighting", async () => {
    const { s, io } = env();
    const own = session();
    const usage = [five(10)];

    expect(await sharedLimits(own, io, usage)).toBe(usage);

    expect(s.saves).toEqual([]);
    expect(own.current).toEqual({ sig: JSON.stringify(usage), at: undefined });
  });

  it("stamps a later change of the own reading with now and publishes it once", async () => {
    const { s, io } = env();
    const own = session();

    await sharedLimits(own, io, [five(10)]);

    s.now = 2000;

    const changed = [five(20)];

    expect(await sharedLimits(own, io, changed)).toBe(changed);

    expect(s.saves).toEqual([{ at: 2000, rateLimits: [five(20)] }]);

    s.now = 3000;

    await sharedLimits(own, io, [five(20)]);

    expect(s.saves).toHaveLength(1);
  });

  it("shows a newer shared reading and never publishes it, so an idle session never writes", async () => {
    const { s, io } = env({ at: 5000, rateLimits: [five(50)] });
    const own = session();

    for (let i = 0; i < 3; i++) {
      s.now += 10_000;

      expect(await sharedLimits(own, io, [five(10)])).toEqual([five(50)]);
    }

    expect(s.saves).toEqual([]);
    expect(own.current?.at).toBeUndefined();
  });

  it("lets a stamped but older own reading lose to the shared one without writing", async () => {
    const { s, io } = env({ at: 5000, rateLimits: [five(50)] });
    const own: Own = { current: { sig: JSON.stringify([five(10)]), at: 1000 } };

    expect(await sharedLimits(own, io, [five(10)])).toEqual([five(50)]);

    expect(s.saves).toEqual([]);
  });

  it("publishes a newer own reading and lets two sessions converge on the newest one", async () => {
    const { s, io } = env();
    const a = session();
    const b = session();

    await sharedLimits(a, io, [five(10)]);

    await sharedLimits(b, io, [five(10)]);

    s.now = 2000;

    expect(await sharedLimits(a, io, [five(30)])).toEqual([five(30)]);

    expect(s.saves).toEqual([{ at: 2000, rateLimits: [five(30)] }]);

    expect(await sharedLimits(b, io, [five(10)])).toEqual([five(30)]);

    expect(s.saves).toHaveLength(1);

    s.now = 3000;

    expect(await sharedLimits(b, io, [five(40)])).toEqual([five(40)]);

    expect(s.saves).toHaveLength(2);

    expect(await sharedLimits(a, io, [five(30)])).toEqual([five(40)]);

    expect(s.saves).toHaveLength(2);
  });

  it("lets the own reading win a tie and does not republish it", async () => {
    const { s, io } = env({ at: 2000, rateLimits: [five(99)] });
    const own: Own = { current: { sig: JSON.stringify([five(10)]), at: 2000 } };
    const usage = [five(10)];

    expect(await sharedLimits(own, io, usage)).toBe(usage);

    expect(s.saves).toEqual([]);
  });

  it("drops a closed shared window on both sides of the edge", async () => {
    const { s, io } = env({ at: 5000, rateLimits: [five(50, iso(1000)), seven(60, iso(1001))] });

    s.now = 1000;

    expect(await sharedLimits(session(), io, [five(1)])).toEqual([seven(60, iso(1001)), five(1)]);
  });

  it("keeps the own kinds the shared reading lacks", async () => {
    const { io } = env({ at: 5000, rateLimits: [five(50)] });

    expect(await sharedLimits(session(), io, [five(1), seven(62)])).toEqual([five(50), seven(62)]);
  });

  it("does not publish when every shared window is closed and the stamps are older", async () => {
    const { s, io } = env({ at: 200, rateLimits: [five(50, iso(1000))] });

    s.now = 2000;

    await sharedLimits({ current: { sig: JSON.stringify([five(1)]), at: 100 } }, io, [five(1)]);

    expect(s.saves).toEqual([]);
  });

  it("does not publish own windows that have closed", async () => {
    const { s, io } = env(undefined);

    s.now = 2000;

    await sharedLimits({ current: { sig: JSON.stringify([five(1, iso(1000))]), at: 1500 } }, io, [five(1, iso(1000))]);

    expect(s.saves).toEqual([]);
  });

  it("falls back to the own reading when every shared window is closed", async () => {
    const { s, io } = env({ at: 5000, rateLimits: [five(50, iso(1000))] });
    const usage = [five(1)];

    s.now = 1000;

    expect(await sharedLimits(session(), io, usage)).toBe(usage);
  });

  it("keeps shared windows whose resetsAt is missing or unparsable", async () => {
    const { io } = env({ at: 5000, rateLimits: [five(50, "not a date"), seven(60)] });

    expect(await sharedLimits(session(), io, [five(1)])).toEqual([five(50, "not a date"), seven(60)]);
  });

  it("publishes neither spend limits nor non-finite figures", async () => {
    const { s, io } = env();
    const own = session();
    const spend = { kind: "spend_limit", percentUsed: 50 };
    const nan = { kind: "seven_day", percentUsed: Number.NaN };

    await sharedLimits(own, io, [five(10), spend, nan]);

    s.now = 2000;

    await sharedLimits(own, io, [five(20), spend, nan]);

    expect(s.saves).toEqual([{ at: 2000, rateLimits: [five(20)] }]);
  });

  it("never publishes an empty own reading and passes the host value through", async () => {
    const { s, io } = env();
    const own: Own = { current: { sig: "x", at: undefined } };
    const usage = [{ kind: "spend_limit", percentUsed: 5 }];

    s.now = 2000;

    expect(await sharedLimits(own, io, usage)).toBe(usage);

    expect(own.current).toEqual({ sig: "[]", at: 2000 });
    expect(s.saves).toEqual([]);

    expect(await sharedLimits(session(), io, undefined)).toBeUndefined();
  });

  it("shows the own reading when reading the store rejects and logs it", async () => {
    const { s, io } = env({ at: 5000, rateLimits: [five(50)] });
    const usage = [five(10)];

    s.failRead = true;

    expect(await sharedLimits(session(), io, usage)).toBe(usage);

    expect(s.log).toEqual(["reading the shared limits failed: boom"]);
  });

  it("still returns the result when publishing rejects and logs it", async () => {
    const { s, io } = env();
    const own = session();

    await sharedLimits(own, io, [five(10)]);

    s.now = 2000;
    s.failSave = true;

    const changed = [five(20)];

    expect(await sharedLimits(own, io, changed)).toBe(changed);

    expect(s.log).toEqual(["publishing the limits failed: boom"]);
  });
});

describe("readReading", () => {
  const entries = [{ kind: "five_hour", percentUsed: 12, resetsAt: "2026-01-01T00:00:00Z" }, { kind: "seven_day", percentUsed: 3 }];

  it.each([
    ["a string", "x"],
    ["null", null],
    ["an array", []],
    ["a missing at", { rateLimits: entries }],
    ["a NaN at", { at: Number.NaN, rateLimits: entries }],
    ["a string at", { at: "5", rateLimits: entries }],
    ["a non-array rateLimits", { at: 5, rateLimits: "x" }],
    ["an unknown kind only", { at: 5, rateLimits: [{ kind: "spend_limit", percentUsed: 1 }] }],
    ["a string percentUsed only", { at: 5, rateLimits: [{ kind: "five_hour", percentUsed: "12" }] }],
    ["an infinite percentUsed only", { at: 5, rateLimits: [{ kind: "five_hour", percentUsed: Number.POSITIVE_INFINITY }] }],
    ["a numeric resetsAt only", { at: 5, rateLimits: [{ kind: "five_hour", percentUsed: 1, resetsAt: 7 }] }],
    ["an empty list", { at: 5, rateLimits: [] }],
  ])("rejects %s", (_name, value) => {
    expect(readReading(value)).toBeUndefined();
  });

  it("accepts a well-formed reading", () => {
    expect(readReading({ at: 5, rateLimits: entries })).toEqual({ at: 5, rateLimits: [five(12, "2026-01-01T00:00:00Z"), seven(3)] });
  });

  it("keeps the first entry of a duplicate kind and skips invalid entries", () => {
    expect(readReading({ at: 5, rateLimits: ["junk", { kind: "five_hour", percentUsed: 1 }, { kind: "five_hour", percentUsed: 2 }, { kind: "x", percentUsed: 3 }] })).toEqual({ at: 5, rateLimits: [five(1)] });
  });
});
