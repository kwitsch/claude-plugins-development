#!/usr/bin/env node
/**
 * Audits a project's file extensions against `<root>/.claude/skills/lsp/.lsp.json` (the `.lsp.json` of the
 * project-scope `lsp` skills-dir plugin) and, on `--fix`/`--apply`, additively writes missing LSP-server coverage plus
 * the plugin manifest on first write. A legacy `<root>/.lsp.json` is merged in as base config.
 *
 * @remarks
 * Zero-dep. Additive-only (never removes or reorders existing keys), respects the LSP "first server registered wins"
 * rule, preserves 2-space indentation and the trailing newline, and fails closed (writes nothing, exit 1) on a
 * malformed or conflicting `.lsp.json`. All work happens in memory and every file is written at most once. The legacy
 * root file is deleted only after the plugin write passes readback, as the final action. Diagnostics go to stderr;
 * stdout carries only the JSON result object.
 *
 * @packageDocumentation
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import type { Dirent } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

/** Directories never walked. */
const PRUNE_NAMES = new Set([".git", "node_modules", "vendor", "dist", "build"]);

/** A valid extension argument of `--apply`. */
const EXT_TOKEN = /^\.[A-Za-z0-9]+$/;

/** Manifest written only when absent (never overwritten) so `.claude/skills/lsp/` loads as the `lsp@skills-dir` plugin. */
const MANIFEST = { name: "lsp", description: "Project LSP server configuration, maintained by cc-knowledge:lsp-audit." };

/** One server block of a `.lsp.json`; the content is not validated until used, so any member may have another type. */
type ServerBlock = {
  /** The server's executable. */
  command?: string;
  /** Its arguments. */
  args?: Array<string>;
  /** Milliseconds the client waits for the server to start. */
  startupTimeout?: number;
  /** File extension (with the dot) to LSP language id. */
  extensionToLanguage?: Record<string, string>;
};

/** A parsed `.lsp.json`: server id to server block (blocks are not validated until used). */
type LspConfig = Record<string, ServerBlock>;

/** A canonical server object of `lsp-map.json`. */
type CatalogServer = ServerBlock & {
  /** The catalog server id. */
  server: string;
  /** Optional note for the user. */
  note?: string;
};

/** A read `.lsp.json`. */
type LspFile = {
  /** Whether the file exists. */
  exists: boolean;
  /** The parsed object; empty when the file is missing. */
  config: LspConfig;
  /** The raw text; empty when the file is missing. */
  raw: string;
};

/** One catalog entry per extension. */
type CatalogHit = {
  /** The catalog server id. */
  server: string;
  /** The LSP language id for the extension. */
  languageId: string;
  /** Optional note for the user. */
  note: string | null;
  /** The canonical server object of the catalog. */
  canonical: CatalogServer;
};

/** A catalog-known coverage gap. */
type Proposal = {
  /** The uncovered extension. */
  ext: string;
  /** The server that covers it. */
  server: string;
  /** The language id. */
  languageId: string;
  /** Whether the server has no block in the config yet. */
  newServer: boolean;
  /** The catalog note. */
  note: string | null;
  /** Files with this extension in the project. */
  fileCount: number;
};

/** An uncovered extension the catalog does not know. */
type Unknown = { ext: string; fileCount: number };

/**
 * Recursively collects lowercased file extension to file count, pruning the denylisted directories (single-name
 * matches, plus the two-segment `.claude/worktrees` and `.claude/agent-memory`).
 *
 * @param root - Absolute project root.
 * @returns File counts per extension (with the leading dot).
 */
function scanExtensions(root: string): Map<string, number> {
  const counts = new Map<string, number>();

  /**
   * Walks one directory.
   *
   * @param dir - Directory to walk.
   * @param parentName - Basename of its parent.
   */
  const walk = (dir: string, parentName: string): void => {
    let entries: Array<Dirent>;

    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const e of entries) {
      const name = e.name;

      if (e.isDirectory()) {
        if (PRUNE_NAMES.has(name)) {
          continue;
        }

        if (parentName === ".claude" && (name === "worktrees" || name === "agent-memory")) {
          continue;
        }

        walk(join(dir, name), name);
      } else if (e.isFile()) {
        const i = name.lastIndexOf(".");

        if (i <= 0) {
          continue;
        } // no dot, or dotfile whose only dot is leading

        const ext = ("." + name.slice(i + 1)).toLowerCase();

        counts.set(ext, (counts.get(ext) ?? 0) + 1);
      }
    }
  };

  walk(root, basename(root));

  return counts;
}

/**
 * Reads and parses a `.lsp.json` file. Exits 1 (fails closed) on unreadable or malformed content. A missing file is
 * not an error (returns an empty config).
 *
 * @param file - Absolute path of a `.lsp.json`.
 * @returns The file's state.
 */
