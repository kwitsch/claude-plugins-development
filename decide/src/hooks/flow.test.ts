import { describe, expect, it } from "vitest";
import { INCIDENT } from "../../claude-tests/incident.ts";
import { nextAction } from "./flow.ts";
import type { TurnEnd } from "./flow.ts";
import { CONTINUE_PROMPT } from "./questions.ts";
import { HEADLESS_STUCK_NOTICE, MAX_FOLLOW_UPS, OPEN_QUESTION_NOTICE, STOPPED_NOTICE, TASK_DONE_NOTICE, TURN_DONE_NOTICE, UNCONFIRMED_NOTICE } from "./turn-end.ts";
import type { Verdict } from "./verdict.ts";

const OPEN = "**Open decision for you:** keep A or drop it. Which way to go:";
const open: Verdict = { state: "open_decision", excerpt: OPEN, source: "jev" };
const IDENTITY = "**Open decision for you:** keep A or drop it. Which way to go:";
const done: Verdict = { state: "done", excerpt: "", source: "jev" };
const early: Verdict = { state: "stopped_early", excerpt: "", source: "jev" };
const blocked: Verdict = { state: "blocked", excerpt: "", source: "jev" };
const EARLY = "Migrated 5 of 12.\n\nI stopped here.";

const base = (over: Partial<TurnEnd>): TurnEnd => ({ reason: "answer", answer: "All done.", verdict: done, headless: false, switchedOn: false, followUps: 0, handled: [], ...over });

describe("nextAction", () => {
  it.each([
    { name: "aborted: nothing", input: base({ reason: "aborted" }), want: { kind: "none" } },
    { name: "error: notify only, also headless on", input: base({ reason: "error", verdict: undefined, headless: true }), want: { kind: "notify", text: "Turn ended: error." } },
    { name: "refusal: notify only", input: base({ reason: "refusal", verdict: undefined }), want: { kind: "notify", text: "Turn ended: refusal." } },
    { name: "off, done: turn-done notice with the last paragraph", input: base({}), want: { kind: "notify", text: `${TURN_DONE_NOTICE}All done.` } },
    { name: "off, info: turn-done notice", input: base({ verdict: { state: "info", excerpt: "", source: "jev" } }), want: { kind: "notify", text: `${TURN_DONE_NOTICE}All done.` } },
    { name: "on, done by jev: one finish notice", input: base({ headless: true }), want: { kind: "notify", text: `${TASK_DONE_NOTICE}All done.` } },
    { name: "on, done by the fallback: not-confirmed notice", input: base({ headless: true, verdict: { state: "done", excerpt: "", source: "fallback" } }), want: { kind: "notify", text: `${UNCONFIRMED_NOTICE}All done.` } },
    { name: "on, the switch-on turn, done: nothing", input: base({ headless: true, switchedOn: true }), want: { kind: "none" } },
    { name: "on, the switch-on turn, early stop: nothing", input: base({ headless: true, switchedOn: true, verdict: early }), want: { kind: "none" } },
    { name: "off, open decision: ask", input: base({ answer: INCIDENT, verdict: open }), want: { kind: "ask", identity: IDENTITY, excerpt: OPEN } },
    { name: "on, open decision: decide", input: base({ answer: INCIDENT, verdict: open, headless: true }), want: { kind: "decide", identity: IDENTITY, excerpt: OPEN } },
    { name: "on, the switch-on turn, open decision: decide", input: base({ answer: INCIDENT, verdict: open, headless: true, switchedOn: true }), want: { kind: "decide", identity: IDENTITY, excerpt: OPEN } },
    { name: "off, early stop: stopped notice", input: base({ answer: EARLY, verdict: early }), want: { kind: "notify", text: `${STOPPED_NOTICE}I stopped here.` } },
    { name: "off, blocked: stopped notice", input: base({ answer: EARLY, verdict: blocked }), want: { kind: "notify", text: `${STOPPED_NOTICE}I stopped here.` } },
    { name: "on, early stop: continue prompt", input: base({ answer: EARLY, verdict: early, headless: true }), want: { kind: "submit", text: CONTINUE_PROMPT, identity: "Migrated 5 of 12. / I stopped here." } },
    { name: "on, blocked: continue prompt", input: base({ answer: EARLY, verdict: blocked, headless: true }), want: { kind: "submit", text: CONTINUE_PROMPT, identity: "Migrated 5 of 12. / I stopped here." } },
  ])("$name", ({ input, want }) => {
    expect(nextAction(input)).toEqual(want);
  });
});

describe("guards", () => {
  it("repeat guard: an open point already handled since the last user turn stops with a notice (off and on)", () => {
    expect(nextAction(base({ verdict: open, handled: ["other", IDENTITY] }))).toEqual({ kind: "notify", text: `${OPEN_QUESTION_NOTICE}${IDENTITY}` });
    expect(nextAction(base({ verdict: open, headless: true, handled: [IDENTITY, "other"] }))).toEqual({ kind: "notify", text: `${HEADLESS_STUCK_NOTICE}${IDENTITY}` });
  });

  it("repeat guard: the same early stop again stops a headless run with a notice", () => {
    expect(nextAction(base({ answer: EARLY, verdict: early, headless: true, handled: ["Migrated 5 of 12. / I stopped here."] }))).toEqual({ kind: "notify", text: `${HEADLESS_STUCK_NOTICE}I stopped here.` });
  });

  it(`runaway guard: ${MAX_FOLLOW_UPS - 1} own prompts still decide, ${MAX_FOLLOW_UPS} stop`, () => {
    expect(nextAction(base({ verdict: open, headless: true, followUps: MAX_FOLLOW_UPS - 1 })).kind).toBe("decide");
    expect(nextAction(base({ verdict: open, headless: true, followUps: MAX_FOLLOW_UPS })).kind).toBe("notify");
    expect(nextAction(base({ answer: EARLY, verdict: early, headless: true, followUps: MAX_FOLLOW_UPS - 1 })).kind).toBe("submit");
    expect(nextAction(base({ answer: EARLY, verdict: early, headless: true, followUps: MAX_FOLLOW_UPS })).kind).toBe("notify");
  });

  it("MAX_FOLLOW_UPS is 50", () => {
    expect(MAX_FOLLOW_UPS).toBe(50);
  });
});
