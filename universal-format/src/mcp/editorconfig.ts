import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { matchGlob, normalizeProps, parseEditorconfig } from "./editorconfig-parse.js";
import type { EditorConfigProps, ParsedEditorconfig } from "./editorconfig-parse.js";
import type { FormatTool } from "./registry.js";

/** What a tool is run with: its argv, or `skip` for a style it cannot honor. */
export type Invocation = { argv: Array<string> } | { skip: true };

/**
 * Builds the argv of a tool from its strategy, a governing tool-native config and the resolved `.editorconfig`.
 *
 * @param tool - The formatter.
 * @param opts - `hasNativeConfig`: a tool-native config governs the file; `editorconfig`: the resolved properties, or null when no `.editorconfig` was found.
 * @returns The argv (without the stdin tail), or `skip` for a hard style conflict.
 */
export function buildInvocation(tool: FormatTool, opts: { hasNativeConfig?: boolean; editorconfig?: EditorConfigProps | null } = {}) {
  const { hasNativeConfig = false, editorconfig = null } = opts;

  if (tool.strategy !== "mapped" || hasNativeConfig || !editorconfig || !Object.hasOwn(MAPPERS, tool.name)) {
    return { argv: tool.base.slice() };
  }

  return MAPPERS[tool.name](tool.base, editorconfig);
}

interface Mappers {
  [tool: string]: (base: Array<string>, ec: EditorConfigProps) => Invocation;
}

const MAPPERS: Mappers = {
  ruff(base, ec) {
    const argv = base.slice();

    if (typeof ec.max_line_length === "number") {
      argv.push("--line-length", String(ec.max_line_length));
    }

    if (ec.indent_style === "tab" || ec.indent_style === "space") {
      argv.push("--config", `format.indent-style='${ec.indent_style}'`);
    }

    if (typeof ec.indent_size === "number") {
      argv.push("--config", `indent-width=${ec.indent_size}`);
    }

    return { argv };
  },
  black(base, ec) {
    if (ec.indent_style === "tab") {
      return { skip: true };
    }

    const argv = base.slice();

    if (typeof ec.max_line_length === "number") {
      argv.push("--line-length", String(ec.max_line_length));
    }

    return { argv };
  },
  rustfmt(base, ec) {
    const argv = base.slice();

    if (typeof ec.max_line_length === "number") {
      argv.push("--config", `max_width=${ec.max_line_length}`);
    }

    if (ec.indent_style === "tab") {
      argv.push("--config", "hard_tabs=true");
    } else if (ec.indent_style === "space") {
      argv.push("--config", "hard_tabs=false");
    }

    if (typeof ec.indent_size === "number") {
      argv.push("--config", `tab_spaces=${ec.indent_size}`);
    }

    return { argv };
  },
};

/**
 * Whether a tool-native config governs a file: walks from the file's directory up to `cwd` (inclusive).
 *
 * @param fileDir - The file's directory.
 * @param cwd - Where the walk ends.
 * @param entries - A file name (must exist), or a file plus a TOML section it must hold (`[section]` or `[section.*]`).
 * @returns True on the first match.
 */
export function findNativeConfig(fileDir: string, cwd: string, entries: Array<string | { file: string; section: string }>) {
  let dir = fileDir;

  for (;;) {
    for (const entry of entries) {
      if (typeof entry === "string") {
        if (existsSync(path.join(dir, entry))) {
          return true;
        }

        continue;
      }

      const p = path.join(dir, entry.file);

      if (!existsSync(p)) {
        continue;
      }

      let text = "";

      try {
        text = readFileSync(p, "utf8");
      } catch {
      }

      const escaped = entry.section.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

      if (new RegExp(String.raw`^\s*\[` + escaped + String.raw`(\.[^\]]*)?\]`, "m").test(text)) {
        return true;
      }
    }

    if (dir === cwd) {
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
 * Resolves the `.editorconfig` properties of a file: walks from its directory up to `cwd` (inclusive), stops after a
 * file with `root = true`; nearer files and later sections win.
 *
 * @param file - The file.
 * @param cwd - Where the walk ends.
 * @param opts - `unbounded`: walk to the filesystem root instead, as prettier's own lookup does.
 * @returns `found` (any `.editorconfig` was read) and the normalised properties.
 */
export function resolveEditorconfig(file: string, cwd: string, opts: { unbounded?: boolean } = {}) {
  const { unbounded = false } = opts;
  const basename = path.basename(file);
  const parsed: Array<ParsedEditorconfig> = [];
  let dir = path.dirname(file);

  for (;;) {
    const p = path.join(dir, ".editorconfig");

    if (existsSync(p)) {
      let text: string | undefined;

      try {
        text = readFileSync(p, "utf8");
      } catch {
      }

      if (text !== undefined) {
        const pf = parseEditorconfig(text);

        parsed.push(pf);

        if (pf.root) {
          break;
        }
      }
    }

    if (!unbounded && dir === cwd) {
      break;
    }

    const parent = path.dirname(dir);

    if (parent === dir) {
      break;
    }

    dir = parent;
  }

  if (parsed.length === 0) {
    return { found: false, props: {} };
  }

  const raw: Record<string, string> = {};

  for (const pf of parsed.slice().reverse()) {
    for (const section of pf.sections) {
      if (matchGlob(section.glob, basename)) {
        Object.assign(raw, section.props);
      }
    }
  }

  return { found: true, props: normalizeProps(raw) };
}