function readLspJson(file: string): LspFile {
  if (!existsSync(file)) {
    return { exists: false, config: {}, raw: "" };
  }

  try {
    const raw = readFileSync(file, "utf8");
    const parsed = JSON.parse(raw) as unknown;

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      // Valid JSON but not a plain object (array/string/number/null) is just as
      // unusable as malformed JSON for our purposes: fail closed the same way
      // instead of silently treating it as an empty config and overwriting it
      // on --fix/--apply.
      throw new Error(`expected a JSON object at the top level, got ${Array.isArray(parsed) ? "an array" : parsed === null ? "null" : `a ${typeof parsed}`}`);
    }

    return { exists: true, config: parsed as LspConfig, raw };
  } catch (error) {
    return fail(`Malformed .lsp.json at ${file}: ${(error as Error).message}`);
  }
}

/**
 * Merges a legacy project-root `.lsp.json` into the plugin config. Plugin servers keep their order and root-only
 * servers are appended, so at runtime the plugin's blocks register first (first-registered-wins). A server id present
 * in both must be deep-equal (object key order ignored), otherwise fail closed (the root file is deleted after a
 * write, so a silent drop would lose data).
 *
 * @param pluginConfig - The plugin's config.
 * @param legacyConfig - The legacy root config.
 * @param legacyPath - Path of the legacy file, for the error text.
 * @param pluginPath - Path of the plugin file, for the error text.
 * @returns The merged config.
 */
function mergeLegacyRoot(pluginConfig: LspConfig, legacyConfig: LspConfig, legacyPath: string, pluginPath: string): LspConfig {
  // Shallow copy is enough: the merged result is only read until applyProposals
  // deep-clones it before mutating.
  const clone: LspConfig = { ...pluginConfig };

  for (const [server, block] of Object.entries(legacyConfig)) {
    if (!Object.hasOwn(clone, server)) {
      clone[server] = block;
    } else if (!isDeepStrictEqual(clone[server], block)) {
      fail(`Conflicting "${server}" server in both ${legacyPath} and ${pluginPath} — reconcile manually; nothing written`);
    }
  }

  return clone;
}

/**
 * The extensions already covered by any server block, plus the first server (in read order) that claims each.
 *
 * @param config - A parsed config.
 * @returns The covered set and the extension to server map.
 */
function coverage(config: LspConfig): { covered: Set<string>; claimedBy: Map<string, string> } {
  const covered = new Set<string>();
  const claimedBy = new Map<string, string>();

  for (const [server, block] of Object.entries(config)) {
    if (!block || typeof block !== "object") {
      continue;
    }

    const map = block.extensionToLanguage as unknown;

    if (!map || typeof map !== "object") {
      continue;
    }

    for (const ext of Object.keys(map)) {
      covered.add(ext);

      if (!claimedBy.has(ext)) {
        claimedBy.set(ext, server);
      }
    }
  }

  return { covered, claimedBy };
}

/**
 * Loads the bundled catalog and indexes it by extension. Built directly from each canonical server object's own
 * `extensionToLanguage` map — the top-level string aliases in `lsp-map.json` (e.g. `".cjs": "vtsls"`) are a
 * human-facing index into the file, not consulted here, so a new extension added only inside a server's
 * `extensionToLanguage` map is picked up with no separate alias entry to keep in sync.
 *
 * @returns The catalog hit per extension.
 */
function loadCatalog(): Map<string, CatalogHit> {
  const catalog = JSON.parse(readFileSync(new URL("./lsp-map.json", import.meta.url), "utf8")) as Record<string, CatalogServer | string>;
  const byExt = new Map<string, CatalogHit>();

  for (const canon of Object.values(catalog)) {
    if (!canon || typeof canon !== "object" || !canon.extensionToLanguage) {
      continue;
    }

    for (const [ext, languageId] of Object.entries(canon.extensionToLanguage)) {
      byExt.set(ext, {
        server: canon.server,
        languageId,
        note: canon.note ?? null,
        canonical: canon,
      });
    }
  }

  return byExt;
}

/**
 * Builds the audit plan: proposals (catalog-known gaps) and unknowns.
 *
 * @param counts - File counts per extension.
 * @param covered - Extensions already covered.
 * @param config - The base config.
 * @param catalog - The catalog by extension.
 * @returns The proposals and unknown extensions, most files first.
 */
