import { handleClaimed } from "./claimed.js";
import { ghJson, graphqlArgv, nextCursor } from "./github/gh.js";
import { eligible, order, readClosedClaims, readIssues } from "./github/issues.js";
import type { Claim, Issue } from "./github/issues.js";
import { at } from "./github/json.js";
import type { Repo } from "./github/json.js";
import type { PrStatus } from "./github/pr.js";
import { CLOSED_QUERY, ISSUES_QUERY } from "./github/queries.js";
import type { Io, Memory } from "./io.js";
import { LIMITS } from "./limits.js";
import { cleanupSession, retryCleanups } from "./merge.js";
import { ticketsMarkdown } from "./pane.js";
import type { TicketRow } from "./pane.js";
import { ticketPhase } from "./phase.js";
import type { TicketState } from "./phase.js";
import { priorityOf, priorityRequest } from "./rating/priority.js";
import { parseAgents, shortId } from "./session/agents.js";
import { dispatchIssue } from "./session/launch.js";
import { cut, messageOf } from "./text.js";
import { probeCopilot, probeGh } from "./tools/probe.js";
import { toolsLine } from "./tools/state.js";
import { capMap } from "./tracked.js";

async function readSessions(io: Io) {
  const r = await io.run(["claude", "agents", "--json"], { timeoutMs: LIMITS.CALL_TIMEOUT_MS });

  const sessions = r.code === 0 ? parseAgents(r.stdout) : null;

  if (sessions === null) {
    io.log(`claude agents --json gave no session list (exit ${String(r.code)}): session state unknown this tick`);
  }

  return sessions;
}

const rowOf = (issue: Issue, rank: number, state: TicketState, pr?: PrStatus) => ({ number: issue.number, title: issue.title, url: issue.url, phase: state.phase, detail: state.detail, prNumber: pr?.number, prUrl: pr?.url, rank }) satisfies TicketRow;

function mergedRows(mem: Memory) {
  const rows: Array<TicketRow> = [];

  for (const [id, m] of mem.merged) {
    const failed = !mem.removed.has(id) && (mem.cleanupTries.get(id) ?? 0) >= LIMITS.MAX_CLEANUP_TRIES;

    rows.push({ number: m.issue, title: m.title, url: m.url, phase: failed ? "attention" : "merged", detail: failed ? `cleanup failed: run claude rm ${shortId(id)}` : undefined, prNumber: m.prNumber, prUrl: m.prUrl, rank: Number.MAX_SAFE_INTEGER });
  }

  return rows;
}

async function sweep(io: Io, mem: Memory, repo: Repo) {
  const closed = readClosedClaims(await ghJson(io, graphqlArgv(CLOSED_QUERY, { owner: repo.owner, name: repo.name, login: mem.viewer })), mem.viewer);

  for (const c of closed) {
    const id = c.claim.sessionId;

    if (mem.sessions?.has(id) === true && !mem.removed.has(id) && !mem.cleanupTries.has(id)) {
      await cleanupSession(io, mem, id);
    }
  }
}

async function rate(io: Io, mem: Memory, issues: ReadonlyArray<Issue>, rows: ReadonlyArray<TicketRow>) {
  const listed = new Set(rows.flatMap((r) => (r.phase === "merged" || r.phase === "stuck" ? [] : [r.number])));
  let asked = 0;

  for (const issue of issues) {
    if (asked >= LIMITS.PRIORITY_PER_TICK) {
      break;
    }

    if (!listed.has(issue.number) || mem.priorities.has(issue.number)) {
      continue;
    }

    asked += 1;

    capMap(mem.priorities, issue.number, priorityOf(issue, await io.jev(priorityRequest(issue), ["choice"])));
  }
}

function fresh(mem: Memory, gen: number) {
  if (mem.gen !== gen) {
    throw new Error("stopped during the tick");
  }
}

async function readAllIssues(io: Io, mem: Memory, repo: Repo) {
  const all: Array<Issue> = [];
  let after: string | undefined;

  for (let page = 0; page < LIMITS.MAX_ISSUE_PAGES; page++) {
    const base = { owner: repo.owner, name: repo.name, login: mem.viewer };

    const json = await ghJson(io, graphqlArgv(ISSUES_QUERY, after === undefined ? base : { ...base, after }));

    all.push(...readIssues(json, mem.viewer));

    after = nextCursor(at(json, "data", "repository", "issues"));

    if (after === undefined) {
      break;
    }
  }

  return all;
}

const holdsSlot = (mem: Memory, sessionId: string) => {
  if (mem.sessions === null) {
    return true;
  }

  const status = mem.sessions.get(sessionId);

  return status === "busy" || status === "waiting";
};

function strayError(mem: Memory) {
  const lost = [...mem.cleanupTries].filter(([id, tries]) => tries >= LIMITS.MAX_CLEANUP_TRIES && !mem.removed.has(id) && !mem.merged.has(id));

  return lost.length === 0 ? undefined : `cleanup failed: run ${lost.map(([id]) => `claude rm ${shortId(id)}`).join(", ")}`;
}

