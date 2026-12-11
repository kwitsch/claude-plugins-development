import type { JsonValue } from "claude-code";

function isRecord(v: unknown): v is Record<string, JsonValue> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseJson(text: string) {
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return undefined;
  }
}

function jsonValues(stdout: string) {
  const whole = parseJson(stdout.trim());

  if (whole !== undefined) {
    return [whole.value];
  }

  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .flatMap((line) => {
      const parsed = parseJson(line);

      return parsed === undefined ? [] : [parsed.value];
    });
}

/**
 * Whether `coderabbit auth status --agent` reports an authenticated CLI: an object (or an NDJSON line) with
 * `authenticated === true`, the field CodeRabbit's code-review skill documents.
 *
 * @param stdout - The command's output.
 * @returns True only for that field set to `true`.
 */
export function coderabbitAuthenticated(stdout: string) {
  return jsonValues(stdout).some((v) => isRecord(v) && v["authenticated"] === true);
}

const REMAINING_KEY = /remaining|left|available/i;
const USED_KEY = /used/i;
const LIMIT_KEY = /limit|cap|max|quota|total|allowance/i;

function reviewKey(key: string, scope: boolean) {
  return (scope || /review/i.test(key)) && !/credit/i.test(key);
}

function exhausted(value: unknown, scope: boolean): boolean {
  if (Array.isArray(value)) {
    return value.some((v) => exhausted(v, scope));
  }

  if (!isRecord(value)) {
    return false;
  }

  const counts = Object.entries(value).filter((e): e is [string, number] => typeof e[1] === "number" && reviewKey(e[0], scope));

  if (counts.some(([k, n]) => REMAINING_KEY.test(k) && n <= 0)) {
    return true;
  }

  const used = counts.find(([k]) => USED_KEY.test(k));
  const limit = counts.find(([k, n]) => LIMIT_KEY.test(k) && !USED_KEY.test(k) && n > 0);

  if (used !== undefined && limit !== undefined && used[1] >= limit[1]) {
    return true;
  }

  return Object.entries(value).some(([k, v]) => exhausted(v, reviewKey(k, scope)));
}

export function coderabbitAllowanceLeft(stdout: string) {
  return !jsonValues(stdout).some((v) => exhausted(v, false));
}