function buildPlan(counts: Map<string, number>, covered: Set<string>, config: LspConfig, catalog: Map<string, CatalogHit>): { proposals: Array<Proposal>; unknown: Array<Unknown> } {
  const proposals: Array<Proposal> = [];
  const unknown: Array<Unknown> = [];

  for (const [ext, fileCount] of counts) {
    if (covered.has(ext)) {
      continue;
    }

    const hit = catalog.get(ext);

    if (hit) {
      proposals.push({
        ext,
        server: hit.server,
        languageId: hit.languageId,
        newServer: !Object.hasOwn(config, hit.server),
        note: hit.note,
        fileCount,
      });
    } else {
      unknown.push({ ext, fileCount });
    }
  }

  /**
   * Orders by file count, descending, then by extension.
   *
   * @param a - First entry.
   * @param b - Second entry.
   * @returns The comparison result.
   */
  const byCount = (a: Unknown, b: Unknown): number => b.fileCount - a.fileCount || a.ext.localeCompare(b.ext);

  proposals.sort(byCount);

  unknown.sort(byCount);

  return { proposals, unknown };
}

/**
 * Applies the selected proposals additively into a clone of the existing config.
 *
 * @param config - Existing parsed config.
 * @param claimedBy - Extension to the existing server that claims it.
 * @param proposals - The full proposal list (already sorted).
 * @param targetSet - Extensions to apply.
 * @param catalog - The catalog by extension.
 * @returns The new config and what was applied.
 */
function applyProposals(
  config: LspConfig,
  claimedBy: Map<string, string>,
  proposals: Array<Proposal>,
  targetSet: Set<string>,
  catalog: Map<string, CatalogHit>,
): { result: LspConfig; applied: Array<string>; createdServers: Array<string>; mergedIntoServers: Array<string>; conflictsSkipped: Array<string> } {
  const result = structuredClone(config);
  const applied: Array<string> = [];
  const createdServers: Array<string> = [];
  const mergedIntoServers: Array<string> = [];
  const conflictsSkipped: Array<string> = [];

  for (const p of proposals) {
    if (!targetSet.has(p.ext)) {
      continue;
    }

    // Defensive: a proposal is by definition uncovered, but re-check so a
    // target already claimed is never double-written.
    if (claimedBy.has(p.ext)) {
      conflictsSkipped.push(p.ext);

      continue;
    }

    if (!p.newServer) {
      const block = result[p.server];

      // A structurally-invalid existing entry (string/number/null instead of
      // a server-config object — silently skipped at LSP-runtime per the
      // cc-reference doc, and tolerated the same way by coverage() above)
      // must fail closed here too, not throw a raw TypeError mid-write.
      if (!block || typeof block !== "object" || Array.isArray(block)) {
        fail(`Malformed .lsp.json: existing "${p.server}" entry is not a server config object`);
      }

      if (block.extensionToLanguage !== undefined && typeof block.extensionToLanguage !== "object") {
        fail(`Malformed .lsp.json: existing "${p.server}.extensionToLanguage" is not an object`);
      }

      block.extensionToLanguage ||= {};

      block.extensionToLanguage[p.ext] = p.languageId;

      if (!mergedIntoServers.includes(p.server)) {
        mergedIntoServers.push(p.server);
      }

      applied.push(p.ext);
    } else {
      if (!Object.hasOwn(result, p.server)) {
        const canon = (catalog.get(p.ext) as CatalogHit).canonical;

        result[p.server] = {
          command: canon.command,
          args: canon.args,
          extensionToLanguage: {},
          startupTimeout: canon.startupTimeout,
        };

        createdServers.push(p.server);
      }

      // Scoped to exactly what was applied — never the catalog server's
      // other sibling extensions the caller didn't target.
      // (the block exists here: it was found above or created just before)
      const languages = result[p.server].extensionToLanguage ?? (result[p.server].extensionToLanguage = {});

      languages[p.ext] = p.languageId;

      applied.push(p.ext);
    }
  }

  return {
    result,
    applied,
    createdServers,
    mergedIntoServers,
    conflictsSkipped,
  };
}

/**
 * Prints an error to stderr and exits 1.
 *
 * @param msg - The message.
 * @returns Never returns.
 */
function fail(msg: string): never {
  console.error(msg);

  process.exit(1);
}

