import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const SKILL = "github-issue-system/assets/skills/issues/SKILL.md";

const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("the issues skill", () => {
  it("is named issues, takes the mode and only the user can invoke it", () => {
    const text = read(SKILL);

    expect(text.startsWith("---\nname: issues\n")).toBe(true);
    expect(text).toContain("\nargument-hint: \"[on|off|status]\"\n");
    expect(text).toContain("\ndisable-model-invocation: true\n");
  });

  it("loads and calls the issues tool and prints its answer verbatim", () => {
    const text = read(SKILL);

    expect(text).toContain("`ToolSearch(query: \"select:mcp__github-issue-system__issues\")`");
    expect(text).toContain("`mcp__github-issue-system__issues` with `{\"mode\": \"<mode>\"}`");
    expect(text).toContain("Print its answer verbatim.");
  });

  it("holds no exclamation-backtick sequence, no allowed-tools line and no question mark", () => {
    const text = read(SKILL);

    expect(text.includes(["!", "`"].join(""))).toBe(false);
    expect(/^allowed-tools:/m.test(text)).toBe(false);
    expect(text.includes("?")).toBe(false);
  });
});
