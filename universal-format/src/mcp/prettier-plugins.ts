import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { loadJava, loadPhp, loadShell } from "./vendor/index.js";
import type { prettier } from "./vendor/index.js";

const isPlugin = (value: unknown): value is prettier.Plugin => typeof value === "object" && value !== null;

export const isPluginEntry = (value: unknown): value is string | prettier.Plugin => typeof value === "string" || isPlugin(value);

function asPlugin(ns: unknown) {
  const plugin = typeof ns === "object" && ns !== null && "default" in ns ? (ns.default ?? ns) : ns;

  if (!isPlugin(plugin)) {
    throw new TypeError("a bundled prettier plugin module has no plugin object");
  }

  return plugin;
}

const BUNDLED_PLUGIN_NAMES = ["java", "php", "shell"] as const;

export const BUNDLED_PLUGIN_LOADERS = {
  java: () => loadJava().then(asPlugin),
  php: () => loadPhp().then(asPlugin),
  shell: () => loadShell().then(asPlugin),
};

/** Name of a bundled plugin. */
type BundledPluginName = (typeof BUNDLED_PLUGIN_NAMES)[number];

const MARKDOWN_HOSTS: ReadonlySet<string> = new Set(["jsts", "html", "vue"]);

const MARKDOWN_TOKEN = /\b(?:md|markdown)\b/i;

/**
 * The bundled plugins a format needs: its own for java, php and shell; all three for Markdown (fenced blocks are
 * formatted through them) and for a Markdown host whose source names `md` or `markdown`; none otherwise.
 *
 * @param lang - The language key.
 * @param src - The source text; only read for a Markdown host.
 * @returns The plugin names.
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export function bundledPluginsFor(lang: string, src = ""): Array<BundledPluginName> {
  const all: Array<BundledPluginName> = [...BUNDLED_PLUGIN_NAMES];

  if (lang === "markdown" || (MARKDOWN_HOSTS.has(lang) && MARKDOWN_TOKEN.test(src))) {
    return all;
  }

  return all.filter((name) => name === lang);
}

process.on("unhandledRejection", (reason: unknown) => {
  const msg = (reason instanceof Error ? reason.message : String(reason)).split("\n")[0];

  process.stderr.write(`[universal-format] background plugin init failed; that language will fail open: ${msg}\n`);
});

/**
 * Rewrites the `plugins` entries of a project config to absolute paths resolved against the project: the bundled
 * prettier would resolve a bare specifier against the server process's cwd. Non-strings and absolute paths pass.
 *
 * @param plugins - The config's `plugins` value.
 * @param cwd - The project base.
 * @returns The rewritten entries, or null when the value is no array or an entry cannot be resolved (the caller then leaves the file alone).
 */
export function resolveConfigPlugins(plugins: unknown, cwd: string) {
  if (!Array.isArray(plugins)) {
    return null;
  }

  const req = createRequire(path.join(cwd, "package.json"));
  const out: Array<unknown> = [];

  for (const entry of plugins) {
    if (typeof entry !== "string" || path.isAbsolute(entry)) {
      out.push(entry);

      continue;
    }

    try {
      out.push(req.resolve(entry));
    } catch {
      return null;
    }
  }

  return out;
}
