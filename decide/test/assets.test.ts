import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const DECIDER = "decide/assets/agents/decider.md";
const STUB = "decide/assets/skills/resolve-questions/SKILL.md";
const INTERACTIVE = "decide/assets/skills/resolve-questions-interactive/SKILL.md";
const HEADLESS = "decide/assets/skills/resolve-questions-headless/SKILL.md";
const TOGGLE = "decide/assets/skills/headless/SKILL.md";
const SKILLS = [STUB, INTERACTIVE, HEADLESS, TOGGLE];
const NO_NARRATION = "No narrative text between tool calls — call tools silently and speak only in\nyour final message (the report or structured output).";
const ENGLISH = "Write that final message in English, whatever the language of the task or its inputs; commit messages are not covered.";

const TASK_COMPLETE = "decide: task complete";

const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("decide:decider agent", () => {
  it("is internal, runs on opus at high effort and holds only read tools", () => {
    expect(read(DECIDER).startsWith("---\nname: decider\ndescription: INTERNAL ONLY\nmodel: opus\neffort: high\ntools: [\"Read\", \"Grep\", \"Glob\"]\n---\n")).toBe(true);
  });

  it("opens with the no-narration paragraph and the English final-message sentence", () => {
    expect(read(DECIDER)).toContain(`# decider\n\n${NO_NARRATION}\n${ENGLISH}\n`);
  });

  it("answers only the JSON array of decisions", () => {
    expect(read(DECIDER)).toContain("`[{\"id\": \"<id>\", \"answer\": \"<option text verbatim or free text>\", \"reason\": \"<one sentence>\"}]`");
  });
});

describe("decide's SKILL.md files", () => {
  for (const rel of SKILLS) {
    it(`${rel} holds no exclamation-backtick sequence and does not call itself by the old name`, () => {
      const text = read(rel);

      expect(text.includes(["!", "`"].join(""))).toBe(false);
      expect(text.includes(["the", "decide", "skill"].join(" "))).toBe(false);
    });

    it(`${rel} has no allowed-tools line, which makes Claude Code ask before the skill runs`, () => {
      expect(/^allowed-tools:/m.test(read(rel))).toBe(false);
    });

    it(`${rel} holds no question mark`, () => {
      expect(read(rel).includes("?")).toBe(false);
    });
  }

  it("the headless toggle and the headless procedure name the completion marker", () => {
    expect(read(TOGGLE)).toContain(`\`${TASK_COMPLETE}\``);
    expect(read(HEADLESS)).toContain(`\`${TASK_COMPLETE}\``);
  });
});

describe("the question skill's per-mode texts", () => {
  for (const rel of [STUB, INTERACTIVE, HEADLESS]) {
    it(`${rel} does not check the mode: no headless status call, no mode step, no HEADLESS branch`, () => {
      const text = read(rel);

      expect(text.includes("mcp__decide__headless")).toBe(false);
      expect(text.includes("\"status\"")).toBe(false);
      expect(text.includes("HEADLESS")).toBe(false);
      expect(/^## \d+\. Mode/m.test(text)).toBe(false);
    });
  }

  it("the variants are hidden from the slash menu and named after their folders", () => {
    expect(read(INTERACTIVE).startsWith("---\nname: resolve-questions-interactive\n")).toBe(true);
    expect(read(HEADLESS).startsWith("---\nname: resolve-questions-headless\n")).toBe(true);
    expect(read(INTERACTIVE)).toContain("\nuser-invocable: false\n---\n");
    expect(read(HEADLESS)).toContain("\nuser-invocable: false\n---\n");
  });

  it("the interactive text asks the user with the side pane and never names the marker, the advisor or the decider", () => {
    const text = read(INTERACTIVE);

    expect(text).toContain("One `AskUserQuestion` call");
    expect(text).toContain("`mcp__decide__pane` with `{\"action\": \"open\", \"path\": \"<absolute path>\"}`");
    expect(text).toContain("`{\"action\": \"close\"}`");
    expect(text.includes(TASK_COMPLETE)).toBe(false);
    expect(text.includes("advisor")).toBe(false);
    expect(text.includes("decide:decider")).toBe(false);
  });

  it("the headless text decides by the advisor, then the decider agent, and never calls AskUserQuestion or opens the pane", () => {
    const text = read(HEADLESS);

    expect(text).toContain("call `advisor()`");
    expect(text).toContain("Agent(subagent_type: \"decide:decider\"");
    expect(text).toContain("Never call `AskUserQuestion`, `mcp__decide__pane`");
    expect(text.includes("One `AskUserQuestion` call")).toBe(false);
    expect(text.includes("\"action\": \"open\"")).toBe(false);
  });

  it("the stub holds no procedure: it loads a variant through the Skill tool", () => {
    const text = read(STUB);

    expect(text).toContain("call the Skill tool with skill\n`decide:resolve-questions-interactive` now");
    expect(text.includes("AskUserQuestion`")).toBe(false);
    expect(text.includes("advisor()")).toBe(false);
    expect(text.includes(TASK_COMPLETE)).toBe(false);
  });
});
