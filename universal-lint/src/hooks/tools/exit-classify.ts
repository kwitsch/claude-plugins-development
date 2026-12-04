/**
 * Classify a lint-tool exit code into "clean" | "issues" | "skip" (crashed / usage
 * error / config problem -- not a real lint finding). Per-tool contracts verified
 * against each tool's official docs (see the design notes in `.claude/rules/hook-design.md`). Never
 * consulted for checkstyle -- see classifyCheckstyleOutput.
 *
 * @param toolName - Name of the lint tool.
 * @param status - Exit status, null when killed or not spawned.
 * @returns clean, issues, or skip.
 */
export function classifyExit(toolName: string, status: number | null) {
  if (status === null) {
    return "skip";
  }

  switch (toolName) {
    case "shellcheck":
    case "ktlint":
    case "eslint":
    case "oxlint":
    case "ruff":
    case "golangci-lint":
    case "yamllint":
    case "markdownlint-cli2":
    case "markdownlint":
      if (status === 0) {
        return "clean";
      }

      if (status === 1) {
        return "issues";
      }

      return "skip";
    case "go":
      return status === 0 ? "clean" : "issues";
    case "stylelint":
      if (status === 0) {
        return "clean";
      }

      if (status === 2) {
        return "issues";
      }

      return "skip";
    case "tsc":
      if (status === 0) {
        return "clean";
      }

      if (status === 1 || status === 2) {
        return "issues";
      }

      return "skip";
    case "phpstan":
      return status === 0 ? "clean" : "issues";
    case "psalm":
      if (status === 0) {
        return "clean";
      }

      if (status === 2) {
        return "issues";
      }

      return "skip";
    case "cargo-clippy":
    case "cargo":
      return status === 0 ? "clean" : "issues";
    default:
      return "skip";
  }
}

interface CheckstyleVerdict {
  status: "clean" | "issues" | "skip";
  text: string;
}

/**
 * checkstyle prints exactly "Starting audit..." first and "Audit done." last,
 * regardless of violation count or severity -- confirmed against the Main CLI
 * docs. A run that didn't reach "Audit done." didn't complete normally (bad
 * config, exception, kill) -> skip. Otherwise strip both boilerplate lines; what
 * remains is the actual violation text (issues) or nothing (clean).
 *
 * @param stdout - checkstyle's stdout.
 * @returns The verdict and the violation text.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export function classifyCheckstyleOutput(stdout: string): CheckstyleVerdict {
  const lines = String(stdout ?? "").split(/\r?\n/);
  let lastIdx = lines.length - 1;

  while (lastIdx >= 0 && lines[lastIdx].trim() === "") {
    lastIdx--;
  }

  if (lastIdx < 0 || lines[lastIdx].trim() !== "Audit done.") {
    return { status: "skip", text: "" };
  }

  let firstIdx = 0;

  while (firstIdx < lines.length && lines[firstIdx].trim() === "") {
    firstIdx++;
  }

  const skipFirst = firstIdx < lines.length && lines[firstIdx].trim() === "Starting audit...";

  const body = lines
    .slice(skipFirst ? firstIdx + 1 : firstIdx, lastIdx)
    .join("\n")
    .trim();

  return body ? { status: "issues", text: body } : { status: "clean", text: "" };
}
