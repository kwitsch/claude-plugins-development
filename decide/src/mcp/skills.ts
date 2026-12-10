import type { Skill } from "@modelcontextprotocol/server/ext/skills";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { QUESTION_SKILL, SKILL_MODES, VARIANT_SKILL } from "../hooks/skill-mode.ts";
import type { SkillMode } from "../hooks/skill-mode.ts";

/** One mode's served question skill: its `skills/list` entry and the exact text `resources/read` answers. */
export type Served = {
  skill: Skill;
  text: string;
};

/** The served question skill per mode; a mode whose source is missing or broken serves no skill. */
export type Variants = Partial<Record<SkillMode, Served>>;

/** The one URI the server serves the question skill under, whatever the mode. */
export const SERVED_URI = `skill://${QUESTION_SKILL}/SKILL.md`;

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

function bodyOf(text: string) {
  const close = /\r?\n---[ \t]*(?:\r?\n|$)/.exec(text.slice(3));

  return close === null ? "" : text.slice(3 + close.index + close[0].length);
}

/**
 * Builds one mode's served skill from its plugin-skill source: the frontmatter becomes `name: resolve-questions` plus
 * the source's `description` (the source's own name and `user-invocable` stay out), the body is the source's. Digest
 * and size are those of the served UTF-8 bytes, so a client's check against `resources/read` holds.
 *
 * @param source - The variant's SKILL.md text.
 * @returns The served skill, or undefined when the source lacks a frontmatter `description`.
 */
export function servedFrom(source: string) {
  const description = parseFrontmatter(source)["description"];

  if (typeof description !== "string" || description === "") {
    return undefined;
  }

  const text = `---\nname: ${QUESTION_SKILL}\ndescription: ${JSON.stringify(description)}\n---\n${bodyOf(source)}`;
  const bytes = Buffer.from(text, "utf8");
  const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  const skill: Skill = { uri: SERVED_URI, frontmatter: { name: QUESTION_SKILL, description }, resources: [{ uri: SERVED_URI, digest, size: bytes.length }] };

  return { skill, text } satisfies Served;
}

/**
 * Reads both variants of the question skill once, from `<root>/resolve-questions-<mode>/SKILL.md` (the plugin skills
 * the mod routes to). A missing or broken source leaves its mode without a skill, with one stderr line.
 *
 * @param root - The folder holding the skill folders.
 * @returns The served skill per mode.
 */
export function loadVariants(root: string) {
  const variants: Variants = {};

  for (const mode of SKILL_MODES) {
    const folder = VARIANT_SKILL[mode];
    let served: Served | undefined;

    try {
      served = servedFrom(readFileSync(join(root, folder, "SKILL.md"), "utf8"));
    } catch {
      served = undefined;
    }

    if (served === undefined) {
      process.stderr.write(`[decide-skills] no ${mode} skill: ${folder}/SKILL.md is missing or lacks a description\n`);

      continue;
    }

    variants[mode] = served;
  }

  return variants;
}
