import { describe, expect, it } from "vitest";
import { answersPrompt, CONTINUE_PROMPT, decisionsPrompt } from "./prompts.ts";

describe("texts the model reads from decide", () => {
  const TEXTS: Array<[string, string]> = [
    ["CONTINUE_PROMPT", CONTINUE_PROMPT],
    ["answersPrompt", answersPrompt([{ question: "Which way", answer: "B: drop it" }])],
    ["decisionsPrompt", decisionsPrompt([{ question: "Which way", answer: "B: drop it", by: "jev" }])],
  ];

  it.each(TEXTS)("%s holds no question mark and does not point at a removed skill or marker", (_name, text) => {
    expect(text.includes("?")).toBe(false);
    expect(text.includes("resolve-questions")).toBe(false);
    expect(text.includes("task complete")).toBe(false);
  });
});

describe("the prompts", () => {
  it("answersPrompt lists each answer under its question", () => {
    expect(answersPrompt([{ question: "Which way?", answer: "B: drop it" }])).toBe("The user answered the open points of your last answer:\n\n- Which way?\n  -> B: drop it\n\nContinue the task with these answers.");
  });

  it("decisionsPrompt names who decided and tells the model to finish the task", () => {
    const p = decisionsPrompt([{ question: "Which way?", answer: "B: drop it", by: "jev" }]);

    expect(p).toContain("- Which way?\n  -> B: drop it (decided by jev)");
    expect(p).toContain("until the whole task is done");
  });

  it("CONTINUE_PROMPT keeps the run going and names the only stop", () => {
    expect(CONTINUE_PROMPT).toContain("continue until the whole task is done");
    expect(CONTINUE_PROMPT).toContain("repeat your last answer word for word");
  });
});
