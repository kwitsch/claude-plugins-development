import { cut, printable } from "../text.js";

const CLAIM = /^<!-- github-issue-system:claimed session=([0-9A-Za-z-]+) name=([A-Za-z0-9._-]+) branch=([A-Za-z0-9._/-]+) -->/;

const STUCK_MARKER = "<!-- github-issue-system:stuck -->";

const STUCK_REASON = /stopped working on this issue: ([^\n]*)\. Delete this comment/;

const REVIEW = /^<!-- github-issue-system:review head=([0-9a-f]{7,64}) verdict=(findings|approved) -->/;

/**
 * The claim comment posted right after a successful dispatch.
 *
 * @param sessionId - The background session's id.
 * @param name - The session (worktree) name.
 * @param branch - The branch the session works on.
 * @returns The comment body.
 */
export const claimBody = (sessionId: string, name: string, branch: string) => `<!-- github-issue-system:claimed session=${sessionId} name=${name} branch=${branch} -->\nWorking on this in a background session.`;

/**
 * Reads a claim marker from a comment body: only a marker that heads the body counts, so a quoted marker in a reply does not.
 *
 * @param body - The comment body.
 * @returns The claim, or undefined.
 */
export function parseClaim(body: string) {
  const m = CLAIM.exec(body);

  if (m === null) {
    return undefined;
  }

  const [, sessionId = "", name = "", branch = ""] = m;

  return { sessionId, name, branch };
}

/**
 * The stuck comment: the marker plus the reason (deleting it, with the claim, retries the issue).
 *
 * @param reason - Why the plugin stopped.
 * @returns The comment body.
 */
export const stuckBody = (reason: string) => `${STUCK_MARKER}\ngithub-issue-system stopped working on this issue: ${cut(printable(reason, false), 500)}. Delete this comment and every claim comment of the plugin to retry.`;

/**
 * Reads a stuck marker from a comment body.
 *
 * @param body - The comment body.
 * @returns The reason ("stuck" when none is given), or undefined without a marker.
 */
export function parseStuck(body: string) {
  if (!body.startsWith(STUCK_MARKER)) {
    return undefined;
  }

  return STUCK_REASON.exec(body)?.[1] ?? "stuck";
}

/**
 * The review marker that heads the plugin's PR review body.
 *
 * @param head - The reviewed head SHA.
 * @param verdict - The verdict.
 * @returns The marker line.
 */
export const reviewMarker = (head: string, verdict: "findings" | "approved") => `<!-- github-issue-system:review head=${head} verdict=${verdict} -->`;

/**
 * Reads a review marker from a review body.
 *
 * @param body - The review body.
 * @returns The head and verdict, or undefined.
 */
export function parseReviewMarker(body: string) {
  const m = REVIEW.exec(body);

  if (m === null) {
    return undefined;
  }

  const [, head = "", verdict] = m;

  return { head, verdict: verdict === "approved" ? ("approved" as const) : ("findings" as const) };
}
