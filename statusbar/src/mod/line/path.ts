const WINDOWS = /^(?:[A-Za-z]:|\\\\)/;

/**
 * Cuts the trailing separators off a path.
 *
 * @param path - A POSIX or Windows path.
 * @returns The path without trailing separators.
 */
export function stripSep(path: string) {
  return path.replace(WINDOWS.test(path) ? /[/\\]+$/ : /\/+$/, "");
}

/**
 * The index of the last separator of a path.
 *
 * @param path - A POSIX or Windows path.
 * @returns The index, or -1 without a separator.
 */
export function lastSep(path: string) {
  return WINDOWS.test(path) ? Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) : path.lastIndexOf("/");
}

/**
 * Whether a path is absolute, POSIX or Windows.
 *
 * @param path - The path to test.
 * @returns True for `/x`, `\\x` and `C:\x`.
 */
export function isAbsolute(path: string) {
  return path.startsWith("/") || path.startsWith("\\") || /^[A-Za-z]:[/\\]/.test(path);
}

/**
 * Resolves `.` and `..` segments and empty segments of a path.
 *
 * @param path - A POSIX or Windows path.
 * @returns The normalized path, with `/` separators.
 */
export function normalizePath(path: string) {
  const parts = path.split(WINDOWS.test(path) ? /[/\\]/ : "/");
  const first = parts[0] ?? "";
  const rooted = first === "" || /^[A-Za-z]:$/.test(first);
  const out: Array<string> = [];

  for (const segment of rooted ? parts.slice(1) : parts) {
    if (segment === "" || segment === ".") {
      continue;
    }

    if (segment !== "..") {
      out.push(segment);

      continue;
    }

    if (out.length > 0 && out.at(-1) !== "..") {
      out.pop();
    } else if (!rooted) {
      out.push("..");
    }
  }

  return rooted ? `${first}/${out.join("/")}` : out.join("/") || ".";
}
