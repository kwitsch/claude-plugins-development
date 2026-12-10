import { describe, expect, it } from "vitest";
import { INCIDENT } from "../../claude-tests/incident.ts";
import { ANSWERS_HEAD, ANSWERS_TAIL, CONTINUE_PROMPT, DECISIONS_HEAD, DECISIONS_TAIL } from "./questions.ts";
import { ASK_DENY, cut, findQuestions, HEADLESS_ON_LINE, HEADLESS_STUCK_NOTICE, lastParagraph, notice, NOTICE_MAX, OPEN_QUESTION_NOTICE, proseLine, PUSH_MAX, pushDelivered, STOPPED_NOTICE, stripNonProse, TASK_DONE_NOTICE, TURN_DONE_NOTICE, UNCONFIRMED_NOTICE } from "./turn-end.ts";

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
  const PREFIXES = [TURN_DONE_NOTICE, STOPPED_NOTICE, TASK_DONE_NOTICE, UNCONFIRMED_NOTICE, OPEN_QUESTION_NOTICE, HEADLESS_STUCK_NOTICE];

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

describe("proseLine", () => {
  it("joins the prose paragraphs with ' / ', without code", () => {
    expect(proseLine("A  b.\n\n```\nx\n```\n\nC `d` e.")).toBe("A b. / C e.");
  });

  it("finds no question in the incident's final message (the regex fallback misses it)", () => {
    expect(findQuestions(INCIDENT)).toBe("");
  });
});

describe("texts the model reads from decide", () => {
  const TEXTS: Array<[string, string]> = [
    ["ASK_DENY", ASK_DENY],
    ["HEADLESS_ON_LINE", HEADLESS_ON_LINE],
    ["CONTINUE_PROMPT", CONTINUE_PROMPT],
    ["ANSWERS_HEAD", ANSWERS_HEAD],
    ["ANSWERS_TAIL", ANSWERS_TAIL],
    ["DECISIONS_HEAD", DECISIONS_HEAD],
    ["DECISIONS_TAIL", DECISIONS_TAIL],
  ];

  it.each(TEXTS)("%s holds no question mark and does not point at a removed skill or marker", (_name, text) => {
    expect(text.includes("?")).toBe(false);
    expect(text.includes("resolve-questions")).toBe(false);
    expect(text.includes("task complete")).toBe(false);
  });

  it("ASK_DENY and HEADLESS_ON_LINE keep the model off AskUserQuestion and taskflow:decide", () => {
    expect(ASK_DENY).toContain("Do not call AskUserQuestion and do not run taskflow:decide");
    expect(HEADLESS_ON_LINE).toContain("Never call AskUserQuestion");
  });
});
