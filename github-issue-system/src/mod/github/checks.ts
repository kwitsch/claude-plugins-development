const FAILED = new Set(["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "ERROR"]);

/** A PR review node as the verdict reads it. */
export type ReviewNode = { author?: { login?: string } | null; state?: string; commit?: { oid?: string } | null };

/** A status-check rollup context (`CheckRun` or `StatusContext`). */
export type ContextNode = { __typename?: string; name?: string; context?: string; status?: string; conclusion?: string | null; state?: string };

/**
 * The latest decisive review per reviewer: COMMENTED does not change a verdict, DISMISSED clears it.
 *
 * @param reviews - The review nodes, oldest first.
 * @param headOid - The PR's head SHA.
 * @returns Whether any approval stands (and on head), and who requests changes.
 */
export function reviewVerdict(reviews: ReadonlyArray<ReviewNode>, headOid: string) {
  const latest = new Map<string, ReviewNode>();

  for (const r of reviews) {
    const who = r.author?.login ?? "ghost";

    if (r.state === "APPROVED" || r.state === "CHANGES_REQUESTED") {
      latest.set(who, r);
    } else if (r.state === "DISMISSED") {
      latest.delete(who);
    }
  }

  const all = [...latest.values()];
  const approvals = all.filter((r) => r.state === "APPROVED");

  return {
    approved: approvals.length > 0,
    approvedOnHead: approvals.some((r) => r.commit?.oid === headOid),
    changesRequestedBy: all.flatMap((r) => (r.state === "CHANGES_REQUESTED" ? [r.author?.login ?? "ghost"] : [])),
  };
}

/**
 * Pending and failed checks of a rollup, without the context named `ignore` (the plugin's own review status).
 *
 * @param contexts - The rollup contexts.
 * @param ignore - The context to leave out.
 * @returns The names of pending and failed checks.
 */
export function checkSummary(contexts: ReadonlyArray<ContextNode>, ignore: string) {
  const pending: Array<string> = [];
  const failed: Array<string> = [];

  for (const c of contexts) {
    const label = c.name !== undefined && c.name !== "" ? c.name : (c.context ?? "");

    if (label === ignore) {
      continue;
    }

    if (c.__typename === "CheckRun") {
      if (c.status !== "COMPLETED") {
        pending.push(label);
      } else if (FAILED.has(c.conclusion ?? "")) {
        failed.push(label);
      }
    } else if (c.state === "PENDING" || c.state === "EXPECTED") {
      pending.push(label);
    } else if (FAILED.has(c.state ?? "")) {
      failed.push(label);
    }
  }

  return { pending, failed };
}
