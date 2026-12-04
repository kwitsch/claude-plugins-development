import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { execFileAsync } from "./io.js";

export function gitDirOf(dir: string) {
  for (let d = dir;; d = path.dirname(d)) {
    const dotGit = path.join(d, ".git");
    let isDir: boolean;

    try {
      isDir = statSync(dotGit).isDirectory();
    } catch {
      if (d === path.dirname(d)) {
        return null;
      }

      continue;
    }

    if (isDir) {
      return dotGit;
    }

    try {
      const content = readFileSync(dotGit, "utf8");
      const target = content.startsWith("gitdir: ") ? content.slice(8).replace(/[\r\n]+$/, "") : "";

      return target ? path.resolve(d, target) : null;
    } catch {
      return null;
    }
  }
}

export async function isGitIgnored(fp: string) {
  let cwd = path.dirname(fp);

  while (!existsSync(cwd) && cwd !== path.dirname(cwd)) {
    cwd = path.dirname(cwd);
  }

  try {
    await execFileAsync("git", ["--no-optional-locks", "check-ignore", "-q", "--", fp], { cwd, timeout: 10_000 });

    return true;
  } catch {
    return false;
  }
}

// oxlint-disable-next-line landmines/no-explicit-return-types -- inferring this type breaks callers
export async function gitChanged(root: string): Promise<((real: string) => boolean) | null> {
  try {
    const opts = { cwd: root, encoding: "utf8" as const, timeout: 10_000, maxBuffer: 64 * 1024 * 1024 };

    const [top, status] = await Promise.all([
      execFileAsync("git", ["--no-optional-locks", "rev-parse", "--show-toplevel"], opts),
      execFileAsync("git", ["--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", "--ignore-submodules=none", "--untracked-files=normal"], opts),
    ]);

    const base = top.stdout.trim();

    if (!base) {
      return null;
    }

    const entries = new Set<string>();

    for (const entry of status.stdout.split("\0")) {
      if (entry.length < 4) {
        continue;
      }

      entries.add(path.join(base, entry.slice(3)).replace(/\/+$/, "").toLowerCase());
    }

    return (real) => {
      for (let p = real; p.length > base.length; p = path.dirname(p)) {
        if (entries.has(p.toLowerCase())) {
          return true;
        }
      }

      return false;
    };
  } catch {
    return null;
  }
}
