import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { loadCatalog, parseFrontmatter } from "./skills.ts";

const ASSETS = fileURLToPath(new URL("../../assets/mcp-skills/", import.meta.url));

const temps: Array<string> = [];

afterEach(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const tempRoot = () => {
  const dir = mkdtempSync(join(tmpdir(), "decide-skills-"));

  temps.push(dir);

  return dir;
};

describe("parseFrontmatter", () => {
  const rows: Array<[string, string, unknown]> = [
    ["plain values", "---\nname: demo\ndescription: plain text here\n---\nbody", { name: "demo", description: "plain text here" }],
    ["a quoted value holding a colon", "---\nname: demo\ndescription: \"a: b\"\n---\n", { name: "demo", description: "a: b" }],
    ["a JSON array", "---\nallowed-tools: [\"A\",\"B\"]\n---\n", { "allowed-tools": ["A", "B"] }],
    ["broken JSON stays text", "---\nhint: [broken\n---\n", { hint: "[broken" }],
    ["CRLF line endings", "---\r\nname: demo\r\n---\r\n", { name: "demo" }],
    ["no frontmatter", "# title\nname: x\n", {}],
    ["an unclosed frontmatter", "---\nname: x\n", {}],
  ];

  it("reads each row of the table", () => {
    const got = rows.map(([, text]) => parseFrontmatter(text));

    expect(got).toEqual(rows.map(([, , want]) => want));
  });
});

describe("loadCatalog over decide/assets/mcp-skills", () => {
  it("serves resolve-questions and headless, and no skill named decide", () => {
    const catalog = loadCatalog(ASSETS);

    expect(catalog.skills.map((s) => s.frontmatter.name).sort()).toEqual(["headless", "resolve-questions"]);
    expect(catalog.skills.map((s) => s.uri).sort()).toEqual(["skill://headless/SKILL.md", "skill://resolve-questions/SKILL.md"]);
  });

  it("each served skill has one resource whose digest and size match the SKILL.md bytes, and its text is served", () => {
    const catalog = loadCatalog(ASSETS);

    for (const folder of ["resolve-questions", "headless"]) {
      const bytes = readFileSync(join(ASSETS, folder, "SKILL.md"));
      const uri = `skill://${folder}/SKILL.md`;
      const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

      expect(digest).toMatch(/^sha256:[\da-f]{64}$/);
      expect(catalog.skills.find((s) => s.uri === uri)?.resources).toEqual([{ uri, digest, size: bytes.length }]);
      expect(catalog.files.get(uri)).toBe(bytes.toString("utf8"));
    }
  });
});

describe("loadCatalog over a temp root", () => {
  it("skips a skill whose SKILL.md lacks a description and a folder without SKILL.md", () => {
    const root = tempRoot();

    mkdirSync(join(root, "good"));

    writeFileSync(join(root, "good", "SKILL.md"), "---\nname: good\ndescription: \"Fine.\"\n---\n\n# good\n");

    mkdirSync(join(root, "bad"));

    writeFileSync(join(root, "bad", "SKILL.md"), "---\nname: bad\n---\n");

    mkdirSync(join(root, "empty"));

    expect(loadCatalog(root).skills.map((s) => s.frontmatter.name)).toEqual(["good"]);
  });

  it("a missing root gives an empty catalog", () => {
    const catalog = loadCatalog(join(tempRoot(), "missing"));

    expect(catalog.skills).toEqual([]);
    expect(catalog.files.size).toBe(0);
  });
});
