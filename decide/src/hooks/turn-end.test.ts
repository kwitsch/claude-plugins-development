import { describe, expect, it } from "vitest";
import { INCIDENT } from "../../claude-tests/incident.ts";
import { ASK_DENY, cut, ESCALATE_ASK, ESCALATE_HEADLESS, findDecisions, findOpen, findQuestions, hasMarker, HEADLESS_ON_LINE, HEADLESS_STUCK_NOTICE, lastParagraph, MAX_FOLLOW_UPS, nextStep, notice, NOTICE_MAX, OPEN_QUESTION_NOTICE, PANE_DESCRIPTION, PUSH_MAX, pushDelivered, SKILL_REF, stripNonProse, TASK_COMPLETE, TASK_DONE_NOTICE, TURN_DONE_NOTICE, VERIFY_HEADLESS } from "./turn-end.ts";
import type { Step, TurnEnd } from "./turn-end.ts";

const INCIDENT_OPEN = "**Open decision for you:** the server must ship the skills, but 2.1.341 does not list them. Which way to go:";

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

const DECISION_ROWS: Array<{ name: string; answer: string; hit: boolean }> = [
  { name: "**Open decision for you:** … Which way to go:", answer: "**Open decision for you:** A or B. Which way to go:", hit: true },
  { name: "Which way to go: alone", answer: "Two ways exist. Which way to go:", hit: true },
  { name: "Decision needed:", answer: "Decision needed: keep the server or drop it.", hit: true },
  { name: "a decision is required", answer: "A decision is required before Task 9.", hit: true },
  { name: "decisions pending", answer: "Two decisions pending, listed below.", hit: true },
  { name: "needs your input", answer: "This needs your input before I go on.", hit: true },
  { name: "requires your approval", answer: "The migration requires your approval.", hit: true },
  { name: "awaiting your decision", answer: "Awaiting your decision.", hit: true },
  { name: "I will wait for your go-ahead", answer: "I will wait for your go-ahead.", hit: true },
  { name: "please choose", answer: "Please choose one of the options below.", hit: true },
  { name: "which option do you prefer, as a statement", answer: "Both work. Which option do you prefer: A or B.", hit: true },
  { name: "how should I proceed, as a statement", answer: "How should I proceed with Task 9.", hit: true },
  { name: "it's your call", answer: "Both are fine, it's your call.", hit: true },
  { name: "let me know which", answer: "Let me know which variant to keep.", hit: true },
  { name: "you need to decide", answer: "You need to decide between the two layouts.", hit: true },
  { name: "a plain report", answer: "All 12 tests pass and the PR is open.", hit: false },
  { name: "an ordinary closer: let me know if you want changes", answer: "Done. Let me know if you want changes.", hit: false },
  { name: "a negation: no decision needed", answer: "No decision needed, the plan covers it.", hit: false },
  { name: "a negation: there are no open decisions", answer: "There are no open decisions.", hit: false },
  { name: "Open decisions: none", answer: "Open decisions: none.", hit: false },
  { name: "a negation: no further decisions needed", answer: "All tasks are merged, no further decisions needed.", hit: false },
  { name: "a negation: no more open decisions", answer: "There are no more open decisions.", hit: false },
  { name: "a negation: without waiting for your approval", answer: "I merged it without waiting for your approval, as the plan allows.", hit: false },
  { name: "a negation: I did not wait for your answer", answer: "I did not wait for your answer and took option A.", hit: false },
  { name: "a negation: does not need your input", answer: "The fix is done; this does not need your input.", hit: false },
  { name: "a negation: doesn't require your confirmation", answer: "The release doesn't require your confirmation.", hit: false },
  { name: "a negation in the previous sentence does not hide the next one", answer: "I could not finish Task 8. Which way to go: A or B.", hit: true },
  { name: "a negation far before the phrase in the same sentence does not hide it", answer: "I did not finish Task 8 because of the server, so a decision is needed.", hit: true },
  { name: "the phrase in a fenced block", answer: "Done.\n\n```\nOpen decision for you: A or B\n```", hit: false },
  { name: "the phrase in inline code", answer: "The text `Decision needed` is a constant.", hit: false },
  { name: "the phrase in a > quote", answer: "You wrote:\n> Which way to go: A or B\nI took A.", hit: false },
  { name: "which option to, mid-sentence", answer: "The plan says which option to use for Task 2.", hit: false },
  { name: "your call sites", answer: "I updated your call sites in src.", hit: false },
  { name: "a failed step without a decision phrase", answer: "Task 8 failed, so I stopped here.", hit: false },
  { name: "the skill's no-question line", answer: "decide: no open question.", hit: false },
  { name: "the skill's decision line", answer: "Decided layout: A (decider: it keeps the server).", hit: false },
  { name: "the skill's no-decision line", answer: "decide: no headless decision: the agent failed", hit: false },
  { name: "a README-style limitation list", answer: "- Headless mode handles questions only: permission dialogs, plan approvals and other prompts of Claude Code still ask you.\n- The headless mode does not survive `/clear` or a new conversation.", hit: false },
];

