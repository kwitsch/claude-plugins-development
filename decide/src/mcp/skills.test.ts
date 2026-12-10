import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { loadVariants, parseFrontmatter, SERVED_URI, servedFrom } from "./skills.ts";

const ASSETS = fileURLToPath(new URL("../../assets/skills/", import.meta.url));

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

const sha256 = (text: string) => `sha256:${createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex")}`;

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

describe("servedFrom", () => {
  it("serves the body under name resolve-questions with the source's description, without its name and user-invocable lines", () => {
    const served = servedFrom("---\nname: resolve-questions-headless\ndescription: \"Headless: a.\"\nuser-invocable: false\n---\n\n# body\n\ntext\n");

    expect(served?.text).toBe("---\nname: resolve-questions\ndescription: \"Headless: a.\"\n---\n\n# body\n\ntext\n");

    expect(served?.skill).toEqual({
      uri: SERVED_URI,
      frontmatter: { name: "resolve-questions", description: "Headless: a." },
      resources: [{ uri: SERVED_URI, digest: sha256(served?.text ?? ""), size: Buffer.byteLength(served?.text ?? "", "utf8") }],
    });
  });

  it("counts the size in UTF-8 bytes, not in characters", () => {
    const served = servedFrom("---\nname: x\ndescription: \"d\"\n---\nü…\n");

    expect(served?.skill.resources).toEqual([{ uri: SERVED_URI, digest: sha256(served?.text ?? ""), size: (served?.text.length ?? 0) + 1 + 2 }]);
  });

  it("refuses a source without a description", () => {
    expect(servedFrom("---\nname: x\n---\nbody\n")).toBeUndefined();
  });
});

describe("loadVariants over decide/assets/skills", () => {
  const variants = loadVariants(ASSETS);

  for (const mode of ["interactive", "headless"] as const) {
    it(`serves the ${mode} variant as resolve-questions, its text the resolve-questions-${mode} body, digest and size over that text`, () => {
      const served = variants[mode];
      const source = readFileSync(join(ASSETS, `resolve-questions-${mode}`, "SKILL.md"), "utf8");

      expect(served?.skill.uri).toBe("skill://resolve-questions/SKILL.md");
      expect(served?.skill.frontmatter).toEqual({ name: "resolve-questions", description: parseFrontmatter(source)["description"] });
      expect(served?.text.startsWith("---\nname: resolve-questions\ndescription: ")).toBe(true);
      expect(source.endsWith(served?.text.slice(served.text.indexOf("\n---\n") + 5) ?? "missing")).toBe(true);
      expect(served?.skill.resources).toEqual([{ uri: SERVED_URI, digest: sha256(served?.text ?? ""), size: Buffer.byteLength(served?.text ?? "", "utf8") }]);
    });
  }

  it("the two variants differ in description, text and digest", () => {
    expect(variants.interactive?.skill.frontmatter.description).not.toBe(variants.headless?.skill.frontmatter.description);
    expect(variants.interactive?.text).not.toBe(variants.headless?.text);
    expect(variants.interactive?.skill.resources).not.toEqual(variants.headless?.skill.resources);
  });
});

describe("loadVariants over a temp root", () => {
  it("a mode whose source is missing or lacks a description serves nothing, the other is served", () => {
    const root = tempRoot();

    mkdirSync(join(root, "resolve-questions-interactive"));

    writeFileSync(join(root, "resolve-questions-interactive", "SKILL.md"), "---\nname: resolve-questions-interactive\ndescription: \"Fine.\"\n---\n\n# ok\n");

    expect(Object.keys(loadVariants(root))).toEqual(["interactive"]);

    mkdirSync(join(root, "resolve-questions-headless"));

    writeFileSync(join(root, "resolve-questions-headless", "SKILL.md"), "---\nname: resolve-questions-headless\n---\n");

    expect(Object.keys(loadVariants(root))).toEqual(["interactive"]);
  });

  it("a missing root serves no variant", () => {
    expect(loadVariants(join(tempRoot(), "missing"))).toEqual({});
  });
});
