import { execFileSync } from "node:child_process";

const CLAUDE_TIMEOUT_MS = 120_000;

const FRONTMATTER_REGEX = /^(---\r?\n.*?\r?\n---\r?\n)(.*)$/s;

const OUTER_FENCE_REGEX = /^\s*(`{3,}|~{3,})[^\n]*\n(.*)\n\1\s*$/s;

export function splitFrontmatter(text: string) {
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

export function callClaude(prompt: string) {
  const result = execFileSync("claude", ["--print", "--model", "sonnet"], {
    input: prompt,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    timeout: CLAUDE_TIMEOUT_MS,
  });

  return stripLlmWrapper(result.trim());
}

export function buildCompressPrompt(original: string) {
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

export function buildFixPrompt(original: string, compressed: string, errors: Array<string>) {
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