describe("findDecisions", () => {
  it.each(DECISION_ROWS)("$name → $hit", (row) => {
    expect(findDecisions(row.answer) !== "").toBe(row.hit);
  });

  it("returns the matching paragraphs whitespace-collapsed and joined with ' / '", () => {
    expect(findDecisions("Decision needed:\nA or B.\n\nSome text.\n\nPlease pick one.")).toBe("Decision needed: A or B. / Please pick one.");
  });
});

describe("findOpen", () => {
  it("keeps question and decision paragraphs in answer order", () => {
    expect(findOpen("Please pick one.\n\nSome text.\n\nUse A?")).toBe("Please pick one. / Use A?");
  });

  it("the incident's final message → its Open decision paragraph, while findQuestions finds nothing", () => {
    expect(INCIDENT.includes("?")).toBe(false);
    expect(findQuestions(INCIDENT)).toBe("");
    expect(findOpen(INCIDENT)).toBe(INCIDENT_OPEN);
  });
});

const MARKER_ROWS: Array<{ name: string; answer: string; want: boolean }> = [
  { name: "the marker as the last line", answer: `Done, PR #1 is open.\n\n${TASK_COMPLETE}`, want: true },
  { name: "the marker in backticks", answer: `Done.\n\`${TASK_COMPLETE}\``, want: true },
  { name: "the marker in bold with a period", answer: `Done.\n**${TASK_COMPLETE}.**`, want: true },
  { name: "the marker in another case", answer: `Done.\n${TASK_COMPLETE.toUpperCase()}`, want: true },
  { name: "the marker mid-answer", answer: `${TASK_COMPLETE}\n\nPR #1 is open.`, want: true },
  { name: "a sentence that mentions the marker", answer: `I will print \`${TASK_COMPLETE}\` once the task is done.`, want: false },
  { name: "the echoed HEADLESS_ON_LINE", answer: HEADLESS_ON_LINE, want: false },
  { name: "the marker inside a fenced block", answer: `Example:\n\n\`\`\`\n${TASK_COMPLETE}\n\`\`\``, want: false },
  { name: "the marker in a > quote", answer: `You said:\n> ${TASK_COMPLETE}`, want: false },
  { name: "no marker", answer: "All done.", want: false },
];

