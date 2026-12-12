import { freshMemory } from "../../src/mod/io.ts";
import type { Io, Memory } from "../../src/mod/io.ts";
import type { JevAnswer } from "../../src/mod/jev/answer.ts";
import type { JevInput } from "../../src/mod/jev/request.ts";
import type { prNode } from "./nodes.ts";
import { FX } from "./ticket.fixture.ts";

type NodeComment = { author: { login: string }; body: string; createdAt: string };

const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });

const json = (v: unknown) => ok(JSON.stringify(v));

/** The fake GitHub / Claude Code / jev world of one test; tests change it between ticks. */
export type World = {
  now: number;
  issues: Array<{ number: number; comments: { nodes: Array<NodeComment>; pageInfo?: { hasPreviousPage: boolean } } }>;
  issuePages: Array<Array<unknown>> | undefined;
  closed: Array<unknown>;
  viewComments: Record<number, Array<NodeComment>>;
  branches: Record<string, number>;
  prs: Partial<Record<number, ReturnType<typeof prNode>>>;
  agents: string | null;
  fails: (argv: ReadonlyArray<string>) => boolean;
  reviewer: Awaited<ReturnType<Io["review"]>>;
  reviewerFor: ((argv: ReadonlyArray<string>) => Awaited<ReturnType<Io["review"]>> | undefined) | undefined;
  reviewGate: Promise<void>;
  jev: Array<ReadonlyArray<JevAnswer> | undefined>;
  delivered: boolean;
  dispatchOut: string;
  issueState: Record<number, string>;
  diff: string;
  prState: string;
};

/**
 * An `Io` over a scripted world, a fresh `Memory` bound to repo o/r and viewer `me`, and the records of every call.
 * A failing command (`fails`) exits 1 with stderr `<first three argv words>: boom`.
 *
 * @param over - World overrides.
 * @returns The world, io, memory and records.
 */
export function fakeWorld(over: Partial<World> = {}) {
  const w: World = {
    now: FX.T0,
    issues: [],
    issuePages: undefined,
    closed: [],
    viewComments: {},
    branches: {},
    prs: {},
    agents: "[]",
    fails: () => false,
    reviewer: { stdout: FX.APPROVE },
    reviewerFor: undefined,
    reviewGate: Promise.resolve(),
    jev: [],
    delivered: true,
    dispatchOut: `Started session ${FX.SESSION}`,
    issueState: {},
    prState: "MERGED",
    diff: "diff --git a/x.ts b/x.ts\n+x\n",
    ...over,
  };

  const runs: Array<{ argv: Array<string>; stdin: string | undefined; timeoutMs: number | undefined }> = [];
  const sent: Array<{ sessionId: string; text: string }> = [];
  const jevInputs: Array<JevInput> = [];
  const reviews: Array<{ argv: Array<string>; input: string }> = [];
  const logs: Array<string> = [];
  const draws: Array<number> = [];

  function answer(argv: ReadonlyArray<string>) {
    const [cmd, a1, a2, a3] = argv;

    if (cmd === "claude" && a1 === "agents") {
      return w.agents === null ? { code: 1, stdout: "", stderr: "error: unknown option '--json'" } : ok(w.agents);
    }

    if (cmd === "claude" && a1 === "--worktree") {
      return ok(w.dispatchOut);
    }

    if (cmd === "gh" && a1 === "api" && a2 === "graphql") {
      const query = argv.find((a) => a.startsWith("query=")) ?? "";

      if (query.includes("pullRequest(number")) {
        return json({ data: { repository: { pullRequest: w.prs[Number(argv.find((a) => a.startsWith("n="))?.slice(2))] ?? null } } });
      }

      if (w.issuePages !== undefined && !query.includes("states:CLOSED")) {
        const cursor = argv.find((a) => a.startsWith("after="))?.slice(6);
        const i = cursor === undefined ? 0 : Number(cursor.slice(1));

        return json({ data: { repository: { issues: { pageInfo: { hasNextPage: i + 1 < w.issuePages.length, endCursor: `c${String(i + 1)}` }, nodes: w.issuePages[i] ?? [] } } } });
      }

      return json({ data: { repository: { issues: { nodes: query.includes("states:CLOSED") ? w.closed : w.issues } } } });
    }

    if (cmd === "gh" && a1 === "pr" && a2 === "list") {
      const n = w.branches[argv[argv.indexOf("--head") + 1] ?? ""];

      return json(n === undefined ? [] : [{ number: n, author: { login: FX.VIEWER }, isCrossRepository: false }]);
    }

    if (cmd === "gh" && a1 === "pr" && a2 === "view") {
      return ok(`${w.prState}\n`);
    }

    if (cmd === "gh" && a1 === "pr" && a2 === "diff") {
      return ok(w.diff);
    }

    if (cmd === "gh" && a1 === "issue" && a2 === "view") {
      const n = Number(a3);

      return argv.includes("comments") ? json({ comments: w.viewComments[n] ?? w.issues.find((i) => i.number === n)?.comments.nodes ?? [] }) : json({ state: w.issueState[n] ?? "OPEN" });
    }

    return ok("");
  }

  const io: Io = {
    run: async (argv, init) => {
      runs.push({ argv: [...argv], stdin: init?.stdin, timeoutMs: init?.timeoutMs });

      return w.fails(argv) ? { code: 1, stdout: "", stderr: `${argv.slice(0, 3).join(" ")}: boom` } : answer(argv);
    },
    review: async (argv, input) => {
      reviews.push({ argv: [...argv], input });

      await w.reviewGate;

      return w.reviewerFor?.(argv) ?? w.reviewer;
    },
    send: async (sessionId, text) => {
      sent.push({ sessionId, text });

      return w.delivered ? { isDelivered: true as const } : { isDelivered: false as const, reason: "session not running" };
    },
    jev: async (input) => {
      jevInputs.push(input);

      return w.jev.shift();
    },
    now: async () => w.now,
    log: (text) => {
      logs.push(text);
    },
    draw: () => {
      draws.push(w.now);
    },
  };

  const mem: Memory = freshMemory();

  mem.repo = { ...FX.REPO };
  mem.viewer = FX.VIEWER;
  mem.interactive = true;

  return { w, io, mem, runs, sent, jevInputs, reviews, logs, draws };
}
