import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const DECIDER = "decide/assets/agents/decider.md";
const TOGGLE = "decide/assets/skills/headless/SKILL.md";
const NO_NARRATION = "No narrative text between tool calls — call tools silently and speak only in\nyour final message (the report or structured output).";
const ENGLISH = "Write that final message in English, whatever the language of the task or its inputs; commit messages are not covered.";

const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("decide:decider agent", () => {
  it("is internal, runs on opus at high effort and holds only read tools", () => {
    expect(read(DECIDER).startsWith("---\nname: decider\ndescription: INTERNAL ONLY\nmodel: opus\neffort: high\ntools: [\"Read\", \"Grep\", \"Glob\"]\n---\n")).toBe(true);
  });

  it("opens with the no-narration paragraph and the English final-message sentence", () => {
    expect(read(DECIDER)).toContain(`# decider\n\n${NO_NARRATION}\n${ENGLISH}\n`);
  });

  it("reads the prompt decide's mod sends (content and questions) and answers only the JSON array of decisions", () => {
    const text = read(DECIDER);

    expect(text).toContain("`content` (strings, the context of the decision) and `questions` (each\n`{id, question, options, context?}`)");
    expect(text).toContain("`[{\"id\": \"<id>\", \"answer\": \"<option text verbatim or free text>\", \"reason\": \"<one sentence>\"}]`");
    expect(text.includes("resolve-questions")).toBe(false);
  });
});

describe("the headless skill", () => {
  it("holds no exclamation-backtick sequence, no allowed-tools line (Claude Code would ask before it runs) and no question mark", () => {
    const text = read(TOGGLE);

    expect(text.includes(["!", "`"].join(""))).toBe(false);
    expect(/^allowed-tools:/m.test(text)).toBe(false);
    expect(text.includes("?")).toBe(false);
  });

  it("calls the headless tool and names neither the removed question skill nor the removed completion marker", () => {
    const text = read(TOGGLE);

    expect(text).toContain("`mcp__decide__headless` with `{\"mode\": \"<mode>\"}`");
    expect(text.includes("resolve-questions")).toBe(false);
    expect(text.includes("task complete")).toBe(false);
  });
});
