/** The `.editorconfig` properties this plugin understands, normalised by {@link normalizeProps}. */
export type EditorConfigProps = {
  /** `tab` or `space`, lower case. */
  indent_style?: string;
  /** A positive integer, or the literal `tab`. */
  indent_size?: number | "tab";
  /** A positive integer; `off` counts as not set. */
  max_line_length?: number;
  /** Lower case. */
  end_of_line?: string;
};

/** A parsed `.editorconfig` file. */
export type ParsedEditorconfig = {
  /** Whether the file declares `root = true`. */
  root: boolean;
  /** The sections in file order. */
  sections: Array<{ glob: string; props: Record<string, string> }>;
};

/**
 * Parses `.editorconfig` text. Comments (`#`, `;`) and blank lines are ignored; keys before the first section count
 * only for `root`.
 *
 * @param text - The file content.
 * @returns `root` and the sections with their raw properties (keys lower case).
 */
// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export function parseEditorconfig(text: string): ParsedEditorconfig {
  let root = false;
  const sections: ParsedEditorconfig["sections"] = [];
  let current: ParsedEditorconfig["sections"][number] | null = null;

  for (const line of String(text).split(/\r?\n/)) {
    const s = line.trim();

    if (!s || s.startsWith("#") || s.startsWith(";")) {
      continue;
    }

    const sec = /^\[(.*)\]$/.exec(s);

    if (sec) {
      current = { glob: sec[1].trim(), props: {} };

      sections.push(current);

      continue;
    }

    const eq = s.indexOf("=");

    if (eq === -1) {
      continue;
    }

    const key = s.slice(0, eq).trim().toLowerCase();
    const value = s.slice(eq + 1).trim();

    if (!current) {
      if (key === "root") {
        root = value.toLowerCase() === "true";
      }

      continue;
    }

    current.props[key] = value;
  }

  return { root, sections };
}

/**
 * Matches a section glob against a file's base name. Supported: `*`, `**`, `?`, `{a,b}`; a glob with a path separator,
 * a character class, a negation or a brace range never matches (no mapping rather than a wrong one).
 *
 * @param glob - The section glob.
 * @param basename - The file's base name.
 * @returns True when the glob matches.
 */
export function matchGlob(glob: string, basename: string) {
  return globToRegExp(glob)?.test(basename) ?? false;
}

function escapeGlobChar(s: string) {
  return s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function globToRegExp(glob: string) {
  if (glob.includes("/") || glob.includes("[") || glob.includes("]") || glob.includes("!")) {
    return null;
  }

  if (/\{[^}]*\.\.[^}]*\}/.test(glob)) {
    return null;
  }

  let re = "";

  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];

    if (c === "*") {
      if (glob[i + 1] === "*") {
        re += ".*";

        i++;
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += ".";
    } else if (c === "{") {
      const end = glob.indexOf("}", i);

      if (end === -1) {
        return null;
      }

      re += "(?:" + glob.slice(i + 1, end).split(",").map(escapeGlobChar).join("|") + ")";

      i = end;
    } else {
      re += escapeGlobChar(c);
    }
  }

  return new RegExp("^" + re + "$");
}

function positive(v: string) {
  const n = Number(v);

  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function normalizeProps(raw: Record<string, string>) {
  const out: EditorConfigProps = {};

  if (raw.indent_style) {
    out.indent_style = raw.indent_style.toLowerCase();
  }

  if (raw.indent_size !== undefined) {
    const size = raw.indent_size.toLowerCase() === "tab" ? "tab" : positive(raw.indent_size);

    if (size !== undefined) {
      out.indent_size = size;
    }
  }

  if (raw.max_line_length !== undefined && raw.max_line_length.toLowerCase() !== "off") {
    const n = positive(raw.max_line_length);

    if (n !== undefined) {
      out.max_line_length = n;
    }
  }

  if (raw.end_of_line) {
    out.end_of_line = raw.end_of_line.toLowerCase();
  }

  return out;
}
