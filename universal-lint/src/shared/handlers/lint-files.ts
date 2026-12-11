import { realish } from "@shared/scope.js";
import path from "node:path";
import { resolveTsconfig } from "../config/config-resolve.js";
import { TYPE_CHECK_EXTS } from "../core/lang-registry.js";
import type { LintTool } from "../core/lang-registry.js";
import { MAX_CONTEXT_CHARS } from "../core/limits.js";
import { truncate } from "../core/report-text.js";
import { scopedTarget } from "../edits/target-scope.js";
import { chainTarget, isFileScoped, planChainLint } from "../tools/chain-plan.js";
import type { ChainPlan } from "../tools/chain-plan.js";
import { chainOutcome, runPlan } from "../tools/chain-run.js";
import { fileArg } from "../tools/lint-args.js";
import { chainEntryFor, tscNeeded } from "../tools/lint-pipeline.js";
import { runTypeCheck } from "../tools/type-check.js";
import { debugLine } from "../core/debug.js";

const BATCH_MAX_FILES = 100;

interface LintRoots {
  cwd: string;
}

export interface ScopeRoots {
  cwd: string;
  scratchpad?: string;
  dirs: Map<string, string>;
}

/**
 * Batch entry of the universal-lint skill driver: lint `files` with the hook's own resolution, one chain-tool run per
 * group of files and one tsc run per tsconfig, and return one findings block per run.
 *
 * @remarks
 * Read-only and whole-file: no edit-range gate (`gateFinding` is not called), no `coalesceProjectCheck`. Every file is
 * scoped once with `scopedTarget` against one pre-resolved `realish(cwd)` (no scratchpad exclusion, as the driver
 * never had one); a path listed twice is linted once. Each in-scope file is planned with `chainEntryFor` and
 * `planChainLint` and grouped by tool name, local bin, spawn cwd and argv: file-scoped tools by the argv minus its
 * trailing file target, so files with different config-derived argv (markdownlint/yamllint guards, oxlint `-c`)
 * never share a run; go (`targetsDir`) and cargo (`manifestPath`) by the full argv, one run per package dir or crate
 * without extra targets. A file-scoped group spawns once per chunk of at most `BATCH_MAX_FILES` files with all chunk
 * files appended as targets, through `runLintTool` and the unchanged per-spawn timeout; `chainOutcome` classifies it.
 * An `issues` run becomes the block `universal-lint: <tool> found issues in <targets>:\n<truncate(text)>` (cap MAX_CONTEXT_CHARS times the files of the run; the tsc block keeps MAX_CONTEXT_CHARS), where
 * `<targets>` joins the run's unique per-file targets with `", "` (the file, the package dir, or the crate dir,
 * relative to `cwd`) and names every file of the run, including those the tool found clean.
 * Fail-open per file: a multi-file chunk whose run is a skip verdict, spawn error, signal or timeout is rerun one file at a
 * time with each file's own argv (at most `BATCH_MAX_FILES` single spawns per chunk, each under the unchanged per-spawn
 * timeout); a file whose single run is also a skip contributes nothing. A multi-file chunk whose run ends in a spawn
 * error, signal or timeout is rerun the same way (one batch plus at most BATCH_MAX_FILES single spawns per chunk, so a
 * pathological file costs its own timeout a second time and is then the only file dropped). tsc runs through `runTypeCheck` once per distinct `resolveTsconfig` result, with
 * the group's first file; a file is left out, as in `lintResolved`, when its oxlint run (its chunk or its single
 * rerun) reached a clean or issues verdict with a config whose `options.typeCheck` is true. The tsc block carries the
 * ungated whole-project output once per tsconfig. Any throw drops only the file, chunk or tsconfig group it happened
 * in. Async since F18 (the driver awaits it): still one spawn at a time, each a detached process group killed as a whole on timeout.
 *
 * @param cwd - Project root: scope root, config search root and default spawn cwd.
 * @param files - Absolute or cwd-relative paths to lint, in report order.
 * @returns The findings blocks, chain runs in first-appearance group order followed by tsc runs in tsconfig order;
 *   `[]` when nothing was found or `cwd` cannot be resolved.
 */
