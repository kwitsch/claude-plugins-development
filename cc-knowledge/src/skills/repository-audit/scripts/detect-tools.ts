#!/usr/bin/env node

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { Dirent } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { URL } from "node:url";

const PRUNE_NAMES = new Set([".git", "node_modules", "vendor", "dist", "build", ".venv", "venv", ".tox", "site-packages", "target"]);

const ASSUMED_PRESENT = new Set(["git", "bash", "sh", "curl", "claude"]);

const COMMAND_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/;

const EVIDENCE_CAP = 5;

type Json = string | number | boolean | null | Array<Json> | { [k: string]: Json };

type JsonObject = Record<string, Json>;

interface JsonFields {
  [key: string]: Json;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const isJsonObject = (value: unknown): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): value is Array<string> => Array.isArray(value) && value.every((v: unknown) => typeof v === "string");

type Catalog = {
  fileIndex: Map<string, string>;
  commandIndex: Map<string, string>;
  rootFiles: Array<[string, string]>;
  ids: Array<string>;
};

type ToolHit = { id: string; evidence: Array<string> };

type ManualHit = { command: string; evidence: Array<string> };

type Detection = { tools: Array<ToolHit>; manual: Array<ManualHit>; ids: Array<string> };

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function loadCatalog(): Catalog {
  try {
    const catalog: unknown = JSON.parse(readFileSync(new URL("./tool-map.json", import.meta.url), "utf8"));

    if (!isJsonObject(catalog)) {
      throw new Error("expected a JSON object at the top level");
    }

    const entries = catalog;
    const fileIndex = new Map<string, string>();
    const commandIndex = new Map<string, string>();
    const rootFiles: Array<[string, string]> = [];
    const ids = Object.keys(entries);

    for (const id of ids) {
      const entry = entries[id];

      if (!isJsonObject(entry) || !isStringArray(entry.files) || !isStringArray(entry.commands)) {
        throw new Error(`"${id}" needs "files" and "commands" arrays`);
      }

      if (entry.rootFiles !== undefined && !isStringArray(entry.rootFiles)) {
        throw new Error(`"${id}" "rootFiles" must be an array of strings`);
      }

      for (const f of entry.files) {
        fileIndex.set(f, id);
      }

      for (const c of entry.commands) {
        commandIndex.set(c, id);
      }

      for (const p of entry.rootFiles ?? []) {
        rootFiles.push([p, id]);
      }
    }

    return { fileIndex, commandIndex, rootFiles, ids };
  } catch (error) {
    throw new Error(`Malformed bundled tool-map.json catalog: ${errorMessage(error)}`, { cause: error });
  }
}

function findSignalFiles(root: string, fileIndex: Map<string, string>) {
  const hits = new Map<string, Array<string>>();

  const walk = (dir: string, parentName: string): void => {
    let entries: Array<Dirent>;

    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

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
        const id = fileIndex.get(name);

        if (id === undefined) {
          continue;
        }

        const list = hits.get(id) ?? [];

        list.push(relative(root, join(dir, name)));

        hits.set(id, list);
      }
    }
  };

  walk(root, basename(root));

  return hits;
}

function readJsonObject(path: string) {
  if (!existsSync(path)) {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`Malformed ${path}: ${errorMessage(error)}`, { cause: error });
  }

  if (!isJsonObject(parsed)) {
    throw new Error(`Malformed ${path}: expected a JSON object at the top level, got ${Array.isArray(parsed) ? "an array" : parsed === null ? "null" : `a ${typeof parsed}`}`);
  }

  return parsed;
}

function configCommands(root: string) {
  const out: Array<{ command: string; source: string }> = [];

  const take = (block: unknown, source: string) => {
    if (isJsonObject(block) && typeof block.command === "string") {
      out.push({ command: block.command, source });
    }
  };

  for (const source of [".lsp.json", ".claude/skills/lsp/.lsp.json"]) {
    const lsp = readJsonObject(join(root, source));

    if (lsp) {
      for (const block of Object.values(lsp)) {
        take(block, source);
      }
    }
  }

  const mcp = readJsonObject(join(root, ".mcp.json"));
  const servers = mcp ? mcp.mcpServers : null;

  if (servers && typeof servers === "object" && !Array.isArray(servers)) {
    for (const block of Object.values(servers)) {
      take(block, ".mcp.json");
    }
  }

  return out;
}

function add(map: Map<string, Array<string>>, key: string, item: string) {
  const list = map.get(key) ?? [];

  if (!list.includes(item) && list.length < EVIDENCE_CAP) {
    list.push(item);
  }

  map.set(key, list);
}

