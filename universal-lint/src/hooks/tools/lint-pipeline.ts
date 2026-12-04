import { walkToRoot } from "@shared/scope.js";
import path from "node:path";
import { anyConfigExists } from "../config/config-lookup.js";
import { ESLINT_CONFIG_FILENAMES, oxlintConfigTypeChecks, resolveOxlintConfig } from "../config/config-resolve.js";
import { hasStylelintConfig } from "../config/tool-config.js";
import type { Finding } from "../core/hook-types.js";
import { EXT_MAP, REGISTRY, TYPE_CHECK_EXTS } from "../core/lang-registry.js";
import { gateFinding } from "../edits/finding-gate.js";
import { NO_CHAIN, runChainLint } from "./chain-run.js";
import type { ChainResult } from "./chain-run.js";
import { runTypeCheck } from "./type-check.js";

export function chainEntryFor(resolved: string, cwd: string) {
  const ext = path.extname(resolved).toLowerCase();
  const lang = EXT_MAP[ext];
  const oxlintConfig = lang === "jsts" ? resolveOxlintConfig(path.dirname(resolved), cwd) : null;
  const noJstsConfig = lang === "jsts" && !oxlintConfig && !walkToRoot(path.dirname(resolved), (d) => anyConfigExists(d, ESLINT_CONFIG_FILENAMES));
  const noCssConfig = lang === "css" && !hasStylelintConfig(path.dirname(resolved), cwd);

  if (!lang || noJstsConfig || noCssConfig) {
    return { entry: null, oxlintConfig };
  }

  const entry = oxlintConfig ? { chain: REGISTRY.oxlint.chain.map((t) => ({ ...t, args: [...t.args, "-c", oxlintConfig] })) } : REGISTRY[lang];

  return { entry, oxlintConfig };
}

export function tscNeeded(typeCheckEligible: boolean, oxlintConfig: string | null, chainRan: boolean) {
  return typeCheckEligible && !(oxlintConfig !== null && chainRan && oxlintConfigTypeChecks(oxlintConfig));
}

export async function lintResolved(resolved: string, cwd: string, ranges: Array<[number, number]> | null, hookEventName: string, session = "") {
  const rel = path.relative(cwd, resolved);
  const coalesce = hookEventName === "FileChanged";
  const ext = path.extname(resolved).toLowerCase();
  const typeCheckEligible = TYPE_CHECK_EXTS.has(ext);
  const { entry, oxlintConfig } = chainEntryFor(resolved, cwd);

  const chainP: Promise<ChainResult> = entry ? runChainLint(entry, resolved, cwd, rel, coalesce, session) : Promise.resolve(NO_CHAIN);
  let chain: ChainResult;
  let tsResult: Finding | null = null;

  if (tscNeeded(typeCheckEligible, oxlintConfig, true)) {
    [chain, tsResult] = await Promise.all([chainP, runTypeCheck(resolved, cwd, coalesce, session)]);
  } else {
    chain = await chainP;

    if (tscNeeded(typeCheckEligible, oxlintConfig, chain.ran)) {
      tsResult = await runTypeCheck(resolved, cwd, coalesce, session);
    }
  }

  const findings: Array<Finding> = [];

  if (chain.finding) {
    findings.push(chain.finding);
  }

  if (tsResult) {
    findings.push(tsResult);
  }

  return findings.flatMap((f) => {
    const g = gateFinding(f, ranges, resolved);

    return g ? [g] : [];
  });
}