export async function lintFilesHandler(cwd: string, files: ReadonlyArray<string>) {
  let roots: LintRoots;

  try {
    roots = { cwd: realish(cwd) };
  } catch {
    return [];
  }

  const scoped = new Set<string>();

  for (const file of files) {
    const s = scopedTarget(cwd, file, undefined, roots);

    if (s) {
      scoped.add(s.fp);
    }
  }

  const oxlintConfigs = new Map<string, string | null>();
  const groups = new Map<string, Array<{ fp: string; plan: ChainPlan }>>();

  for (const fp of scoped) {
    try {
      const { entry, oxlintConfig } = chainEntryFor(fp, cwd);
      const plan = entry ? planChainLint(entry, fp, cwd) : null;

      oxlintConfigs.set(fp, oxlintConfig);

      if (!plan) {
        continue;
      }

      const fileScoped = isFileScoped(plan.tool);
      const key = [plan.tool.name, plan.local ?? "", plan.spawnCwd, ...(fileScoped ? plan.argv.slice(0, -1) : plan.argv)].join("\0");
      const group = groups.get(key);

      if (group) {
        group.push({ fp, plan });
      } else {
        groups.set(key, [{ fp, plan }]);
      }
    } catch (error) {
      debugLine("planning a lint run", error);
    }
  }

  const ran = new Set<string>();
  const chainBlocks: Array<string> = [];

  type Outcome = (NonNullable<ReturnType<typeof chainOutcome>> & { tool: LintTool }) | null;

  const spawnPlan = async (plan: ChainPlan, argv: Array<string>, fp: string) => {
    const { tool, result } = await runPlan(plan, argv, fp, cwd);

    const out = chainOutcome(tool, result);

    return out && { ...out, tool };
  };

  const record = (members: Array<{ fp: string; plan: ChainPlan }>, out: Outcome) => {
    if (!out || out.verdict === "skip") {
      return;
    }

    for (const m of members) {
      ran.add(m.fp);
    }

    if (out.verdict !== "issues") {
      return;
    }

    const { tool } = out;
    const { manifest } = members[0].plan;
    const targets = new Set(members.map(({ fp }) => chainTarget(tool, manifest, cwd, fp)));

    chainBlocks.push(`universal-lint: ${tool.name} found issues in ${[...targets].join(", ")}:\n${truncate(out.text, MAX_CONTEXT_CHARS * members.length)}`);
  };

  for (const group of groups.values()) {
    const { plan } = group[0];
    const fileScoped = isFileScoped(plan.tool);
    const step = fileScoped ? BATCH_MAX_FILES : group.length;

    for (let i = 0; i < group.length; i += step) {
      const chunk = group.slice(i, i + step);

      try {
        const argv = fileScoped ? [...plan.argv.slice(0, -1), ...chunk.map((m) => fileArg(plan.tool, m.fp, plan.spawnCwd))] : plan.argv;

        const out = await spawnPlan(plan, argv, chunk[0].fp);

        if ((!out || out.verdict === "skip") && fileScoped && chunk.length > 1) {
          for (const m of chunk) {
            try {
              record([m], await spawnPlan(m.plan, m.plan.argv, m.fp));
            } catch (error) {
              debugLine("a single-file lint rerun", error);
            }
          }
        } else {
          record(chunk, out);
        }
      } catch (error) {
        debugLine("a lint run", error);
      }
    }
  }

  const tsFirst = new Map<string, string>();

  for (const [fp, oxlintConfig] of oxlintConfigs) {
    try {
      if (!tscNeeded(TYPE_CHECK_EXTS.has(path.extname(fp).toLowerCase()), oxlintConfig, ran.has(fp))) {
        continue;
      }

      const tsconfig = resolveTsconfig(path.dirname(fp), cwd);

      if (tsconfig && !tsFirst.has(tsconfig)) {
        tsFirst.set(tsconfig, fp);
      }
    } catch (error) {
      debugLine("resolving a tsconfig", error);
    }
  }

  const tscBlocks: Array<string> = [];

  for (const fp of tsFirst.values()) {
    try {
      const f = await runTypeCheck(fp, cwd);

      if (f) {
        tscBlocks.push(`universal-lint: ${f.tool} found issues in ${f.target}:\n${truncate(f.text)}`);
      }
    } catch (error) {
      debugLine("a type check", error);
    }
  }

  return [...chainBlocks, ...tscBlocks];
}
