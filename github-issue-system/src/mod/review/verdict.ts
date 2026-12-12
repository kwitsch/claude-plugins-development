import { isRecord } from "../text.js";

/** One reviewer finding. */
export type Finding = { path: string; line: number | null; severity: "blocker" | "major" | "minor"; body: string };

const SEVERITIES = ["blocker", "major", "minor"] as const;

function topLevelObjects(text: string) {
  const spans: Array<string> = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }

      continue;
    }

    if (ch === "\"" && depth > 0) {
      inString = true;
    } else if (ch === "{") {
      if (depth === 0) {
        start = i;
      }

      depth += 1;
    } else if (ch === "}" && depth > 0) {
      depth -= 1;

      if (depth === 0) {
        spans.push(text.slice(start, i + 1));
      }
    }
  }

  return spans;
}

function readFinding(v: unknown) {
  if (!isRecord(v)) {
    return undefined;
  }

  const body = v["body"];
  const severity = SEVERITIES.find((s) => s === v["severity"]);
  const path = v["path"];
  const line = v["line"];

  if (typeof body !== "string" || body.trim() === "" || severity === undefined) {
    return undefined;
  }

  return { path: typeof path === "string" ? path : "", line: typeof line === "number" && Number.isInteger(line) ? line : null, severity, body } satisfies Finding;
}

/**
 * Reads the reviewer's verdict: the last balanced top-level JSON object of its output, validated strictly.
 *
 * @param stdout - The reviewer's output.
 * @returns The summary and findings, or undefined for anything unusable.
 */
export function parseReview(stdout: string) {
  const last = topLevelObjects(stdout).at(-1);

  if (last === undefined) {
    return undefined;
  }

  let raw: unknown;

  try {
    raw = JSON.parse(last);
  } catch {
    return undefined;
  }

  if (!isRecord(raw)) {
    return undefined;
  }

  const list: unknown = raw["findings"];

  if (!Array.isArray(list)) {
    return undefined;
  }

  const read = list.map((f: unknown) => readFinding(f));

  if (read.some((f) => f === undefined)) {
    return undefined;
  }

  const summary = raw["summary"];

  return { summary: typeof summary === "string" ? summary : "", findings: read.filter((f): f is Finding => f !== undefined) };
}
