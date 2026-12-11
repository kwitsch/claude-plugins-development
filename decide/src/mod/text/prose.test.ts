import { describe, expect, it } from "vitest";
import { INCIDENT } from "../../../test/fixtures/incident.ts";
import { findQuestions, lastParagraph, stripNonProse } from "./prose.ts";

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

describe("findQuestions on the incident", () => {
  it("finds no question in the incident's final message (the regex fallback misses it)", () => {
    expect(findQuestions(INCIDENT)).toBe("");
  });
});
