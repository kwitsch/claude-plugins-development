import { isRecord } from "../text.js";

/** One reviewer finding. */
export type Finding = { path: string; line: number | null; severity: "blocker" | "major" | "minor"; body: string };

const SEVERITIES = ["blocker", "major", "minor"] as const;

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
 * Reads the reviewer's verdict: the last JSON object of its output that parses with the expected shape, validated strictly.
 *
 * @param stdout - The reviewer's output.
 * @returns The summary and findings, or undefined for anything unusable.
 */
export function parseReview(stdout: string) {
  for (let i = stdout.lastIndexOf("{"); i >= 0; i = i > 0 ? stdout.lastIndexOf("{", i - 1) : -1) {
    const parsed = readVerdict(stdout.slice(i));

    if (parsed !== undefined) {
      return parsed;
    }
  }

  return undefined;
}

function objectEnd(text: string) {
  let depth = 0;
  let inString = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inString) {
      if (c === "\\") {
        i++;
      } else if (c === "\"") {
        inString = false;
      }
    } else if (c === "\"") {
      inString = true;
    } else if (c === "{") {
      depth++;
    } else if (c === "}" && --depth === 0) {
      return i;
    }
  }

  return -1;
}

function readVerdict(suffix: string) {
  const end = objectEnd(suffix);

  if (end < 0) {
    return undefined;
  }

  let raw: unknown;

  try {
    raw = JSON.parse(suffix.slice(0, end + 1));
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
