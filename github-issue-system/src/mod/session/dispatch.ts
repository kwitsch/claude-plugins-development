import { cut, printable } from "../text.js";

const NAME_OK = /^[A-Za-z0-9._-]+$/;

const NAME_MAX = 64;

const SLUG_MAX = 24;

const BODY_MAX = 20_000;

/**
 * Whether a session (worktree) name is safe: at most 64 characters of `[A-Za-z0-9._-]`.
 *
 * @param name - The name.
 * @returns True when safe.
 */
export const isSafeName = (name: string) => name.length <= NAME_MAX && NAME_OK.test(name);

/**
 * The background session's name, `gis-<N>-<epoch seconds>`.
 *
 * @param issue - The issue number.
 * @param nowMs - The time, in milliseconds.
 * @returns The name, or undefined when it is not safe.
 */
export function sessionName(issue: number, nowMs: number) {
  const name = `gis-${String(issue)}-${String(Math.floor(nowMs / 1000))}`;

  return isSafeName(name) ? name : undefined;
}

/**
 * The branch slug of an issue title: lowercase, runs of other characters made `-`, trimmed, at most 24 characters cut
 * at a `-`; "issue" when nothing is left.
 *
 * @param title - The issue title.
 * @returns The slug.
 */
export function slugOf(title: string) {
  const s = title.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-+|-+$/g, "");

  if (s.length <= SLUG_MAX) {
    return s === "" ? "issue" : s;
  }

  const head = s.slice(0, SLUG_MAX);
  const dash = head.lastIndexOf("-");

  return s.charAt(SLUG_MAX) === "-" || dash <= 0 ? head : head.slice(0, dash);
}

/**
 * The branch of an issue: `fix/issue-<N>-<slug>-<suffix>` for a bug, else `feat/issue-<N>-<slug>-<suffix>`; the suffix
 * (the dispatch's epoch seconds) keeps a retried issue off the old, closed or merged PR of its earlier branch.
 *
 * @param issue - The issue.
 * @param suffix - The dispatch's epoch seconds.
 * @returns The branch name.
 */
export const branchName = (issue: { number: number; kind: "bug" | "enhancement"; title: string }, suffix: string) => `${issue.kind === "bug" ? "fix" : "feat"}/issue-${String(issue.number)}-${slugOf(issue.title)}-${suffix}`;

/**
 * The prompt of the background session: create the branch, then run build-task headless on the issue.
 *
 * @param issue - The issue (title and body only, never comments).
 * @param branch - The branch.
 * @returns The prompt.
 */
export function sessionPrompt(issue: { number: number; title: string; body: string }, branch: string) {
  const n = String(issue.number);

  return [
    `First, in this fresh worktree, run exactly: git checkout -b "${branch}"`,
    "Then invoke:",
    `/taskflow:build-task --headless --skip-branch-check Resolve GitHub issue #${n}: ${printable(issue.title, false)}. The PR body must contain \`Closes #${n}\`. Push only to ${branch}; never merge the PR, the github-issue-system plugin reviews and merges it. When a message from github-issue-system arrives later with review findings, failed checks or a merge conflict, fix them on the same branch, commit and push; do not open a new PR. Issue text:`,
    cut(issue.body, BODY_MAX),
  ].join("\n");
}

/**
 * The argv that starts the background session.
 *
 * @param name - The session name.
 * @param prompt - The prompt.
 * @returns The argv.
 */
export const dispatchArgv = (name: string, prompt: string) => ["claude", "--worktree", name, "--model", "sonnet", "--effort", "xhigh", "--permission-mode", "auto", "--bg", prompt];
