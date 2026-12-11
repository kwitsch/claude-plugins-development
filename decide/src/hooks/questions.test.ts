import { describe, expect, it } from "vitest";
import { INCIDENT } from "../../claude-tests/incident.ts";
import { answersPrompt, askInput, CONTINUE_PROMPT, decisionsPrompt, deterministicQuestion, extractionPrompt, HEADER, mdPaths, parseExtraction, readAnswers } from "./questions.ts";
import type { OpenQuestion } from "./questions.ts";

const INCIDENT_EXCERPT = "**Open decision for you:** the server must ship the skills, but 2.1.341 does not list them. Which way to go:";

describe("deterministicQuestion", () => {
  it("the incident: the question is the paragraph's prose, the options the list that follows it", () => {
    const q = deterministicQuestion(INCIDENT, INCIDENT_EXCERPT);

    expect(q?.question).toBe("Open decision for you: the server must ship the skills, but 2.1.341 does not list them. Which way to go:");
    expect(q?.options.map((o) => o.label)).toEqual(["Check whether the server's skills/list", "Ship the two skills as"]);
    expect(q?.options[1]?.text.startsWith("Ship the two skills as normal plugin skills under assets/skills/")).toBe(true);
  });

  it("bold labels lead their options", () => {
    const answer = "**Open decision:** which way to go:\n\n- **A** keep the server\n- **B** drop the server";

    expect(deterministicQuestion(answer, "**Open decision:** which way to go:")?.options).toEqual([
      { label: "A", text: "keep the server" },
      { label: "B", text: "drop the server" },
    ]);
  });

  it("list items inside the paragraph itself count, labels from their first words", () => {
    const answer = "Pick a store:\n- keep the JSON file as it is\n- move to SQLite";
    const q = deterministicQuestion(answer, answer);

    expect(q?.options.map((o) => o.label)).toEqual(["keep the JSON file as", "move to SQLite"]);
  });

  it("an inline either X or Y gives two options", () => {
    const answer = "Offene Entscheidung: either the exceljs library (2 MB) or a minimal own writer. Pick one.";
    const q = deterministicQuestion(answer, answer);

    expect(q?.options.map((o) => o.text)).toEqual(["the exceljs library (2 MB)", "a minimal own writer"]);
  });

  it("a paragraph with neither a list nor an either-or gives nothing (the model extraction takes over)", () => {
    expect(deterministicQuestion("Should I use requestTimeoutMs or deadline?", "Should I use requestTimeoutMs or deadline?")).toBeUndefined();
  });

  it("more than four list items keep the first four; duplicate labels count once", () => {
    const answer = "Choose:\n\n- a\n- b\n- b\n- c\n- d\n- e";
    const q = deterministicQuestion(answer, "Choose:");

    expect(q?.options.map((o) => o.label)).toEqual(["a", "b", "c", "d"]);
  });
});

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

const Q: OpenQuestion = { id: "q1", question: "Which way?", options: [{ label: "A", text: "keep it" }, { label: "B", text: "drop it" }] };

describe("askInput and readAnswers", () => {
  it("builds one single-choice question per open question under the Decision chip", () => {
    expect(askInput([Q])).toEqual({ questions: [{ question: "Which way?", header: HEADER, multiSelect: false, options: [{ label: "A", description: "keep it" }, { label: "B", description: "drop it" }] }] });
    expect(HEADER.length <= 12).toBe(true);
  });

  it("maps a picked label to its option text and keeps the user's own words", () => {
    expect(readAnswers([Q], { answers: { "Which way?": "B" } })).toEqual([{ question: "Which way?", answer: "B: drop it" }]);
    expect(readAnswers([Q], { answers: { "Which way?": "neither, rename it" } })).toEqual([{ question: "Which way?", answer: "neither, rename it" }]);
  });

  it("no answers object or no answer for any question is no answer", () => {
    expect(readAnswers([Q], undefined)).toBeUndefined();
    expect(readAnswers([Q], { answers: {} })).toBeUndefined();
  });
});

describe("mdPaths", () => {
  it("finds absolute .md paths in order, without duplicates or .. segments", () => {
    expect(mdPaths("The plan is at /home/u/repo/.taskflow/plan.md. See `/a/b.md` and /a/b.md, not /a/../c.md or docs/x.md.")).toEqual(["/home/u/repo/.taskflow/plan.md", "/a/b.md"]);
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

describe("option labels and inline alternatives", () => {
  it("options that share their first five words stay distinct", () => {
    const text = "Which way?\n\n- Keep the MCP server and fix the build\n- Keep the MCP server and ship the docs";
    const q = deterministicQuestion(text, "Which way?");

    expect(q?.options.length).toBe(2);
    expect(new Set(q?.options.map((o) => o.label.toLowerCase())).size).toBe(2);
  });

  it("'either way' is no alternative and the groups stay inside one sentence", () => {
    expect(deterministicQuestion("Either way, the build passes. Should I keep the old API or remove it?", "Either way, the build passes. Should I keep the old API or remove it?")).toBeUndefined();
    expect(deterministicQuestion("Should I either keep the old API or remove it?", "Should I either keep the old API or remove it?")?.options.map((o) => o.text)).toEqual(["keep the old API", "remove it"]);
  });
});
