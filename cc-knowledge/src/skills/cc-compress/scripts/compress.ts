#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import type { Stats } from "node:fs";
import { basename, dirname, extname, resolve, sep } from "node:path";

const MAX_RETRIES = 2;

const MAX_FILE_SIZE = 500_000;

const CLAUDE_TIMEOUT_MS = 120_000;

const FRONTMATTER_REGEX = /^(---\r?\n.*?\r?\n---\r?\n)(.*)$/s;

const OUTER_FENCE_REGEX = /^\s*(`{3,}|~{3,})[^\n]*\n(.*)\n\1\s*$/s;

function splitFrontmatter(text: string) {
  const m = text.match(FRONTMATTER_REGEX);

  if (m) {
    return { frontmatter: m[1], body: m[2] };
  }

  return { frontmatter: "", body: text };
}

function stripLlmWrapper(text: string) {
  const m = text.match(OUTER_FENCE_REGEX);

  return m ? m[2] : text;
}

const SENSITIVE_BASENAME_REGEX = /^(\.env(\..+)?|\.netrc|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|authorized_keys|known_hosts|.*\.(pem|key|p12|pfx|crt|cer|jks|keystore|asc|gpg))$/i;

const SENSITIVE_PATH_COMPONENTS = new Set([".ssh", ".aws", ".gnupg", ".kube", ".docker"]);

const SENSITIVE_NAME_TOKENS = ["secret", "credential", "password", "passwd", "apikey", "accesskey", "token", "privatekey"];

function isSensitivePath(filepath: string) {
  const name = basename(filepath);

  if (SENSITIVE_BASENAME_REGEX.test(name)) {
    return true;
  }

  const parts = filepath.split(sep).map((p) => p.toLowerCase());

  if (parts.some((p) => SENSITIVE_PATH_COMPONENTS.has(p))) {
    return true;
  }

  const lowered = name.toLowerCase().replaceAll(/[_\-\s.]/g, "");

  return SENSITIVE_NAME_TOKENS.some((tok) => lowered.includes(tok));
}

function shouldCompress(filepath: string) {
  if (basename(filepath).toLowerCase().endsWith(".original.md")) {
    return false;
  }

  return extname(filepath).toLowerCase() === ".md";
}

function isGitRecoverable(filepath: string) {
  const dir = dirname(filepath);

  try {
    execFileSync("git", ["-C", dir, "ls-files", "--error-unmatch", "--", filepath], { stdio: "ignore" });
  } catch {
    return false;
  }

  let status: string;

  try {
    status = execFileSync("git", ["-C", dir, "status", "--porcelain", "--", filepath], { encoding: "utf8" });
  } catch {
    return false;
  }

  return status.trim() === "";
}

function backupPathFor(filepath: string, backupRoot: string) {
  const dir = dirname(filepath);
  const parentName = basename(dir);
  const hash = createHash("sha256").update(dir).digest("hex").slice(0, 8);
  const stem = basename(filepath, extname(filepath));

  return resolve(backupRoot, `${parentName}-${hash}`, `${stem}.original.md`);
}

function callClaude(prompt: string) {
  const result = execFileSync("claude", ["--print", "--model", "sonnet"], {
    input: prompt,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    timeout: CLAUDE_TIMEOUT_MS,
  });

  return stripLlmWrapper(result.trim());
}

function buildCompressPrompt(original: string) {
  return `Compress this markdown into caveman format.

STRICT RULES:
- Do NOT modify anything inside \`\`\` code blocks
- Do NOT modify anything inside inline backticks
- Preserve ALL URLs exactly
- Preserve ALL headings exactly
- Preserve file paths and commands
- Return ONLY the compressed markdown body — do NOT wrap the entire output in a \`\`\`markdown fence or any other fence. Inner code blocks from the original stay as-is; do not add a new outer fence around the whole file.

Only compress natural language.

TEXT:
${original}
`;
}

