import { describe, expect, it } from "vitest";
import { INCIDENT } from "../../../test/fixtures/incident.ts";
import { deterministicQuestion } from "./deterministic.ts";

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

describe("matching the excerpt to its block", () => {
  it("a fallback excerpt without the paragraph's inline code still finds the list after it", () => {
    const answer = "Should I use `foo` or `bar`?\n\n- **A** keep foo\n- **B** switch to bar";

    expect(deterministicQuestion(answer, "Should I use or ?")?.options.map((o) => o.label)).toEqual(["A", "B"]);
  });

  it("a located paragraph that is mostly inline code picks its own block, not an earlier one holding its prose", () => {
    const answer = "There is more to do.\n\n`foo` or `bar`\n\n- **A** keep foo\n- **B** switch to bar";

    expect(deterministicQuestion(answer, "`foo` or `bar`")?.options.map((o) => o.label)).toEqual(["A", "B"]);
  });

  it("an empty excerpt (no prose located) gives nothing instead of the first block", () => {
    expect(deterministicQuestion("```\ncode\n```\n\n- **A** one\n- **B** two", "")).toBeUndefined();
  });
});
