#!/usr/bin/env node

import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import type { Dirent } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { URL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const PRUNE_NAMES = new Set([".git", "node_modules", "vendor", "dist", "build"]);

const EXT_TOKEN = /^\.[A-Za-z0-9]+$/;

const MANIFEST = { name: "lsp", description: "Project LSP server configuration, maintained by cc-knowledge:lsp-audit." };

type ServerBlock = {
  command?: string;
  args?: Array<string>;
  startupTimeout?: number;
  extensionToLanguage?: Record<string, string>;
};

type LspConfig = Record<string, ServerBlock>;

type CatalogServer = ServerBlock & {
  server: string;
  note?: string;
};

type LspFile = {
  exists: boolean;
  config: LspConfig;
  raw: string;
};

type CatalogHit = {
  server: string;
  languageId: string;
  note: string | null;
  canonical: CatalogServer;
};

type Proposal = {
  ext: string;
  server: string;
  languageId: string;
  newServer: boolean;
  note: string | null;
  fileCount: number;
};

type Unknown = { ext: string; fileCount: number };

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const isLspConfig = (value: unknown): value is LspConfig => typeof value === "object" && value !== null && !Array.isArray(value);

const isCatalogServer = (value: unknown): value is CatalogServer => typeof value === "object" && value !== null && "extensionToLanguage" in value && Boolean(value.extensionToLanguage);

function scanExtensions(root: string) {
  const counts = new Map<string, number>();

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
        }

        const ext = ("." + name.slice(i + 1)).toLowerCase();

        counts.set(ext, (counts.get(ext) ?? 0) + 1);
      }
    }
  };

  walk(root, basename(root));

  return counts;
}

function readLspJson(file: string) {
  if (!existsSync(file)) {
    return { exists: false, config: {}, raw: "" };
  }

  try {
    const raw = readFileSync(file, "utf8");
    const parsed: unknown = JSON.parse(raw);

    if (!isLspConfig(parsed)) {
      throw new Error(`expected a JSON object at the top level, got ${Array.isArray(parsed) ? "an array" : parsed === null ? "null" : `a ${typeof parsed}`}`);
    }

    return { exists: true, config: parsed, raw };
  } catch (error) {
    return fail(`Malformed .lsp.json at ${file}: ${errorMessage(error)}`);
  }
}

function mergeLegacyRoot(pluginConfig: LspConfig, legacyConfig: LspConfig, legacyPath: string, pluginPath: string) {
  const clone = { ...pluginConfig };

  for (const [server, block] of Object.entries(legacyConfig)) {
    if (!Object.hasOwn(clone, server)) {
      clone[server] = block;
    } else if (!isDeepStrictEqual(clone[server], block)) {
      fail(`Conflicting "${server}" server in both ${legacyPath} and ${pluginPath} — reconcile manually; nothing written`);
    }
  }

  return clone;
}

function coverage(config: LspConfig) {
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

function loadCatalog() {
  const catalog: unknown = JSON.parse(readFileSync(new URL("./lsp-map.json", import.meta.url), "utf8"));
  const byExt = new Map<string, CatalogHit>();

  if (typeof catalog !== "object" || catalog === null) {
    throw new Error("expected a JSON object at the top level");
  }

  for (const canon of Object.values(catalog)) {
    if (!isCatalogServer(canon) || !canon.extensionToLanguage) {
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

function buildPlan(counts: Map<string, number>, covered: Set<string>, config: LspConfig, catalog: Map<string, CatalogHit>) {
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

  const byCount = (a: Unknown, b: Unknown) => b.fileCount - a.fileCount || a.ext.localeCompare(b.ext);

  proposals.sort(byCount);

  unknown.sort(byCount);

  return { proposals, unknown };
}

function applyProposals(
  config: LspConfig,
  claimedBy: Map<string, string>,
  proposals: Array<Proposal>,
  targetSet: Set<string>,
  catalog: Map<string, CatalogHit>,
) {
  const result = structuredClone(config);
  const applied: Array<string> = [];
  const createdServers: Array<string> = [];
  const mergedIntoServers: Array<string> = [];
  const conflictsSkipped: Array<string> = [];

  for (const p of proposals) {
    if (!targetSet.has(p.ext)) {
      continue;
    }

    if (claimedBy.has(p.ext)) {
      conflictsSkipped.push(p.ext);

      continue;
    }

    if (!p.newServer) {
      const block = result[p.server];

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
        const canon = catalog.get(p.ext)?.canonical;

        if (!canon) {
          fail(`No catalog entry for ${p.ext}`);
        }

        result[p.server] = {
          command: canon.command,
          args: canon.args,
          extensionToLanguage: {},
          startupTimeout: canon.startupTimeout,
        };

        createdServers.push(p.server);
      }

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

function fail(msg: string): never {
  console.error(msg);

  process.exit(1);
}

function main() {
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

  const legacy: LspFile = existsSync(join(root, ".claude-plugin", "plugin.json")) ? { exists: false, config: {}, raw: "" } : readLspJson(legacyLsp);

  if (legacy.exists && plugin.exists && realpathSync(legacyLsp) === realpathSync(pluginLsp)) {
    fail(`${pluginLsp} resolves to the same file as ${legacyLsp} — replace the link with a regular file; nothing written`);
  }

  if (!existsSync(manifest) && existsSync(join(pluginDir, "SKILL.md"))) {
    fail(`${pluginDir} already holds a plain skill (SKILL.md) without .claude-plugin/plugin.json — creating the lsp plugin there would stop that skill loading; rename it; nothing written`);
  }

  const manifestMissing = plugin.exists && !existsSync(manifest);
  const base = legacy.exists ? mergeLegacyRoot(plugin.config, legacy.config, legacyLsp, pluginLsp) : plugin.config;

  const counts = scanExtensions(root);
  const { covered, claimedBy } = coverage(base);

  let catalog: Map<string, CatalogHit>;

  try {
    catalog = loadCatalog();
  } catch (error) {
    return fail(`Malformed bundled lsp-map.json catalog: ${errorMessage(error)}`);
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
    const trailing = !plugin.exists || plugin.raw.endsWith("\n") ? "\n" : "";

    writeFileSync(pluginLsp, JSON.stringify(result, null, 2) + trailing);

    let back: LspConfig;

    try {
      const parsedBack: unknown = JSON.parse(readFileSync(pluginLsp, "utf8"));

      if (!isLspConfig(parsedBack)) {
        throw new Error("expected a JSON object at the top level");
      }

      back = parsedBack;
    } catch (error) {
      return fail(`Readback parse failed after write: ${errorMessage(error)}`);
    }

    const backCovered = coverage(back).covered;

    for (const ext of [...covered, ...applied]) {
      if (!backCovered.has(ext)) {
        fail(`Post-write assertion failed: ${ext} not resolvable after write`);
      }
    }

    if (legacy.exists) {
      try {
        unlinkSync(legacyLsp);
      } catch (error) {
        return fail(`Wrote ${pluginLsp} but could not delete ${legacyLsp}: ${errorMessage(error)} — its config is already in the plugin; delete the root file manually`);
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
        migratedFromRoot: legacy.exists,
      },
      null,
      2,
    ) + "\n",
  );
}

main();
