import { walkToRoot } from "@shared/scope.js";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import process from "node:process";
import { isRecord } from "../core/guards.js";
import { isFile } from "../tools/probe.js";
import { anyConfigExists, configExists } from "./config-lookup.js";

const YAMLLINT_CONFIG_FILENAMES = [".yamllint", ".yamllint.yaml", ".yamllint.yml"];

/**
 * Faithful port of yamllint's own find_project_config_filepath: starts at the
 * CLI's cwd -- which is always this hook's spawnSync `cwd` (the project root),
 * regardless of which file is being linted, since yamllint has no per-file
 * config resolution -- then walks upward, stopping once the walked dir IS the
 * user's home directory (checked there too, not skipped first) or the
 * filesystem root. A real project config anywhere on that path is always
 * respected; only its total absence triggers the line-length guard below.
 *
 * @param cwd - Project root.
 * @returns True when a yamllint project config governs the run.
 */
export function hasProjectYamllintConfig(cwd: string) {
  let dir = path.resolve(cwd);

  try {
    dir = realpathSync(dir);
  } catch {
  }

  const home = path.resolve(homedir());

  for (;;) {
    if (anyConfigExists(dir, YAMLLINT_CONFIG_FILENAMES)) {
      return true;
    }

    if (dir === home) {
      return false;
    }

    const parent = path.dirname(dir);

    if (parent === dir) {
      return false;
    }

    dir = parent;
  }
}

/**
 * Port of yamllint/cli.py's user-global config lookup (1.38.0):
 * `$YAMLLINT_CONFIG_FILE` (~ expanded) if set, else
 * `$XDG_CONFIG_HOME/yamllint/config`, else `~/.config/yamllint/config`.
 * yamllint uses it when no project config exists, but -d would replace it.
 *
 * @returns True when the user-global yamllint config file exists.
 */
export function hasUserGlobalYamllintConfig() {
  const env = process.env;

  const p = env.YAMLLINT_CONFIG_FILE !== undefined
    ? env.YAMLLINT_CONFIG_FILE.replace(/^~(?=$|\/)/, homedir())
    : path.join(env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"), "yamllint", "config");

  return isFile(p);
}

export const YAMLLINT_NO_LINE_LENGTH_CONFIG_DATA = "{extends: default, rules: {line-length: disable}}";

const STYLELINT_CONFIG_FILENAMES = [
  ".stylelintrc",
  ".stylelintrc.json",
  ".stylelintrc.yaml",
  ".stylelintrc.yml",
  ".stylelintrc.js",
  ".stylelintrc.ts",
  ".stylelintrc.cjs",
  ".stylelintrc.mjs",
  ".config/stylelintrc",
  ".config/stylelintrc.json",
  ".config/stylelintrc.yaml",
  ".config/stylelintrc.yml",
  ".config/stylelintrc.js",
  ".config/stylelintrc.ts",
  ".config/stylelintrc.cjs",
  ".config/stylelintrc.mjs",
  "stylelint.config.js",
  "stylelint.config.ts",
  "stylelint.config.cjs",
  "stylelint.config.mjs",
];

function hasStylelintKey(dir: string) {
  if (!configExists(dir, "package.json")) {
    return false;
  }

  const pkg = path.join(dir, "package.json");

  try {
    const manifest: unknown = JSON.parse(readFileSync(pkg, "utf8"));

    return (isRecord(manifest) ? manifest.stylelint ?? null : null) !== null;
  } catch {
    return true;
  }
}

function stylelintConfigIn(d: string) {
  return anyConfigExists(d, STYLELINT_CONFIG_FILENAMES) || hasStylelintKey(d);
}

export function hasStylelintConfig(fileDir: string, cwd: string) {
  if (walkToRoot(fileDir, stylelintConfigIn) || walkToRoot(cwd, stylelintConfigIn)) {
    return true;
  }

  const home = homedir();

  return [process.env.XDG_CONFIG_HOME || path.join(home, ".config"), path.join(home, "Library", "Preferences")].some((d) => existsSync(path.join(d, "stylelint")));
}
