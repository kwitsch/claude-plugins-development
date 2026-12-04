import path from "node:path";
import { resolveCargoManifest, resolveCheckstyleConfig } from "../config/config-resolve.js";
import { hasMarkdownlintRc, hasProjectMarkdownlintConfig, markdownlintNoLineLengthConfigPath } from "../config/markdownlint-config.js";
import { hasProjectYamllintConfig, hasUserGlobalYamllintConfig, YAMLLINT_NO_LINE_LENGTH_CONFIG_DATA } from "../config/tool-config.js";
import type { LintTool } from "../core/lang-registry.js";

/**
 * Build the argv for a chain tool: fixed bare args, an optional -c <config> for
 * checkstyle or -d/--config line-length guards for yamllint/markdownlint, then
 * the target (the file, or its directory for targetsDir tools) last.
 * `manifest` is an optional precomputed resolveCargoManifest result -- passing
 * it lets a caller that already resolved the manifest (runChainLint's gate)
 * avoid a second directory walk; when omitted (e.g. direct unit-test calls)
 * it's resolved here as before.
 *
 * @param tool - Chain entry.
 * @param resolvedFile - Absolute path of the edited file.
 * @param cwd - Project root.
 * @param manifest - Precomputed resolveCargoManifest result, to skip a second walk.
 * @param spawnCwd - The cwd the tool is spawned in (classic markdownlint reads its configs from there); defaults to `cwd`.
 * @returns The tool's argv, target last (none for manifestPath tools).
 */
export function buildArgv(tool: LintTool, resolvedFile: string, cwd: string, manifest?: string | null, spawnCwd: string = cwd) {
  const dir = path.dirname(resolvedFile);
  const argv = tool.args.slice();

  if (tool.needsCheckstyleConfig) {
    argv.push("-c", resolveCheckstyleConfig(dir, cwd) ?? "/google_checks.xml");
  }

  if (tool.guardYamlLineLength && !hasProjectYamllintConfig(cwd) && !hasUserGlobalYamllintConfig()) {
    argv.push("-d", YAMLLINT_NO_LINE_LENGTH_CONFIG_DATA);
  }

  if (tool.guardMarkdownLineLength && !(tool.name === "markdownlint" ? hasMarkdownlintRc(spawnCwd) : hasProjectMarkdownlintConfig(dir))) {
    argv.push("--config", markdownlintNoLineLengthConfigPath());
  }

  if (tool.manifestPath) {
    const resolved = manifest !== undefined ? manifest : resolveCargoManifest(dir, cwd);

    if (resolved) {
      const sep = argv.indexOf("--");

      argv.splice(sep === -1 ? argv.length : sep, 0, "--manifest-path", resolved);
    }

    return argv;
  }

  argv.push(tool.targetsDir ? dir : fileArg(tool, resolvedFile, spawnCwd));

  return argv;
}

export function fileArg(tool: Pick<LintTool, "name">, fp: string, spawnCwd: string) {
  if (tool.name === "yamllint") {
    return `./${path.relative(spawnCwd, fp)}`;
  }

  return tool.name === "markdownlint-cli2" ? `:${fp}` : fp;
}
