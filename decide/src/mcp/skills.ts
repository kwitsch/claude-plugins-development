import type { Skill } from "@modelcontextprotocol/server/ext/skills";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

/** The served skills and the text of each served file, by resource URI. */
export type Catalog = {
  skills: Array<Skill>;
  files: Map<string, string>;
};

const FIELD = /^([A-Za-z][\w-]*):\s*(.*)$/;

function isStrings(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

/**
 * Reads the frontmatter block between the leading `---` lines: one `key: value` per line; a value starting with `[` or
 * `"` is read as JSON (a string or an array of strings), any other value is the trimmed text.
 *
 * @param text - The SKILL.md text.
 * @returns The fields; empty without a closed frontmatter block.
 */
export function parseFrontmatter(text: string) {
  const fields: Record<string, string | Array<string>> = {};
  const lines = text.split(/\r?\n/);

  if (lines[0]?.trim() !== "---") {
    return {};
  }

  for (const line of lines.slice(1)) {
    if (line.trim() === "---") {
      return fields;
    }

    const m = FIELD.exec(line);

    if (m === null) {
      continue;
    }

    const key = m[1];
    const value = m[2].trim();

    if (value.startsWith("[") || value.startsWith("\"")) {
      try {
        const parsed: unknown = JSON.parse(value);

        fields[key] = typeof parsed === "string" || isStrings(parsed) ? parsed : value;
      } catch {
        fields[key] = value;
      }

      continue;
    }

    fields[key] = value;
  }

  return {};
}

/**
 * Reads every `<root>/<folder>/SKILL.md` once: one skill per folder, URI `skill://<folder>/SKILL.md`, its one resource
 * with a `sha256:` digest and the byte size. A SKILL.md without `name` or `description` is skipped with one stderr line;
 * an unreadable root gives an empty catalog.
 *
 * @param root - The folder holding the skill folders.
 * @returns The catalog.
 */
export function loadCatalog(root: string) {
  const catalog: Catalog = { skills: [], files: new Map() };
  let folders: Array<string>;

  try {
    folders = readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    return catalog;
  }

  for (const folder of folders) {
    let bytes: Buffer;

    try {
      bytes = readFileSync(join(root, folder, "SKILL.md"));
    } catch {
      continue;
    }

    const text = bytes.toString("utf8");
    const fm = parseFrontmatter(text);
    const name = fm["name"];
    const description = fm["description"];

    if (typeof name !== "string" || name === "" || typeof description !== "string" || description === "") {
      process.stderr.write(`[decide-skills] skipped ${folder}: SKILL.md lacks name or description\n`);

      continue;
    }

    const uri = `skill://${folder}/SKILL.md`;
    const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

    catalog.skills.push({ uri, frontmatter: { ...fm, name, description }, resources: [{ uri, digest, size: bytes.length }] });

    catalog.files.set(uri, text);
  }

  return catalog;
}