async function claimedOne(io: Io, mem: Memory, issue: Issue, claim: Claim, now: number) {
  try {
    return await handleClaimed(io, mem, issue, claim, now);
  } catch (error) {
    // WARNING: one failing ticket must not stop the others, and a failure is never a reason to post a stuck marker.
    const text = cut(messageOf(error), 200);

    io.log(`ticket #${String(issue.number)} failed: ${text}`);

    return { state: ticketPhase("attention", `error: ${text}`), pr: undefined as PrStatus | undefined, review: undefined as Promise<void> | undefined };
  }
}

async function ticketRows(io: Io, mem: Memory, issues: ReadonlyArray<Issue>, now: number, reviews: Array<Promise<void>>, gen: number) {
  const rows: Array<TicketRow> = [];
  let active = 0;

  for (const [rank, issue] of issues.entries()) {
    if (issue.claim === undefined) {
      continue;
    }

    fresh(mem, gen);

    const r = await claimedOne(io, mem, issue, issue.claim, now);

    fresh(mem, gen);

    if (r.review !== undefined) {
      reviews.push(r.review);
    }

    if (r.state.phase !== "merged" && (r.state.phase !== "stuck" || holdsSlot(mem, issue.claim.sessionId))) {
      active += 1;
    }

    rows.push(rowOf(issue, rank, r.state, r.pr));
  }

  for (const [rank, issue] of issues.entries()) {
    if (issue.claim !== undefined) {
      continue;
    }

    fresh(mem, gen);

    const failed = mem.failedDispatch.get(issue.number);

    if (issue.stuck !== undefined) {
      rows.push(rowOf(issue, rank, ticketPhase("stuck", issue.stuck)));
    } else if (issue.partial) {
      rows.push(rowOf(issue, rank, ticketPhase("attention", "too many comments to read the claim marker")));
    } else if (failed !== undefined) {
      rows.push(rowOf(issue, rank, ticketPhase("attention", failed)));
    } else if (eligible(issue) && active < LIMITS.MAX_SESSIONS) {
      const d = await dispatchIssue(io, mem, issue);

      fresh(mem, gen);

      active += d.claimed ? 1 : 0;

      rows.push(rowOf(issue, rank, d.state));
    } else if (eligible(issue)) {
      rows.push(rowOf(issue, rank, ticketPhase("queued")));
    }
  }

  return rows;
}

function draw(io: Io, mem: Memory) {
  mem.paneText = ticketsMarkdown({ repo: mem.repo?.nameWithOwner ?? "", on: mem.timerCancel !== undefined, lastTick: mem.lastTick, error: mem.lastError ?? strayError(mem), tools: toolsLine(mem.tools, mem.lastTick ?? 0) }, mem.rows);

  io.draw();
}

/**
 * One orchestrator pass: session list (3), pending cleanups (0), issues (1), claimed tickets with their PRs (2, 4),
 * dispatch (5), sweep (6), priorities (7), draw (8). A failing `gh` call ends the pass with `mem.lastError` set; the
 * previous rows stay. Never runs twice at once.
 *
 * @param io - The io.
 * @param mem - The memory.
 * @returns The review jobs started in this pass (they run on after it).
 */
export async function runTick(io: Io, mem: Memory) {
  const reviews: Array<Promise<void>> = [];
  const repo = mem.repo;

  if (mem.ticking || repo === undefined) {
    return { reviews };
  }

  mem.ticking = true;

  const gen = mem.gen;

  try {
    const now = await io.now();

    fresh(mem, gen);

    mem.lastTick = now;

    await probeCopilot(io, mem);

    if (!(await probeGh(io, mem))) {
      throw new Error(`gh is unavailable${mem.tools.ghDetail === "" ? "" : `: ${mem.tools.ghDetail}`}`);
    }

    fresh(mem, gen);

    const sessions = await readSessions(io);

    fresh(mem, gen);

    mem.sessions = sessions;

    await retryCleanups(io, mem);

    fresh(mem, gen);

    const issues = (await readAllIssues(io, mem, repo)).sort(order);

    fresh(mem, gen);

    const rows = await ticketRows(io, mem, issues, now, reviews, gen);

    if (mem.sessions !== null) {
      await sweep(io, mem, repo);
    }

    fresh(mem, gen);

    await rate(io, mem, issues, rows);

    fresh(mem, gen);

    const mergedIssues = new Set([...mem.merged.values()].map((m) => m.issue));

    mem.rows = [...rows.filter((r) => !mergedIssues.has(r.number)), ...mergedRows(mem)].map((r) => ({ ...r, priority: r.phase === "merged" ? undefined : mem.priorities.get(r.number) }));
    mem.lastError = undefined;
  } catch (error) {
    if (mem.gen !== gen) {
      io.log("tick abandoned: the module was stopped or restarted");

      return { reviews };
    }

    mem.lastError = cut(messageOf(error), 300);

    io.log(`tick stopped: ${mem.lastError}`);
  }

  mem.ticking = false;

  draw(io, mem);

  return { reviews };
}
