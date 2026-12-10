import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const DECIDER = "decide/assets/agents/decider.md";
const SKILLS = ["decide/assets/skills/resolve-questions/SKILL.md", "decide/assets/skills/headless/SKILL.md"];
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

    it(`${rel} names the completion marker and holds no question mark`, () => {
      const text = read(rel);

      expect(text).toContain(`\`${TASK_COMPLETE}\``);
      expect(text.includes("?")).toBe(false);
    });
  }
});
