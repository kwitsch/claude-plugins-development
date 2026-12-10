import { describe, expect, it } from "vitest";
import { ASK_DENY, cut, ESCALATE_ASK, ESCALATE_HEADLESS, findQuestions, HEADLESS_ON_LINE, HEADLESS_STUCK_NOTICE, lastParagraph, MAX_FOLLOW_UPS, nextStep, notice, NOTICE_MAX, OPEN_QUESTION_NOTICE, PANE_DESCRIPTION, PUSH_MAX, pushDelivered, SKILL_REF, stripNonProse, TASK_DONE_NOTICE, TURN_DONE_NOTICE } from "./turn-end.ts";
import type { Step, TurnEnd } from "./turn-end.ts";

const FIND_ROWS: Array<{ name: string; answer: string; want: string }> = [
  { name: "trailing ? → found", answer: "I can do it two ways.\n\nWhich one do you want?", want: "Which one do you want?" },
  { name: "question in an earlier paragraph → found", answer: "Should I use A or B?\n\nI will wait for your answer.", want: "Should I use A or B?" },
  { name: "question mid-paragraph → found", answer: "Should I use A? I would pick A.", want: "Should I use A? I would pick A." },
  { name: "two question paragraphs → both, joined with ' / '", answer: "Use A?\n\nSome text.\n\nOr B?", want: "Use A? / Or B?" },
  { name: "? only in a ``` fence → not found", answer: "Done.\n\n```\nwhy?\n```", want: "" },
  { name: "? only in a ~~~ fence → not found", answer: "Done.\n\n~~~\nwhy?\n~~~", want: "" },
  { name: "? only in a fence nested under a list item → not found", answer: "Done.\n\n- item\n\n    ```\n    x = a ? b : c\n    ```", want: "" },
  { name: "? only in an unclosed fence → not found", answer: "Done.\n\n```\nwhy?\nstill code?", want: "" },
  { name: "? only in inline code → not found", answer: "Run `ls -la?` now.", want: "" },
  { name: "? only in a > quote → not found", answer: "You wrote:\n> Is this right?\nIt is.", want: "" },
  { name: "? only in a URL query → not found", answer: "See https://x.dev/a?b=1 for details.", want: "" },
  { name: "a markdown link followed by ? → found", answer: "Should I follow [the guide](https://x.dev/a)?", want: "Should I follow [the guide]( )?" },
  { name: "a bare URL followed by ? → found", answer: "Did you read https://x.dev/a?", want: "Did you read ?" },
  { name: "a bare URL with a query, then ? → found", answer: "Did you read https://x.dev/a?b=1?", want: "Did you read ?" },
  { name: "** bold question → found", answer: "**Which approach do you prefer?**", want: "**Which approach do you prefer?**" },
  { name: "_ italic question → found", answer: "_Proceed?_", want: "_Proceed?_" },
  { name: "? before a closing bracket (why?) → not found", answer: "It is fine (why?) really.", want: "" },
  { name: "? before a closing quote \"why?\" mid-sentence → not found", answer: "He asked \"why?\" and left.", want: "" },
  { name: "? only in an autolink → not found", answer: "See <https://x.dev/a?b=1> now.", want: "" },
  { name: "? only in code/URL/quote → not found", answer: "```\nx?\n```\n\nSee https://x.dev/?q\n\n> ok?", want: "" },
  { name: "a?b → not found", answer: "The pattern a?b matches b.", want: "" },
  { name: "?) → not found", answer: "It works (really?) fine.", want: "" },
  { name: "no ? → not found", answer: "All done.", want: "" },
  { name: "whitespace collapsed in the result", answer: "Should   I\nuse   A?", want: "Should I use A?" },
];

describe("findQuestions", () => {
  it.each(FIND_ROWS)("$name", (row) => {
    expect(findQuestions(row.answer)).toBe(row.want);
  });
});