function detect(root: string) {
  const { fileIndex, commandIndex, rootFiles, ids } = loadCatalog();
  const toolEvidence = new Map<string, Array<string>>();
  const manualEvidence = new Map<string, Array<string>>();

  for (const [id, paths] of findSignalFiles(root, fileIndex)) {
    for (const p of paths) {
      add(toolEvidence, id, p);
    }
  }

  for (const [p, id] of rootFiles) {
    if (existsSync(join(root, p))) {
      add(toolEvidence, id, p);
    }
  }

  for (const { command, source } of configCommands(root)) {
    if (!COMMAND_TOKEN.test(command) || ASSUMED_PRESENT.has(command)) {
      continue;
    }

    const id = commandIndex.get(command);

    if (id !== undefined) {
      add(toolEvidence, id, `${source}: ${command}`);
    } else {
      add(manualEvidence, command, `${source}: ${command}`);
    }
  }

  const tools = ids.filter((id) => toolEvidence.has(id)).map((id) => ({ id, evidence: toolEvidence.get(id) ?? [] }));
  const manual = [...manualEvidence.keys()].sort().map((command) => ({ command, evidence: manualEvidence.get(command) ?? [] }));

  return { tools, manual, ids };
}

function render(template: string, ids: Array<string>, manual: Array<{ command: string }>) {
  return template.replaceAll("@@TOOLS@@", () => ids.join(" ")).replaceAll("@@MANUAL@@", () => (manual.length ? manual.map((m) => m.command).join(", ") : "none"));
}

function skillToolIds(skillDir: string, catalogIds: Array<string>) {
  let text: string;

  try {
    text = readFileSync(join(skillDir, "SKILL.md"), "utf8");
  } catch {
    return null;
  }

  const m = /install\.sh --dry-run ([^\n]*)/.exec(text);

  if (!m) {
    return null;
  }

  const known = new Set(catalogIds);
  const listed = (m[1] ?? "").trim().split(/\s+/);

  return listed.every((id) => known.has(id)) ? listed : null;
}

function writeSkill(root: string, ids: Array<string>, manual: Array<{ command: string }>, replace: boolean) {
  const skillTemplate = readFileSync(new URL("./templates/init-dev-environment/SKILL.md.tmpl", import.meta.url), "utf8");
  const installer = readFileSync(new URL("./templates/init-dev-environment/install.sh", import.meta.url));
  const skillsDir = join(root, ".claude", "skills");
  const skillDir = join(skillsDir, "init-dev-environment");
  const skillsDirCreated = !existsSync(skillsDir);

  mkdirSync(skillsDir, { recursive: true });

  let tmp = "";

  try {
    tmp = mkdtempSync(join(root, ".claude", ".init-dev-environment-"));

    writeFileSync(join(tmp, "SKILL.md"), render(skillTemplate, ids, manual));

    writeFileSync(join(tmp, "install.sh"), installer);

    if (replace) {
      const swap = (name: string) => {
        const dest = join(skillDir, name);

        if (existsSync(dest)) {
          chmodSync(join(tmp, name), statSync(dest).mode & 0o7777);
        }

        renameSync(join(tmp, name), dest);
      };

      swap("install.sh");

      swap("SKILL.md");

      rmSync(tmp, { recursive: true, force: true });
    } else {
      chmodSync(tmp, 0o755);

      renameSync(tmp, skillDir);
    }
  } catch (error) {
    if (tmp) {
      rmSync(tmp, { recursive: true, force: true });
    }

    if (skillsDirCreated) {
      try {
        rmdirSync(skillsDir);
      } catch {
      }
    }

    throw error;
  }

  return skillsDirCreated;
}

function fail(msg: string): never {
  console.error(msg);

  process.exit(1);
}

function main() {
  const argv = process.argv.slice(2);
  let rootArg: string | null = null;
  let write = false;
  let addIds: Array<string> | null = null;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];

    if (a === "--write") {
      write = true;
    } else if (a === "--add") {
      const next = argv[i + 1] ?? "";
      const isList = !next.startsWith("--") && !next.includes("/");

      if (isList) {
        i++;
      }

      addIds = (isList ? next : "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (!a.startsWith("--") && rootArg === null) {
      rootArg = a;
    }
  }

  const root = resolve(rootArg ?? ".");
  const skillDir = join(root, ".claude", "skills", "init-dev-environment");

  let found: Detection;

  try {
    found = detect(root);
  } catch (error) {
    return fail(errorMessage(error));
  }

  const skillExists = existsSync(skillDir);
  const listed = skillExists ? skillToolIds(skillDir, found.ids) : null;
  const missingTools = listed ? found.tools.map((t) => t.id).filter((id) => !listed.includes(id)) : null;
  const out: JsonFields = { root, tools: found.tools, manual: found.manual, skillDir, skillExists, missingTools };

  if (write) {
    const wrote = found.tools.length > 0 && !skillExists;
    let skillsDirCreated = false;

    if (wrote) {
      try {
        skillsDirCreated = writeSkill(
          root,
          found.tools.map((t) => t.id),
          found.manual,
          false,
        );
      } catch (error) {
        return fail(`Failed to write ${skillDir}: ${errorMessage(error)}`);
      }
    }

    out.wrote = wrote;
    out.skillsDirCreated = skillsDirCreated;
  }

  if (addIds) {
    const requested = new Set(addIds);
    const added = (missingTools ?? []).filter((id) => requested.has(id));

    if (added.length) {
      const keep = new Set([...(listed ?? []), ...added]);

      try {
        writeSkill(
          root,
          found.ids.filter((id) => keep.has(id)),
          found.manual,
          true,
        );
      } catch (error) {
        return fail(`Failed to update ${skillDir}: ${errorMessage(error)}`);
      }
    }

    out.added = added;
  }

  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
}

main();