function buildFixPrompt(original: string, compressed: string, errors: Array<string>) {
  const errorsStr = errors.map((e) => `- ${e}`).join("\n");

  return `You are fixing a caveman-compressed markdown file. Specific validation errors were found.

CRITICAL RULES:
- DO NOT recompress or rephrase the file
- ONLY fix the listed errors — leave everything else exactly as-is
- The ORIGINAL is provided as reference only (to restore missing content)
- Preserve caveman style in all untouched sections

ERRORS TO FIX:
${errorsStr}

HOW TO FIX:
- Missing URL: find it in ORIGINAL, restore it exactly where it belongs in COMPRESSED
- Code block mismatch: find the exact code block in ORIGINAL, restore it in COMPRESSED
- Heading mismatch: restore the exact heading text from ORIGINAL into COMPRESSED
- Do not touch any section not mentioned in the errors

ORIGINAL (reference only):
${original}

COMPRESSED (fix this):
${compressed}

Return ONLY the fixed compressed file. No explanation.
`;
}

const URL_REGEX = /https?:\/\/[^\s)]+(?<![.,;:!?)"'\]])/g;

const FENCE_OPEN_REGEX = /^(\s{0,3})(`{3,}|~{3,})(.*)$/;

const HEADING_REGEX = /^(#{1,6})\s+(.*)/gm;

const BULLET_REGEX = /^\s*[-*+]\s+/gm;

const PATH_REGEX = /(?:\.\/|\.\.\/|\/|[A-Za-z]:\\)[\w\-/\\.]+|[\w\-.]+[/\\][\w\-/\\.]+/g;

type Heading = [string, string];

type Validation = {
  isValid: boolean;
  errors: Array<string>;
  warnings: Array<string>;
};

function extractHeadings(text: string) {
  // oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
  return [...text.matchAll(HEADING_REGEX)].map((m): Heading => [m[1], m[2].trim()]);
}

function extractCodeBlocks(text: string) {
  const blocks: Array<string> = [];
  const lines = text.split("\n");
  let i = 0;

  while (i < lines.length) {
    const open = lines[i].match(FENCE_OPEN_REGEX);

    if (!open) {
      i++;

      continue;
    }

    const fenceChar = open[2][0];
    const fenceLen = open[2].length;
    const blockLines = [lines[i]];

    i++;

    let closed = false;

    while (i < lines.length) {
      const close = lines[i].match(FENCE_OPEN_REGEX);

      if (close && close[2][0] === fenceChar && close[2].length >= fenceLen && close[3].trim() === "") {
        blockLines.push(lines[i]);

        closed = true;

        i++;

        break;
      }

      blockLines.push(lines[i]);

      i++;
    }

    if (closed) {
      blocks.push(blockLines.join("\n"));
    }
  }

  return blocks;
}

function extractUrls(text: string) {
  return new Set(text.match(URL_REGEX) ?? []);
}

function extractPaths(text: string) {
  return new Set(text.match(PATH_REGEX) ?? []);
}

function countBullets(text: string) {
  return [...text.matchAll(BULLET_REGEX)].length;
}

function extractInlineCodes(text: string, codeBlocks: Array<string>) {
  let stripped = text;

  for (const block of codeBlocks) {
    stripped = stripped.split(block).join("");
  }

  return [...stripped.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
}

function headingsEqual(a: Array<Heading>, b: Array<Heading>) {
  return a.length === b.length && a.every((h, i) => h[0] === b[i][0] && h[1] === b[i][1]);
}

function arraysEqual(a: Array<string>, b: Array<string>) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function validate(origText: string, compText: string): Validation {
  const errors: Array<string> = [];
  const warnings: Array<string> = [];

  const h1 = extractHeadings(origText);
  const h2 = extractHeadings(compText);

  if (h1.length !== h2.length) {
    errors.push(`Heading count mismatch: ${h1.length} vs ${h2.length}`);
  }

  if (!headingsEqual(h1, h2)) {
    warnings.push("Heading text/order changed");
  }

  const c1 = extractCodeBlocks(origText);
  const c2 = extractCodeBlocks(compText);

  if (!arraysEqual(c1, c2)) {
    errors.push("Code blocks not preserved exactly");
  }

  const u1 = extractUrls(origText);
  const u2 = extractUrls(compText);

  if (u1.size !== u2.size || [...u1].some((u) => !u2.has(u))) {
    const lost = [...u1].filter((u) => !u2.has(u));
    const added = [...u2].filter((u) => !u1.has(u));

    errors.push(`URL mismatch: lost=${JSON.stringify(lost)}, added=${JSON.stringify(added)}`);
  }

  const p1 = extractPaths(origText);
  const p2 = extractPaths(compText);

  if (p1.size !== p2.size || [...p1].some((p) => !p2.has(p))) {
    const lost = [...p1].filter((p) => !p2.has(p));
    const added = [...p2].filter((p) => !p1.has(p));

    warnings.push(`Path mismatch: lost=${JSON.stringify(lost)}, added=${JSON.stringify(added)}`);
  }

  const b1 = countBullets(origText);
  const b2 = countBullets(compText);

  if (b1 > 0 && Math.abs(b1 - b2) / b1 > 0.15) {
    warnings.push(`Bullet count changed too much: ${b1} -> ${b2}`);
  }

  const ic1 = extractInlineCodes(origText, c1);
  const ic2 = extractInlineCodes(compText, c2);
  const count1 = new Map<string, number>();

  for (const c of ic1) {
    count1.set(c, (count1.get(c) ?? 0) + 1);
  }

  const count2 = new Map<string, number>();

  for (const c of ic2) {
    count2.set(c, (count2.get(c) ?? 0) + 1);
  }

  const sameCounts = count1.size === count2.size && [...count1.entries()].every(([code, n]) => count2.get(code) === n);

  if (!sameCounts) {
    const lost: Array<string> = [];

    for (const [code, count] of count1.entries()) {
      const other = count2.get(code);

      if (other === undefined) {
        lost.push(code);
      } else if (other < count) {
        lost.push(`${code} (lost ${count - other} of ${count} occurrences)`);
      }
    }

    const added = [...count2.keys()].filter((c) => !count1.has(c));

    if (lost.length) {
      errors.push(`Inline code lost: ${JSON.stringify(lost)}`);
    }

    if (added.length) {
      warnings.push(`Inline code added: ${JSON.stringify(added)}`);
    }
  }

  return { isValid: errors.length === 0, errors, warnings };
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const asProcessError = (error: unknown) => {
  const message = errorMessage(error);

  if (typeof error !== "object" || error === null) {
    return { message };
  }

  return {
    code: "code" in error && typeof error.code === "string" ? error.code : undefined,
    stderr: "stderr" in error && typeof error.stderr === "string" ? error.stderr : undefined,
    message,
  };
};

function compressFile(filepath: string, backupRoot: string, confirmed: boolean) {
  filepath = resolve(filepath);

  let stat: Stats;

  try {
    stat = statSync(filepath);
  } catch {
    console.log(`File not found: ${filepath}`);

    return 1;
  }

  if (!stat.isFile()) {
    console.log(`File not found: ${filepath}`);

    return 1;
  }

  if (stat.size > MAX_FILE_SIZE) {
    console.log(`File too large to compress safely (max 500KB): ${filepath}`);

    return 1;
  }

  if (isSensitivePath(filepath)) {
    console.log(
      `Refusing to compress ${filepath}: filename looks sensitive `
        + "(credentials, keys, secrets, or known private paths). "
        + "Compression sends file contents to the Anthropic API. "
        + "Rename the file if this is a false positive.",
    );

    return 1;
  }

  if (!shouldCompress(filepath)) {
    console.log("Skipping: not a markdown file");

    return 0;
  }

  if (!confirmed && !isGitRecoverable(filepath)) {
    console.log(`Not git-recoverable: ${filepath} is untracked or has uncommitted changes.`);

    console.log("The session-temp backup would be the only rollback path if compression proceeds.");

    console.log("Re-run with --confirmed to proceed anyway.");

    return 3;
  }

  console.log(`Processing: ${filepath}`);

  const originalText = readFileSync(filepath, "utf8");

  if (!originalText.trim()) {
    console.log("Refusing to compress: file is empty or whitespace-only.");

    return 1;
  }

  const backupPath = backupPathFor(filepath, backupRoot);

  if (existsSync(backupPath)) {
    console.log(`Backup file already exists: ${backupPath}`);

    console.log("The original backup may contain important content.");

    console.log("Aborting to prevent data loss. Remove or rename the backup file to proceed.");

    return 1;
  }

  const { frontmatter, body } = splitFrontmatter(originalText);

  if (frontmatter) {
    console.log(`Detected YAML frontmatter (${frontmatter.length} chars) — preserving verbatim`);
  }

  if (!body.trim()) {
    console.log("Refusing to compress: body is empty after frontmatter removal.");

    return 1;
  }

  console.log("Compressing with claude --print...");

  let compressedBody: string;

  try {
    compressedBody = callClaude(buildCompressPrompt(body));
  } catch (error) {
    const e = asProcessError(error);

    if (e.code === "ENOENT") {
      console.log("claude CLI not found on PATH. Original file is untouched.");
    } else {
      console.log(`claude --print failed: ${e.stderr || e.message}`);
    }

    return 1;
  }

  if (!compressedBody || !compressedBody.trim()) {
    console.log("Compression aborted: claude returned an empty response.");

    console.log("Original file is untouched (no backup created).");

    return 1;
  }

  if (compressedBody.trim() === body.trim()) {
    console.log("Compression aborted: output is identical to input.");

    console.log("Original file is untouched (no backup created).");

    return 1;
  }

  let compressed = frontmatter + compressedBody;
  let attempt = 1;
  let result = validate(originalText, compressed);

  console.log(`Validation attempt ${attempt}`);

  while (!result.isValid && attempt < MAX_RETRIES) {
    console.log("Validation failed:");

    for (const e of result.errors) {
      console.log(`   - ${e}`);
    }

    console.log("Fixing with claude --print...");

    let fixed: string;

    try {
      fixed = callClaude(buildFixPrompt(originalText, compressed, result.errors));
    } catch (error) {
      const e = asProcessError(error);

      console.log(`claude --print failed during fix: ${e.stderr || e.message}`);

      console.log("Original file is untouched (no backup created).");

      return 2;
    }

    compressed = frontmatter + splitFrontmatter(fixed).body;

    attempt++;

    console.log(`Validation attempt ${attempt}`);

    result = validate(originalText, compressed);
  }

  if (!result.isValid) {
    console.log("Validation failed:");

    for (const e of result.errors) {
      console.log(`   - ${e}`);
    }

    console.log("Failed after retries — original untouched (no backup created)");

    return 2;
  }

  console.log("Validation passed");

  if (result.warnings.length) {
    console.log("Warnings (non-blocking):");

    for (const w of result.warnings) {
      console.log(`   - ${w}`);
    }
  }

  const finalContent = originalText.endsWith("\n") && !compressed.endsWith("\n") ? compressed + "\n" : compressed;

  mkdirSync(dirname(backupPath), { recursive: true });

  try {
    writeFileSync(backupPath, originalText, { flag: "wx" });
  } catch (error) {
    const e = asProcessError(error);

    if (e.code === "EEXIST") {
      console.log(`Backup file already exists: ${backupPath}`);

      console.log("Another compression of this file may be running concurrently.");

      console.log("Aborting to prevent data loss.");

      return 1;
    }

    throw error;
  }

  const backupReadback = readFileSync(backupPath, "utf8");

  if (backupReadback !== originalText) {
    console.log(`Backup write verification failed: ${backupPath}`);

    console.log("In-memory original differs from on-disk backup. Aborting before touching the input file.");

    try {
      unlinkSync(backupPath);
    } catch {
    }

    return 1;
  }

  writeFileSync(filepath, finalContent);

  console.log(`Compressed: ${filepath}`);

  console.log(`Original:   ${backupPath}`);

  return 0;
}

function main() {
  const args = process.argv.slice(2);
  const confirmed = args.includes("--confirmed");
  const [filepath, backupRoot] = args.filter((a) => a !== "--confirmed");

  if (!filepath || !backupRoot) {
    console.log("Usage: compress.mjs <filepath> <backup-root-dir> [--confirmed]");

    process.exit(1);
  }

  try {
    process.exit(compressFile(filepath, backupRoot, confirmed));
  } catch (error) {
    console.log(`Error: ${errorMessage(error)}`);

    process.exit(1);
  }
}

main();