describe("stripNonProse", () => {
  it("replaces inline code and URLs by a space so the words around them stay apart", () => {
    expect(stripNonProse("a`x`b see https://x.dev/q?1 end")).toBe("a b see   end");
  });

  it("replaces every line of a fence and every quote line by a space", () => {
    expect(stripNonProse("one\n```js\ncode?\n```\n> quoted?\ntwo")).toBe("one\n \n \n \n \ntwo");
  });
});

describe("lastParagraph", () => {
  const rows: Array<[string, string, string]> = [
    ["the last paragraph, whitespace collapsed", "First.\n\nSecond   line\nhere.", "Second line here."],
    ["skips a trailing fenced block", "Text.\n\n```\ncode\n```", "Text."],
    ["empty answer → empty", "", ""],
  ];

  it.each(rows)("%s", (_name, answer, want) => {
    expect(lastParagraph(answer)).toBe(want);
  });
});

describe("cut", () => {
  const rows: Array<[string, string, number, string]> = [
    ["max-1 code points → unchanged", "abcd", 5, "abcd"],
    ["max code points → unchanged", "abcde", 5, "abcde"],
    ["max+1 code points → cut with …", "abcdef", 5, "abcde…"],
    ["counts code points, not UTF-16 units", "abc😀", 4, "abc😀"],
    ["keeps a surrogate pair whole at the cut", "abcd😀x", 5, "abcd😀…"],
    ["drops a lone surrogate at the cut", "abcd\uD83Dxy", 5, "abcd…"],
  ];

  it.each(rows)("%s", (_name, text, max, want) => {
    expect(cut(text, max)).toBe(want);
  });
});

