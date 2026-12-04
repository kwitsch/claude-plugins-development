import type { SpawnSyncReturns } from "node:child_process";
import path from "node:path";
import { hashPath } from "../core/digest.js";
import type { Finding } from "../core/hook-types.js";
import { REGISTRY } from "../core/lang-registry.js";
import type { LangEntry, LintTool } from "../core/lang-registry.js";
import { coalesceProjectCheck } from "../handlers/coalesce.js";
import { chainTarget, planChainLint } from "./chain-plan.js";
import type { ChainPlan } from "./chain-plan.js";
import { classifyCheckstyleOutput, classifyExit } from "./exit-classify.js";
import { buildArgv } from "./lint-args.js";
import { onPath } from "./probe.js";
import { buildSpawnOpts, runLintTool } from "./spawn.js";

const CLIPPY_MISSING_RE = /'cargo-clippy' is not installed for/;

export async function runPlan(plan: ChainPlan, argv: Array<string>, resolved: string, cwd: string) {
  const spawnOpts = buildSpawnOpts(plan.spawnCwd, plan.timeout);

  const result = await runLintTool(plan.tool, argv, spawnOpts, plan.local);

  const next = REGISTRY.rust.chain[REGISTRY.rust.chain.indexOf(plan.tool) + 1];

  if (plan.tool.name !== "cargo-clippy" || !next || result.error || result.signal || result.status === 0 || !CLIPPY_MISSING_RE.test(result.stderr ?? "") || !onPath(next.name)) {
    return { tool: plan.tool, result };
  }

  return { tool: next, result: await runLintTool(next, buildArgv(next, resolved, cwd, plan.manifest, plan.spawnCwd), spawnOpts, null) };
}

export function chainOutcome(tool: LintTool, result: SpawnSyncReturns<string> | null) {
  if (!result || result.error || result.signal) {
    return null;
  }

  let verdict: "clean" | "issues" | "skip";
  let text: string;

  if (tool.classify === "output") {
    const out = classifyCheckstyleOutput(result.stdout);

    verdict = out.status;

    text = out.text;
  } else {
    verdict = classifyExit(tool.name, result.status);

    text = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  }

  return { verdict, text };
}

export async function runChainLint(lang: LangEntry, resolved: string, cwd: string, rel: string, coalesce = false, session = "") {
  const none = NO_CHAIN;
  const plan = planChainLint(lang, resolved, cwd);

  if (!plan) {
    return none;
  }

  const { argv, timeout, spawnCwd, manifest } = plan;
  let tool = plan.tool;

  const spawnTool = async () => {
    const ran = await runPlan(plan, argv, resolved, cwd);

    tool = ran.tool;

    return ran.result;
  };

  const key = coalesce ? (tool.targetsDir ? hashPath(`${tool.name}:${path.dirname(resolved)}`) : manifest ? hashPath(`${tool.name}:${manifest}`) : null) : null;

  const result = key ? await coalesceProjectCheck(key, resolved, timeout, spawnTool, session) : await spawnTool();

  const outcome = chainOutcome(tool, result);

  if (!outcome) {
    return none;
  }

  const target = chainTarget(tool, manifest, cwd, resolved);
  const { verdict, text } = outcome;

  if (verdict === "skip") {
    return none;
  }

  const base = manifest ? path.dirname(manifest) : tool.targetsDir ? path.dirname(resolved) : spawnCwd;

  return { ran: true, finding: verdict === "issues" ? { tool: tool.name, target, text, base } : null };
}

export type ChainResult = { ran: boolean; finding: Finding | null };

export const NO_CHAIN: ChainResult = { ran: false, finding: null };