/** Parses the arguments, runs the audit or the write and prints the JSON result. */
function main(): void {
  const argv = process.argv.slice(2);
  let rootArg = ".";
  let mode = "audit";
  let applyExts: Array<string> = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];

    if (a === "--fix") {
      mode = "fix";
    } else if (a === "--apply") {
      mode = "apply";

      applyExts = (argv[++i] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (!a.startsWith("--")) {
      if (rootArg === ".") {
        rootArg = a;
      }
    }
  }

  const root = resolve(rootArg);
  const pluginDir = join(root, ".claude", "skills", "lsp");
  const pluginLsp = join(pluginDir, ".lsp.json");
  const manifest = join(pluginDir, ".claude-plugin", "plugin.json");
  const legacyLsp = join(root, ".lsp.json");

  const plugin = readLspJson(pluginLsp);

  // A root that is itself a plugin loads its own root .lsp.json, so that file is
  // live plugin config, not a legacy file to migrate and delete.
  const legacy: LspFile = existsSync(join(root, ".claude-plugin", "plugin.json")) ? { exists: false, config: {}, raw: "" } : readLspJson(legacyLsp);

  // Both files are read before anything else happens. Conflicts fail closed
  // here, in every mode (audit included), so audit and write runs always agree.
  // A plugin file that is a link to the root file would make the final delete
  // remove the only real copy.
  if (legacy.exists && plugin.exists && realpathSync(legacyLsp) === realpathSync(pluginLsp)) {
    fail(`${pluginLsp} resolves to the same file as ${legacyLsp} — replace the link with a regular file; nothing written`);
  }

  // A folder that holds a plain skill (SKILL.md, no manifest) stops loading as that
  // skill once the manifest is added, so refuse before anything is read or written.
  if (!existsSync(manifest) && existsSync(join(pluginDir, "SKILL.md"))) {
    fail(`${pluginDir} already holds a plain skill (SKILL.md) without .claude-plugin/plugin.json — creating the lsp plugin there would stop that skill loading; rename it; nothing written`);
  }

  // An existing plugin .lsp.json without a manifest is never loaded; write modes create the manifest.
  const manifestMissing = plugin.exists && !existsSync(manifest);
  const base = legacy.exists ? mergeLegacyRoot(plugin.config, legacy.config, legacyLsp, pluginLsp) : plugin.config;

  const counts = scanExtensions(root);
  const { covered, claimedBy } = coverage(base);

  let catalog: Map<string, CatalogHit>;

  try {
    catalog = loadCatalog();
  } catch (error) {
    return fail(`Malformed bundled lsp-map.json catalog: ${(error as Error).message}`);
  }

  const { proposals, unknown } = buildPlan(counts, covered, base, catalog);

  if (mode === "audit") {
    process.stdout.write(
      JSON.stringify(
        {
          root,
          lspJsonExists: plugin.exists,
          legacyRootLspJson: legacy.exists,
          pluginManifestMissing: manifestMissing,
          covered: [...covered].sort(),
          proposals,
          unknown,
          conflicts: [],
        },
        null,
        2,
      ) + "\n",
    );

    return;
  }

  const validExt = new Set(mode === "fix" ? proposals.map((p) => p.ext) : applyExts.filter((t) => EXT_TOKEN.test(t) && proposals.some((p) => p.ext === t)));
  const { result, applied, createdServers, mergedIntoServers, conflictsSkipped } = applyProposals(base, claimedBy, proposals, validExt, catalog);

  const needsWrite = applied.length > 0 || legacy.exists;

  if (needsWrite || manifestMissing) {
    mkdirSync(dirname(manifest), { recursive: true });

    if (!existsSync(manifest)) {
      writeFileSync(manifest, JSON.stringify(MANIFEST, null, 2) + "\n");
    }
  }

  if (needsWrite) {
    // Order matters: manifest (above) -> .lsp.json -> readback -> delete legacy root (last).
    const trailing = !plugin.exists || plugin.raw.endsWith("\n") ? "\n" : "";

    writeFileSync(pluginLsp, JSON.stringify(result, null, 2) + trailing);

    // Readback verification: re-parse and confirm every applied ext resolves.
    let back: LspConfig;

    try {
      back = JSON.parse(readFileSync(pluginLsp, "utf8")) as LspConfig;
    } catch (error) {
      return fail(`Readback parse failed after write: ${(error as Error).message}`);
    }

    const backCovered = coverage(back).covered;

    // `covered` already holds every pre-existing ext (plugin and legacy root).
    for (const ext of [...covered, ...applied]) {
      if (!backCovered.has(ext)) {
        fail(`Post-write assertion failed: ${ext} not resolvable after write`);
      }
    }

    if (legacy.exists) {
      try {
        unlinkSync(legacyLsp); // final action: only reached after the verified plugin write
      } catch (error) {
        return fail(`Wrote ${pluginLsp} but could not delete ${legacyLsp}: ${(error as Error).message} — its config is already in the plugin; delete the root file manually`);
      }
    }
  }

  process.stdout.write(
    JSON.stringify(
      {
        root,
        applied,
        createdServers,
        mergedIntoServers,
        conflictsSkipped: [...new Set(conflictsSkipped)],
        wrote: needsWrite || manifestMissing,
        migratedFromRoot: legacy.exists, // every write mode that reaches here has migrated and deleted the root file
      },
      null,
      2,
    ) + "\n",
  );
}

main();