describe("notice", () => {
  const PREFIXES = [TURN_DONE_NOTICE, TASK_DONE_NOTICE, OPEN_QUESTION_NOTICE, HEADLESS_STUCK_NOTICE];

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

describe("nextStep", () => {
  const base: TurnEnd = { reason: "answer", answer: "All done.", headless: false, switchedOn: false, followUps: 0, lastEscalated: undefined };
  const Q = "Use A or B?";
  const NEW_Q = "Question 7: C or D?";
  const LONG = "x".repeat(NOTICE_MAX + 40);

  const rows: Array<{ name: string; input: Partial<TurnEnd>; want: Step }> = [
    { name: "aborted → none", input: { reason: "aborted", answer: Q }, want: { kind: "none" } },
    { name: "error → notify with the reason", input: { reason: "error" }, want: { kind: "notify", text: "Turn ended: error." } },
    { name: "refusal → notify with the reason", input: { reason: "refusal" }, want: { kind: "notify", text: "Turn ended: refusal." } },
    { name: "no question, headless OFF → turn done notice", input: {}, want: { kind: "notify", text: `${TURN_DONE_NOTICE}All done.` } },
    { name: "no question, headless ON → task done notice", input: { headless: true }, want: { kind: "notify", text: `${TASK_DONE_NOTICE}All done.` } },
    { name: "no question in the turn that switched headless ON → none", input: { headless: true, switchedOn: true }, want: { kind: "none" } },
    { name: "a question in the turn that switched headless ON → escalate", input: { answer: Q, headless: true, switchedOn: true }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: Q } },
    { name: "error in the turn that switched headless ON → notify with the reason", input: { reason: "error", headless: true, switchedOn: true }, want: { kind: "notify", text: "Turn ended: error." } },
    { name: "no question, a long last paragraph is cut to NOTICE_MAX", input: { answer: LONG }, want: { kind: "notify", text: `${TURN_DONE_NOTICE}${"x".repeat(NOTICE_MAX)}…` } },
    { name: "question at the end, headless OFF → escalate with ESCALATE_ASK", input: { answer: `I can do it.\n\n${Q}` }, want: { kind: "escalate", text: ESCALATE_ASK, question: Q } },
    { name: "question at the end, headless ON → escalate with ESCALATE_HEADLESS", input: { answer: `I can do it.\n\n${Q}`, headless: true }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: Q } },
    { name: "question only in an earlier paragraph, headless OFF → escalate", input: { answer: `${Q}\n\nI will wait.` }, want: { kind: "escalate", text: ESCALATE_ASK, question: Q } },
    { name: "question only in an earlier paragraph, headless ON → escalate", input: { answer: `${Q}\n\nI will wait.`, headless: true }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: Q } },
    { name: "repeat guard: same question as lastEscalated after 1 follow-up, headless OFF → open question notice", input: { answer: Q, followUps: 1, lastEscalated: Q }, want: { kind: "notify", text: `${OPEN_QUESTION_NOTICE}${Q}` } },
    { name: "repeat guard: same question as lastEscalated after 1 follow-up, headless ON → headless stuck notice", input: { answer: Q, followUps: 1, lastEscalated: Q, headless: true }, want: { kind: "notify", text: `${HEADLESS_STUCK_NOTICE}${Q}` } },
    { name: "headless ON, followUps 5, new question → escalate", input: { answer: NEW_Q, headless: true, followUps: 5, lastEscalated: Q }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: NEW_Q } },
    { name: "headless ON, followUps 6, new question → escalate", input: { answer: NEW_Q, headless: true, followUps: 6, lastEscalated: Q }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: NEW_Q } },
    { name: "runaway guard, headless OFF: one below MAX_FOLLOW_UPS → escalate", input: { answer: NEW_Q, followUps: MAX_FOLLOW_UPS - 1, lastEscalated: Q }, want: { kind: "escalate", text: ESCALATE_ASK, question: NEW_Q } },
    { name: "runaway guard, headless OFF: at MAX_FOLLOW_UPS → open question notice", input: { answer: NEW_Q, followUps: MAX_FOLLOW_UPS, lastEscalated: Q }, want: { kind: "notify", text: `${OPEN_QUESTION_NOTICE}${NEW_Q}` } },
    { name: "runaway guard, headless ON: one below MAX_FOLLOW_UPS → escalate", input: { answer: NEW_Q, headless: true, followUps: MAX_FOLLOW_UPS - 1, lastEscalated: Q }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: NEW_Q } },
    { name: "runaway guard, headless ON: at MAX_FOLLOW_UPS → headless stuck notice", input: { answer: NEW_Q, headless: true, followUps: MAX_FOLLOW_UPS, lastEscalated: Q }, want: { kind: "notify", text: `${HEADLESS_STUCK_NOTICE}${NEW_Q}` } },
  ];

  it.each(rows)("$name", (row) => {
    expect(nextStep({ ...base, ...row.input })).toEqual(row.want);
  });

  it("MAX_FOLLOW_UPS is 50", () => {
    expect(MAX_FOLLOW_UPS).toBe(50);
  });
});

describe("PANE_DESCRIPTION", () => {
  it("names SKILL_REF", () => {
    expect(PANE_DESCRIPTION).toContain(`decide's ${SKILL_REF} skill`);
  });
});

describe("model-facing texts point at SKILL_REF and exclude taskflow:decide", () => {
  const forbidden = ["the", "decide", "skill"].join(" ");

  const rows: Array<[string, string, string]> = [
    ["ESCALATE_ASK", ESCALATE_ASK, "not taskflow:decide"],
    ["ESCALATE_HEADLESS", ESCALATE_HEADLESS, "not taskflow:decide"],
    ["ASK_DENY", ASK_DENY, "do not run taskflow:decide"],
    ["HEADLESS_ON_LINE", HEADLESS_ON_LINE, "not taskflow:decide"],
  ];

  it.each(rows)("%s names SKILL_REF and the decide plugin, excludes taskflow:decide and holds no question mark", (_name, text, exclusion) => {
    expect(text).toContain(`the ${SKILL_REF} skill of the decide plugin`);
    expect(text).toContain(exclusion);
    expect(text.includes(forbidden)).toBe(false);
    expect(text.includes("?")).toBe(false);
    expect(findQuestions(text)).toBe("");
  });
});