describe("hasMarker", () => {
  it.each(MARKER_ROWS)("$name → $want", (row) => {
    expect(hasMarker(row.answer)).toBe(row.want);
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
  const base: TurnEnd = { reason: "answer", answer: "All done.", headless: false, switchedOn: false, followUps: 0, escalated: [] };
  const Q = "Use A or B?";
  const NEW_Q = "Question 7: C or D?";
  const LONG = "x".repeat(NOTICE_MAX + 40);
  const STOP = "Task 8 failed, so I stopped here.";
  const DONE = `PR #1 is open.\n\n${TASK_COMPLETE}`;

  const rows: Array<{ name: string; input: Partial<TurnEnd>; want: Step }> = [
    { name: "aborted → none", input: { reason: "aborted", answer: Q }, want: { kind: "none" } },
    { name: "error → notify with the reason", input: { reason: "error" }, want: { kind: "notify", text: "Turn ended: error." } },
    { name: "refusal → notify with the reason", input: { reason: "refusal" }, want: { kind: "notify", text: "Turn ended: refusal." } },
    { name: "no question, headless OFF → turn done notice", input: {}, want: { kind: "notify", text: `${TURN_DONE_NOTICE}All done.` } },
    { name: "no question, headless ON, no marker → verification follow-up, no finish notice", input: { headless: true }, want: { kind: "escalate", text: VERIFY_HEADLESS, question: "All done." } },
    { name: "an early stop without a decision phrase, headless ON → verification follow-up", input: { answer: STOP, headless: true }, want: { kind: "escalate", text: VERIFY_HEADLESS, question: STOP } },
    { name: "an early stop without a decision phrase, headless OFF → turn done notice", input: { answer: STOP }, want: { kind: "notify", text: `${TURN_DONE_NOTICE}${STOP}` } },
    { name: "headless ON, the marker → task done notice with the paragraph before the marker", input: { answer: DONE, headless: true }, want: { kind: "notify", text: `${TASK_DONE_NOTICE}PR #1 is open.` } },
    { name: "headless ON, the marker wins over a stray ?", input: { answer: `Why did it fail? A typo.\n\n${DONE}`, headless: true }, want: { kind: "notify", text: `${TASK_DONE_NOTICE}PR #1 is open.` } },
    { name: "headless ON, a decision phrase beats the marker → escalate", input: { answer: `Decision needed: A or B.\n\n${DONE}`, headless: true }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: "Decision needed: A or B." } },
    { name: "headless ON, a decision phrase beside the marker repeated → headless stuck notice", input: { answer: `Decision needed: A or B.\n\n${DONE}`, headless: true, followUps: 1, escalated: ["Decision needed: A or B."] }, want: { kind: "notify", text: `${HEADLESS_STUCK_NOTICE}Decision needed: A or B.` } },
    { name: "headless OFF ignores the marker → turn done notice", input: { answer: DONE }, want: { kind: "notify", text: `${TURN_DONE_NOTICE}${TASK_COMPLETE}` } },
    { name: "headless ON, the marker beside a negated phrase → task done notice", input: { answer: `Merged without waiting for your approval, no further decisions needed.\n\n${DONE}`, headless: true }, want: { kind: "notify", text: `${TASK_DONE_NOTICE}PR #1 is open.` } },
    { name: "verification repeat guard: the same answer again after the follow-up → headless stuck notice", input: { headless: true, followUps: 1, escalated: ["All done."] }, want: { kind: "notify", text: `${HEADLESS_STUCK_NOTICE}All done.` } },
    { name: "verification repeat guard: an answer alternating with another one (A, B, A) → headless stuck notice", input: { headless: true, followUps: 2, escalated: ["All done.", "Still blocked."] }, want: { kind: "notify", text: `${HEADLESS_STUCK_NOTICE}All done.` } },
    { name: "repeat guard: a question escalated two follow-ups ago (A, B, A), headless OFF → open question notice", input: { answer: Q, followUps: 2, escalated: [Q, NEW_Q] }, want: { kind: "notify", text: `${OPEN_QUESTION_NOTICE}${Q}` } },
    { name: "verification runaway guard: one below MAX_FOLLOW_UPS → verification follow-up", input: { headless: true, followUps: MAX_FOLLOW_UPS - 1, escalated: [Q] }, want: { kind: "escalate", text: VERIFY_HEADLESS, question: "All done." } },
    { name: "verification runaway guard: at MAX_FOLLOW_UPS → headless stuck notice", input: { headless: true, followUps: MAX_FOLLOW_UPS, escalated: [Q] }, want: { kind: "notify", text: `${HEADLESS_STUCK_NOTICE}All done.` } },
    { name: "the incident, headless OFF → escalate with ESCALATE_ASK", input: { answer: INCIDENT }, want: { kind: "escalate", text: ESCALATE_ASK, question: INCIDENT_OPEN } },
    { name: "the incident, headless ON → escalate with ESCALATE_HEADLESS", input: { answer: INCIDENT, headless: true }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: INCIDENT_OPEN } },
    { name: "the incident in the turn that switched headless ON → escalate", input: { answer: INCIDENT, headless: true, switchedOn: true }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: INCIDENT_OPEN } },
    { name: "no question in the turn that switched headless ON → none", input: { headless: true, switchedOn: true }, want: { kind: "none" } },
    { name: "the marker in the turn that switched headless ON → none", input: { answer: DONE, headless: true, switchedOn: true }, want: { kind: "none" } },
    { name: "a question in the turn that switched headless ON → escalate", input: { answer: Q, headless: true, switchedOn: true }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: Q } },
    { name: "error in the turn that switched headless ON → notify with the reason", input: { reason: "error", headless: true, switchedOn: true }, want: { kind: "notify", text: "Turn ended: error." } },
    { name: "no question, a long last paragraph is cut to NOTICE_MAX", input: { answer: LONG }, want: { kind: "notify", text: `${TURN_DONE_NOTICE}${"x".repeat(NOTICE_MAX)}…` } },
    { name: "question at the end, headless OFF → escalate with ESCALATE_ASK", input: { answer: `I can do it.\n\n${Q}` }, want: { kind: "escalate", text: ESCALATE_ASK, question: Q } },
    { name: "question at the end, headless ON → escalate with ESCALATE_HEADLESS", input: { answer: `I can do it.\n\n${Q}`, headless: true }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: Q } },
    { name: "question only in an earlier paragraph, headless OFF → escalate", input: { answer: `${Q}\n\nI will wait.` }, want: { kind: "escalate", text: ESCALATE_ASK, question: Q } },
    { name: "question only in an earlier paragraph, headless ON → escalate", input: { answer: `${Q}\n\nI will wait.`, headless: true }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: Q } },
    { name: "repeat guard: same question as an escalated one after 1 follow-up, headless OFF → open question notice", input: { answer: Q, followUps: 1, escalated: [Q] }, want: { kind: "notify", text: `${OPEN_QUESTION_NOTICE}${Q}` } },
    { name: "repeat guard: same question as an escalated one after 1 follow-up, headless ON → headless stuck notice", input: { answer: Q, followUps: 1, escalated: [Q], headless: true }, want: { kind: "notify", text: `${HEADLESS_STUCK_NOTICE}${Q}` } },
    { name: "headless ON, followUps 5, new question → escalate", input: { answer: NEW_Q, headless: true, followUps: 5, escalated: [Q] }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: NEW_Q } },
    { name: "headless ON, followUps 6, new question → escalate", input: { answer: NEW_Q, headless: true, followUps: 6, escalated: [Q] }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: NEW_Q } },
    { name: "runaway guard, headless OFF: one below MAX_FOLLOW_UPS → escalate", input: { answer: NEW_Q, followUps: MAX_FOLLOW_UPS - 1, escalated: [Q] }, want: { kind: "escalate", text: ESCALATE_ASK, question: NEW_Q } },
    { name: "runaway guard, headless OFF: at MAX_FOLLOW_UPS → open question notice", input: { answer: NEW_Q, followUps: MAX_FOLLOW_UPS, escalated: [Q] }, want: { kind: "notify", text: `${OPEN_QUESTION_NOTICE}${NEW_Q}` } },
    { name: "runaway guard, headless ON: one below MAX_FOLLOW_UPS → escalate", input: { answer: NEW_Q, headless: true, followUps: MAX_FOLLOW_UPS - 1, escalated: [Q] }, want: { kind: "escalate", text: ESCALATE_HEADLESS, question: NEW_Q } },
    { name: "runaway guard, headless ON: at MAX_FOLLOW_UPS → headless stuck notice", input: { answer: NEW_Q, headless: true, followUps: MAX_FOLLOW_UPS, escalated: [Q] }, want: { kind: "notify", text: `${HEADLESS_STUCK_NOTICE}${NEW_Q}` } },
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
    ["VERIFY_HEADLESS", VERIFY_HEADLESS, "not taskflow:decide"],
    ["ASK_DENY", ASK_DENY, "do not run taskflow:decide"],
    ["HEADLESS_ON_LINE", HEADLESS_ON_LINE, "not taskflow:decide"],
  ];

  it.each(rows)("%s names SKILL_REF and the decide plugin, excludes taskflow:decide, holds no question mark and no open-decision phrase", (_name, text, exclusion) => {
    expect(text).toContain(`the ${SKILL_REF} skill of the decide plugin`);
    expect(text).toContain(exclusion);
    expect(text.includes(forbidden)).toBe(false);
    expect(text.includes("?")).toBe(false);
    expect(findOpen(text)).toBe("");
    expect(hasMarker(text)).toBe(false);
  });

  const headlessRows: Array<[string, string]> = [
    ["ESCALATE_HEADLESS", ESCALATE_HEADLESS],
    ["VERIFY_HEADLESS", VERIFY_HEADLESS],
    ["ASK_DENY", ASK_DENY],
    ["HEADLESS_ON_LINE", HEADLESS_ON_LINE],
  ];

  it.each(headlessRows)("%s names the completion marker in backticks", (_name, text) => {
    expect(text).toContain(`\`${TASK_COMPLETE}\``);
  });

  it("HEADLESS_ON_LINE stays one line (the headless tool's second line)", () => {
    expect(HEADLESS_ON_LINE.includes("\n")).toBe(false);
  });

  it("TASK_COMPLETE is the literal the SKILL.md files name (test/assets.test.ts) and holds no open-decision phrase", () => {
    expect(TASK_COMPLETE).toBe("decide: task complete");
    expect(findOpen(TASK_COMPLETE)).toBe("");
  });
});
