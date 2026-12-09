#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { findConfig } from "./find-config.js";

interface RefPlugin {
  id: string;
  npm?: string;
  extensions: Array<string>;
  fileNames?: Array<string>;
}

const isRefPlugin = (value: unknown): value is RefPlugin =>
  typeof value === "object"
  && value !== null
  && "id" in value
  && typeof value.id === "string"
  && "extensions" in value
  && Array.isArray(value.extensions);

interface ScanResult {
  code: number;
  status: string;
  config: string;
  lines: Array<string>;
}

const keep = (m: string) => (m[0] === "\"" ? m : "");

function stripJsonc(text: string) {
  return text
    .replaceAll(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, keep)
    .replaceAll(/"(?:\\.|[^"\\])*"|,(?=\s*[\]}])/g, keep);
}

function inConfig(p: RefPlugin, entries: Array<string>) {
  const prefix = `https://plugins.dprint.dev/${p.id}-`;
  const npm = p.npm;

  return entries.some(
    (e) =>
      (e.startsWith(prefix) && /^(v?\d|latest\.)/.test(e.slice(prefix.length)))
      || (npm !== undefined
        && (e === `npm:${npm}`
          || e.startsWith(`npm:${npm}@`)
          || e.startsWith(`npm:${npm}/`)
          || e.includes(`node_modules/${npm}/`))),
  );
}

function fileType(path: string, names: Set<string>) {
  const base = path.slice(path.lastIndexOf("/") + 1);

  if (names.has(base)) {
    return base;
  }

  const dot = base.lastIndexOf(".");

  return dot > 0 ? "." + base.slice(dot + 1) : null;
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
function scan(args: Array<string>): ScanResult {
  if (args.length > 0) {
    process.stderr.write("usage: node scan-plugins.mjs (takes no arguments)\n");

    return { code: 2, status: "error", config: "-", lines: [] };
  }

  const cwd = process.cwd();
  const cfg = findConfig(cwd);

  if (cfg === null) {
    return { code: 11, status: "noconfig", config: "-", lines: [] };
  }

  const config = cfg.name;
  const configPath = join(cfg.dir, cfg.name);

  if (cfg.dir !== resolve(cwd)) {
    process.stderr.write(`scan-plugins: config found above the cwd: ${configPath}\n`);
  }

  let entries: Array<string>;

  try {
    const raw = readFileSync(configPath, "utf8");

    if (raw.startsWith("\uFEFF")) {
      throw new Error("starts with a UTF-8 BOM, which dprint rejects");
    }

    const parsed: unknown = JSON.parse(stripJsonc(raw));

    if (typeof parsed !== "object" || parsed === null) {
      throw new Error("expected a JSON object at the top level");
    }

    const doc: { plugins?: unknown; extends?: unknown } = parsed;
    const plugins = doc.plugins;

    if (plugins !== undefined && !Array.isArray(plugins)) {
      throw new Error("\"plugins\" is not an array");
    }

    entries = (Array.isArray(plugins) ? plugins : []).filter(
      (e: unknown): e is string => typeof e === "string",
    );

    if (doc.extends !== undefined) {
      process.stderr.write(
        `scan-plugins: ${config} uses "extends"; plugins of extended configs are not checked\n`,
      );
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);

    process.stderr.write(`scan-plugins: cannot read ${config}: ${msg}\n`);

    return { code: 2, status: "error", config, lines: [] };
  }

  let files: Array<string>;

  try {
    const out = execFileSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      {
        encoding: "utf8",
        timeout: 60_000,
        maxBuffer: 256 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    files = out.split("\0").filter((f) => f !== "");
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);

    process.stderr.write(`scan-plugins: 'git ls-files' failed: ${msg}\n`);

    return { code: 2, status: "error", config, lines: [] };
  }

  let ref: Array<RefPlugin>;

  try {
    const doc: unknown = JSON.parse(
      readFileSync(new URL("./dprint-plugins.json", import.meta.url), "utf8"),
    );

    const list: unknown = typeof doc === "object" && doc !== null && "plugins" in doc ? doc.plugins : undefined;

    if (!Array.isArray(list) || !list.every(isRefPlugin)) {
      throw new Error("\"plugins\" is not an array of plugin entries");
    }

    ref = list;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);

    process.stderr.write(
      `scan-plugins: cannot read dprint-plugins.json: ${msg}\n`,
    );

    return { code: 2, status: "error", config, lines: [] };
  }

  const candidates = new Map<string, Array<RefPlugin>>();
  const names = new Set<string>();

  const add = (key: string, p: RefPlugin) => {
    const list = candidates.get(key);

    if (list) {
      list.push(p);
    } else {
      candidates.set(key, [p]);
    }
  };

  for (const p of ref) {
    for (const x of p.extensions) {
      add("." + x, p);
    }

    for (const n of p.fileNames ?? []) {
      names.add(n);

      add(n, p);
    }
  }

  const counts = new Map<string, number>();

  for (const f of files) {
    const t = fileType(f, names);

    if (t !== null) {
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }

  const found: Array<{ type: string; n: number; ids: Array<string> }> = [];

  for (const [type, n] of counts) {
    const c = candidates.get(type);

    if (c === undefined || c.some((p) => inConfig(p, entries))) {
      continue;
    }

    found.push({ type, n, ids: c.map((p) => p.id) });
  }

  found.sort((a, b) => b.n - a.n || (a.type < b.type ? -1 : 1));

  const lines = found.map(
    (x) => `type=${x.type} files=${x.n} candidates=${x.ids.join(",")}`,
  );

  return {
    code: lines.length ? 10 : 0,
    status: lines.length ? "missing" : "ok",
    config,
    lines,
  };
}

const r = scan(process.argv.slice(2));
const missing = r.code === 0 || r.code === 10 ? String(r.lines.length) : "-";

process.stdout.write(
  [`status=${r.status} config=${r.config} missing=${missing}`, ...r.lines].join(
    "\n",
  ) + "\n",
);

process.exitCode = r.code;
