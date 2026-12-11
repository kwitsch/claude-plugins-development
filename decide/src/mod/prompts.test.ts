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

describe("the prompt texts", () => {
  it("are pinned", () => {
    expect(answersPrompt([])).toBe(`${"The user answered the open points of your last answer:"}\n\n\n\n${"Continue the task with these answers."}`);
    expect(decisionsPrompt([])).toBe(`${"decide's headless mode is on and the user is not available. The open points of your last answer were decided for the user:"}\n\n\n\n${"Continue the task with these decisions until the whole task is done. Do not hand a decision, a stop or a choice back to the user."}`);
    expect(CONTINUE_PROMPT).toBe("decide's headless mode is on and the user is not available. Your last answer ended before the whole task was done. Do not hand it back: decide what is open yourself with the option that best fits the task (the safe, reversible one where a risk is named), investigate with tests or sub-agents where evidence is missing, and continue until the whole task is done. Only when what stops you is a permission refusal or an access that just the user can grant, repeat your last answer word for word, which ends the run with a notice to the user.");
  });
});
