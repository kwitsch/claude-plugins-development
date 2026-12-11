import { walkToRoot } from "@shared/scope.js";
import { existsSync } from "node:fs";
import path from "node:path";
import { resolveEditorconfig } from "./editorconfig.js";
import { BUNDLED_PLUGIN_LOADERS, bundledPluginsFor, isPluginEntry, resolveConfigPlugins } from "./prettier-plugins.js";
import { debug, parseJsonObject, readTextIfReadable } from "./util.js";
import { prettier } from "./vendor/index.js";

/** The config file names prettier searches for, from a file's directory up to the filesystem root. */
export const PRETTIER_CONFIG_FILENAMES = [
  ".prettierrc",
  ".prettierrc.json",
  ".prettierrc.yml",
  ".prettierrc.yaml",
  ".prettierrc.json5",
  ".prettierrc.js",
  "prettier.config.js",
  ".prettierrc.ts",
  "prettier.config.ts",
  ".prettierrc.mjs",
  "prettier.config.mjs",
  ".prettierrc.mts",
  "prettier.config.mts",
  ".prettierrc.cjs",
  "prettier.config.cjs",
  ".prettierrc.cts",
  "prettier.config.cts",
  ".prettierrc.toml",
];

const projectConfigCache = new Map<string, boolean>();

/**
 * Whether a prettier project config governs a directory: one of prettier's config files, or a top-level `prettier`
 * key in `package.json` or `package.yaml` (the latter by a line-anchored regex: no YAML parser is bundled here).
 * Walks to the filesystem root, as prettier's own search does. Existence only, cached per directory.
 *
 * @param fileDir - The directory of the file being formatted.
 * @returns True when a config was found.
 */
export function hasPrettierProjectConfig(fileDir: string) {
  const cached = projectConfigCache.get(fileDir);

  if (cached !== undefined) {
    return cached;
  }

  const result = walkToRoot(fileDir, (dir) => {
    if (PRETTIER_CONFIG_FILENAMES.some((name) => existsSync(path.join(dir, name)))) {
      return true;
    }

    const pkg = parseJsonObject(readTextIfReadable(path.join(dir, "package.json")));

    if (pkg !== undefined && Object.hasOwn(pkg, "prettier")) {
      return true;
    }

    if (/^prettier\s*:/m.test(readTextIfReadable(path.join(dir, "package.yaml")) ?? "")) {
      return true;
    }

    return false;
  });

  projectConfigCache.set(fileDir, result);

  return result;
}

/**
 * JSON and YAML only: whether prettier's default 80 columns would apply to a project that never asked for a line
 * length, that is, no prettier project config and no `.editorconfig` `max_line_length` governs the file. Both walks
 * are unbounded, like prettier's own.
 *
 * @param file - The file being formatted.
 * @param cwd - The project base.
 * @returns True when `printWidth` should be lifted.
 */
export function shouldOverridePrintWidth(file: string, cwd: string) {
  if (hasPrettierProjectConfig(path.dirname(file))) {
    return false;
  }

  const ec = resolveEditorconfig(file, cwd, { unbounded: true });

  return !(ec.found && typeof ec.props.max_line_length === "number");
}

/**
 * Formats a whole source text with the bundled prettier and the project's config. Never clears prettier's config
 * cache (see {@link clearPrettierConfigCaches}).
 *
 * @param src - The source text.
 * @param filePath - The absolute path of the file it will be written to.
 * @param cwd - The project base.
 * @param lang - The language key.
 * @returns The formatted text; `src` unchanged when a plugin the project's config names cannot be resolved.
 */
export async function formatInProcess(src: string, filePath: string, cwd: string, lang: string) {
  const config: prettier.Options = { ...(await prettier.resolveConfig(filePath, { editorconfig: true })) };

  let projectPlugins: NonNullable<prettier.Options["plugins"]> = [];

  if (Array.isArray(config.plugins)) {
    const resolved = resolveConfigPlugins(config.plugins, cwd);

    if (resolved === null) {
      return src;
    }

    projectPlugins = resolved.filter(isPluginEntry);
  }

  if ((lang === "json" || lang === "yaml") && !Number.isFinite(config.printWidth ?? Number.NaN) && shouldOverridePrintWidth(filePath, cwd)) {
    config.printWidth = 99_999;
  }

  const bundled = await Promise.all(bundledPluginsFor(lang, src).map((name) => BUNDLED_PLUGIN_LOADERS[name]()));

  return await prettier.format(src, { ...config, plugins: [...projectPlugins, ...bundled], filepath: filePath });
}

/**
 * Drops prettier's cached config and this module's project-config answers. Called once a config file written through
 * Write/Edit has landed on disk, never per format. Leaves the ignore cache alone: a config write cannot change what
 * is ignored.
 */
export function clearPrettierConfigCaches() {
  projectConfigCache.clear();

  prettier.clearConfigCache().catch((error: unknown) => {
    debug(`prettier.clearConfigCache failed: ${error instanceof Error ? error.message : String(error)}`);
  });
}
