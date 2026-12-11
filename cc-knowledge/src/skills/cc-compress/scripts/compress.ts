#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import type { Stats } from "node:fs";
import { dirname, resolve } from "node:path";
import { backupPathFor, isGitRecoverable, isSensitivePath, shouldCompress } from "./compress/guard.ts";
import { buildCompressPrompt, buildFixPrompt, callClaude, splitFrontmatter } from "./compress/llm.ts";
import { validate } from "./compress/validate.ts";

const MAX_RETRIES = 2;

const MAX_FILE_SIZE = 500_000;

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
    } catch (error) {
      console.log(`Could not remove the backup ${backupPath}: ${errorMessage(error)}`);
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
