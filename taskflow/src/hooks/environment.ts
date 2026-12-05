/** Which optional helpers the session can use; the result of `get-environment`, in this key order. */
export type Environment = {
  /** jev-api's `request` tool is in the tool list. */
  jevApi: boolean;
  /** graphmind's search tool is listed and `graphmind which` exits 0 in the session cwd. */
  graphmind: boolean;
  /** The ponytail plugin (its `ponytail-review` skill) is enabled in the settings. */
  ponytail: boolean;
  /** The CodeRabbit CLI is installed and authenticated, and does not report its review allowance as used up. */
  coderabbit: boolean;
  /** The chisle plugin (its `chisle-review` skill) is enabled in the settings. */
  chisle: boolean;
  /** An advisor model is set (`advisorModel`) in the settings, so the model-side `advisor` tool is expected. */
  advisor: boolean;
};

/** The tool names whose presence in the tool list sets a flag (the names the existing probes use). */
export const TOOL_NAMES = { jevApi: "mcp__plugin_jev-api_jev__request", graphmind: "mcp__graphmind__gm_search" } as const;

/**
 * The flags the tool list decides.
 *
 * @param names - The full names of every listed tool.
 * @returns `jevApi` and `graphmind`, each true when its exact tool name is listed.
 */
export function listedTools(names: Array<string>) {
  const listed = new Set(names);

  return { jevApi: listed.has(TOOL_NAMES.jevApi), graphmind: listed.has(TOOL_NAMES.graphmind) };
}

/**
 * Whether a plugin is enabled: the first settings text (most specific first) that parses and has a `<plugin>@*` key
 * under `enabledPlugins` decides, and any such entry that is `true` enables. Missing or malformed texts are skipped; no
 * entry anywhere means disabled. Same rule as universal-format's dprint check.
 *
 * @param settingsTexts - The settings files' texts, most specific first; `undefined` for a missing file.
 * @param plugin - The plugin name.
 * @returns True when enabled.
 */
export function pluginEnabled(settingsTexts: Array<string | undefined>, plugin: string) {
  for (const text of settingsTexts) {
    if (text === undefined) {
      continue;
    }

    let enabled: unknown;

    try {
      const settings: unknown = JSON.parse(text);

      enabled = typeof settings === "object" && settings !== null && "enabledPlugins" in settings ? settings.enabledPlugins : undefined;
    } catch {
      continue;
    }

    if (typeof enabled !== "object" || enabled === null) {
      continue;
    }

    const entries = Object.entries(enabled).filter(([k]) => k.startsWith(`${plugin}@`));

    if (entries.length > 0) {
      return entries.some(([, v]) => v === true);
    }
  }

  return false;
}

/**
 * Whether an advisor model is configured: the first settings text (most specific first) that parses and has a
 * non-empty string `advisorModel` enables. `$.tool.list()` never lists the model-side `advisor` tool, so the setting
 * stands in; a wrong `true` is harmless because decide falls back to the decider agent when the advisor call fails.
 *
 * @param settingsTexts - The settings files' texts, most specific first; `undefined` for a missing file.
 * @returns True when an advisor model is set.
 */
export function advisorConfigured(settingsTexts: Array<string | undefined>) {
  for (const text of settingsTexts) {
    if (text === undefined) {
      continue;
    }

    try {
      const settings: unknown = JSON.parse(text);
      const model = typeof settings === "object" && settings !== null && "advisorModel" in settings ? settings.advisorModel : undefined;

      if (typeof model === "string" && model !== "") {
        return true;
      }
    } catch {
      continue;
    }
  }

  return false;
}

/**
 * The paths where a binary may be, in lookup order: each `PATH` directory, then `<home>/.local/bin`.
 *
 * @param name - The binary name.
 * @param pathVar - The `PATH` value, `undefined` when unset.
 * @param home - The home directory, `undefined` when unknown.
 * @returns `<dir>/<name>` per directory, empty directories skipped, duplicates dropped.
 */
export function binaryCandidates(name: string, pathVar: string | undefined, home: string | undefined) {
  const dirs = (pathVar ?? "").split(":").filter((d) => d !== "");

  if (home) {
    dirs.push(`${home}/.local/bin`);
  }

  return [...new Set(dirs.map((d) => `${d.replace(/\/+$/, "")}/${name}`))];
}
