import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { URL } from "node:url";
import { nextActionQuestion, singleActionQuestion } from "../src/mod/candidates/actions.ts";
import { effortQuestion, mechanicalQuestion, stepEffortQuestion } from "../src/mod/effort/effort-questions.ts";
import type { Io } from "../src/mod/engine/io.ts";
import type { Answer, Question } from "../src/mod/jev/types.ts";

registerHooks({ resolve: (specifier, context, next) => next(specifier.startsWith(".") && /\/(jevfort|jev-api)\/src\//.test(context.parentURL ?? "") ? specifier.replace(/\.js$/, ".ts") : specifier, context) });

const { withMeanScores } = await import("../../jev-api/src/mcp/median-score.ts");

const { buildCandidates } = await import("../src/mod/candidates/build.ts");

const { noul, score, choice } = await import("../src/mod/jev/answers.ts");

type Prompt = { id: number; label: number; action?: string; prompt: string };

type Delta = { id: number; label: number; request: string; delta: Array<unknown> };

/** One scored item: a prompt in one request shape, or a step delta. */
export type Scored = { id: number; label: number; kind: "main" | "subagent" | "step"; confidence: number; score: number; mechanical: number; single?: number; pick?: string; pickP?: number; action?: string };

const fixture = (name: string) => readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), "utf8");
const CWD = "/home/dev/repos/shop";
const PACKAGE = JSON.stringify({ scripts: { build: "tsdown", test: "vitest run", lint: "oxlint", typecheck: "tsc --noEmit" } });

const projectIo: Partial<Io> = {
  cwd: () => Promise.resolve(CWD),
  stat: () => Promise.resolve({ kind: "file", size: 900, mtimeMs: 0, isLink: false }),
  exists: (path) => Promise.resolve(/\/(\.git|pnpm-lock\.yaml)$/.test(path)),
  read: (path) => Promise.resolve(path.endsWith("/package.json") ? PACKAGE : undefined),
  tools: () => Promise.resolve([]),
  commands: () => Promise.resolve([]),
  storeNames: () => Promise.resolve([]),
  storeSet: () => Promise.resolve(),
};

const trim = (name: string) => process.env[name]?.trim() || undefined;

async function ask(state: unknown, questions: Record<string, Question>) {
  const key = trim("TYPESAFE_API_KEY");
  const url = trim("JEV_URL") ?? `${(trim("TYPESAFE_BASE_URL") ?? "https://api.typesafe.ai").replace(/\/+$/, "")}/v1/systemone`;
  const headers = new Headers({ "Content-Type": "application/json" });

  if (key && /^https:/i.test(url)) {
    headers.set("Authorization", `Bearer ${key}`);
  }

  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ model: trim("TYPESAFE_DEFAULT_MODEL") ?? "jev-latest", state: JSON.stringify(state), questions }), signal: AbortSignal.timeout(30_000) });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  }

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a developer script; a malformed answer fails below
  return JSON.parse(withMeanScores(await res.text())) as { model: string; answers: Record<string, Answer> };
}

function scored(answers: Record<string, Answer>, id: string) {
  const answer = score(answers, id);

  if (!answer) {
    throw new Error(`no score for ${id}`);
  }

  return { confidence: answer.confidence, score: answer.score };
}

async function mainLoop(p: Prompt) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the candidate build reads only these members
  const candidates = await buildCandidates(projectIo as Io, p.prompt, [], [], 0);

  const { model, answers } = await ask({ request: p.prompt, recent: [], cwd: CWD }, { next_action: nextActionQuestion(candidates), effort: effortQuestion, mechanical: mechanicalQuestion, single_action: singleActionQuestion });

  const next = choice(answers, "next_action");
  const item: Scored = { id: p.id, label: p.label, kind: "main", ...scored(answers, "effort"), mechanical: noul(answers, "mechanical") ?? 0, single: noul(answers, "single_action") ?? 0, pick: next?.choice ?? "", pickP: next?.probabilities[next.choice] ?? 0, action: p.action };

  return { model, item };
}

async function subagent(p: Prompt) {
  const { model, answers } = await ask({ request: p.prompt, recent: [], cwd: "/srv/app" }, { effort: effortQuestion, mechanical: mechanicalQuestion });

  const item: Scored = { id: p.id, label: p.label, kind: "subagent", ...scored(answers, "effort"), mechanical: noul(answers, "mechanical") ?? 0 };

  return { model, item };
}

async function step(d: Delta) {
  const { model, answers } = await ask({ request: d.request, recent: d.delta, cwd: CWD, effort: "medium", delta: d.delta }, { step_effort: stepEffortQuestion });

  const item: Scored = { id: d.id, label: d.label, kind: "step", ...scored(answers, "step_effort"), mechanical: 0 };

  return { model, item };
}

/**
 * Scores the labelled corpora on the configured Jev endpoint, in the request shapes the mod sends. One request at a time:
 * the endpoint is deterministic and serial, so parallel requests only wait.
 *
 * @param quick - Leaves out the main-loop shape (its candidates make it the slow part).
 * @returns The model that answered and the scored items.
 */
export async function measure(quick: boolean) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked-in fixture
  const prompts = JSON.parse(fixture("effort-prompts.json")) as Array<Prompt>;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked-in fixture
  const deltas = JSON.parse(fixture("step-deltas.json")) as Array<Delta>;
  const shapes = quick ? [subagent] : [mainLoop, subagent];
  const jobs = [...shapes.flatMap((shape) => prompts.map((p) => () => shape(p))), ...deltas.map((d) => () => step(d))];
  const models = new Set<string>();
  const items: Array<Scored> = [];

  for (const job of jobs) {
    const { model, item } = await job();

    models.add(model);

    items.push(item);
  }

  return { model: [...models].join(", "), items };
}
