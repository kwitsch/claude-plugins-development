import type { JevAnswer } from "../jev/answer.js";
import { jevInput } from "../jev/request.js";
import type { Finding } from "../review/verdict.js";
import { cut } from "../text.js";

/** The probability a jev choice needs, as the highest option, to count. */
export const JEV_TOP = 0.7;

/** At most this many `major`/`minor` findings are rated per review. */
export const MAX_RATED = 10;

/** A finding with its rating: blocking or a note, rated by jev or by rule. */
export type RatedFinding = Finding & { blocking: boolean; source: "jev" | "rule" };

const CRITERIA = {
  blocking: "the change is incorrect, insecure, misses an issue requirement or breaks tests; it must be fixed before merge",
  minor: "an improvement or nit; the change is correct without it",
};

const ratable = (f: Finding) => f.severity !== "blocker";

const where = (f: Finding) => (f.line === null ? f.path : `${f.path}:${String(f.line)}`);

/**
 * jev's choice when its probability is at least `JEV_TOP` and the highest of all options.
 *
 * @param a - One jev answer.
 * @returns The confident choice, or undefined.
 */
export function topChoice(a: JevAnswer | undefined) {
  if (a?.type !== "choice") {
    return undefined;
  }

  const p = a.probabilities[a.choice];
  const highest = Object.entries(a.probabilities).every(([k, v]) => k === a.choice || v < p);

  return p !== undefined && p >= JEV_TOP && highest ? a.choice : undefined;
}

/**
 * One jev request rating the first `MAX_RATED` `major`/`minor` findings blocking or minor.
 *
 * @param title - The issue title.
 * @param summary - The reviewer's summary.
 * @param findings - All findings.
 * @returns The jev input, or undefined when nothing is to rate.
 */
export function severityRequest(title: string, summary: string, findings: ReadonlyArray<Finding>) {
  const asked = findings.filter(ratable).slice(0, MAX_RATED);

  if (asked.length === 0) {
    return undefined;
  }

  return jevInput(
    cut(`Issue: ${title}\n\nReview summary: ${summary}`, 2000),
    asked.map((f) => ({ type: "choice" as const, instructions: cut(`Rate this code review finding. ${where(f)} (reviewer severity ${f.severity}): ${f.body}`, 1000), criteria: CRITERIA })),
  );
}

/**
 * Rates findings, fail closed: a finding is a note only when jev confidently chose `minor`; blockers, findings beyond
 * `MAX_RATED` and every finding without a confident answer are blocking.
 *
 * @param findings - All findings, in reviewer order.
 * @param answers - jev's answers to `severityRequest`, or undefined.
 * @returns The rated findings.
 */
export function rateFindings(findings: ReadonlyArray<Finding>, answers: ReadonlyArray<JevAnswer> | undefined) {
  let k = 0;
  const rated: Array<RatedFinding> = [];

  for (const f of findings) {
    if (!ratable(f)) {
      rated.push({ ...f, blocking: true, source: "rule" });

      continue;
    }

    const i = k;

    k += 1;

    const choice = i < MAX_RATED ? topChoice(answers?.[i]) : undefined;

    rated.push(choice === undefined ? { ...f, blocking: true, source: "rule" } : { ...f, blocking: choice !== "minor", source: "jev" });
  }

  return rated;
}
