import { describe, expect, it } from "vitest";
import { extractionPrompt, parseExtraction } from "./extraction.ts";

describe("parseExtraction", () => {
  const ok = { questions: [{ question: "Which name?", options: ["requestTimeoutMs", "deadline"] }] };

  it("reads a well-formed reply, also inside a code fence", () => {
    expect(parseExtraction(`\`\`\`json\n${JSON.stringify(ok)}\n\`\`\``)).toEqual([{ id: "q1", question: "Which name?", options: [{ label: "requestTimeoutMs", text: "requestTimeoutMs" }, { label: "deadline", text: "deadline" }] }]);
  });

  it.each([
    { name: "no JSON", text: "Sure, here you go." },
    { name: "no questions", text: JSON.stringify({ questions: [] }) },
    { name: "five questions", text: JSON.stringify({ questions: Array.from({ length: 5 }, (_, i) => ({ question: `Q${i}`, options: ["a", "b"] })) }) },
    { name: "one option", text: JSON.stringify({ questions: [{ question: "Q", options: ["a"] }] }) },
    { name: "five options", text: JSON.stringify({ questions: [{ question: "Q", options: ["a", "b", "c", "d", "e"] }] }) },
    { name: "a non-string option", text: JSON.stringify({ questions: [{ question: "Q", options: ["a", 2] }] }) },
    { name: "an empty question", text: JSON.stringify({ questions: [{ question: " ", options: ["a", "b"] }] }) },
    { name: "two equal questions", text: JSON.stringify({ questions: [ok.questions[0], ok.questions[0]] }) },
  ])("$name is no answer", ({ text }) => {
    expect(parseExtraction(text)).toBeUndefined();
  });

  it("the extraction prompt names the paragraph and the message", () => {
    const p = extractionPrompt("P", "M");

    expect(p).toContain("THE PARAGRAPH THAT HOLDS THE OPEN POINT:\nP");
    expect(p).toContain("THE WHOLE MESSAGE:\nM");
  });
});
