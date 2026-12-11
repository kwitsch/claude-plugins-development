import { describe, expect, it } from "vitest";
import { notice, NOTICE, NOTICE_MAX, PUSH_MAX, pushDelivered } from "./notices.ts";

describe("notice", () => {
  const PREFIXES = Object.values(NOTICE);

  it("PUSH_MAX is 200 and the longest prefix plus NOTICE_MAX plus … fills it exactly", () => {
    expect(PUSH_MAX).toBe(200);
    expect(Math.max(...PREFIXES.map((p) => p.length)) + NOTICE_MAX + 1).toBe(PUSH_MAX);
  });

  it.each(PREFIXES)("%s: a body of NOTICE_MAX code points stays whole", (prefix) => {
    expect(notice(prefix, "x".repeat(NOTICE_MAX))).toBe(prefix + "x".repeat(NOTICE_MAX));
  });

  it.each(PREFIXES)("%s: a body one code point over NOTICE_MAX is cut, at most PUSH_MAX long", (prefix) => {
    const text = notice(prefix, "x".repeat(NOTICE_MAX + 1));

    expect(text).toBe(`${prefix}${"x".repeat(NOTICE_MAX)}…`);
    expect(text.length <= PUSH_MAX).toBe(true);
  });

  it.each(PREFIXES)("%s: a body of astral characters is cut to PUSH_MAX UTF-16 units without a lone surrogate", (prefix) => {
    const text = notice(prefix, "😀".repeat(NOTICE_MAX));

    expect(text.length <= PUSH_MAX).toBe(true);
    expect(text.length > PUSH_MAX - 2).toBe(true);
    expect(text.endsWith("😀…")).toBe(true);
  });
});

describe("pushDelivered", () => {
  const rows: Array<[string, unknown, boolean]> = [
    ["a sent push", { result: { message: "m", pushSent: true }, text: "" }, true],
    ["sent locally only", { result: { message: "m", pushSent: false, localSent: true } }, true],
    ["sent locally with a disabledReason for the push", { result: { message: "m", pushSent: false, localSent: true, disabledReason: "config_off" } }, true],
    ["a result without send flags", { result: { message: "m" } }, true],
    ["a hook's text result", { result: "ok" }, true],
    ["disabledReason user_present", { result: { message: "m", disabledReason: "user_present" } }, false],
    ["disabledReason no_transport", { result: { message: "m", pushSent: false, disabledReason: "no_transport" } }, false],
    ["pushSent and localSent both false", { result: { message: "m", pushSent: false, localSent: false } }, false],
    ["a deny", { deny: "No such tool" }, false],
    ["a tool error", { result: "boom", isError: true }, false],
    ["no answer", undefined, false],
  ];

  it.each(rows)("%s → %s", (_name, answer, want) => {
    expect(pushDelivered(answer)).toBe(want);
  });
});

describe("the notice texts", () => {
  it("are pinned", () => {
    expect(NOTICE).toEqual({ turnDone: "Claude finished the turn: ", stopped: "Claude stopped before the task was done: ", taskDone: "Headless task finished: ", unconfirmed: "Headless run ended, not confirmed done: ", openQuestion: "Claude is waiting for your answer: ", headlessStuck: "Headless run stopped at an open question: " });
  });
});
