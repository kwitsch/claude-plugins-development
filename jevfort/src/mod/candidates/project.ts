import type { Io } from "../engine/io.js";
import { isRecord } from "../jev/answers.js";
import { bash, clipScript } from "./candidates.js";
import type { Candidate } from "./candidates.js";
import { isSafeScript, SAFE_MAKE } from "./safety.js";

const NO_SCRIPTS: Record<string, string> = {};

function scriptsOf(pkg: string) {
  try {
    const parsed: unknown = JSON.parse(pkg.replace(/^﻿/, ""));
    const found = isRecord(parsed) ? parsed["scripts"] : undefined;

    return isRecord(found) ? Object.fromEntries(Object.entries(found).filter((entry): entry is [string, string] => typeof entry[1] === "string")) : NO_SCRIPTS;
  } catch {
    return NO_SCRIPTS;
  }
}

async function packageRunner(io: Io, cwd: string) {
  const locks = [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["bun.lockb", "bun"], ["bun.lock", "bun"]] as const;

  const found = await Promise.all(locks.map(([file]) => io.exists(`${cwd}/${file}`).catch(() => false)));

  return locks.find((_, i) => found[i])?.[1] ?? "npm";
}

/**
 * The project's own commands Jev may take: git, package scripts, Makefile targets, Rust, Go and Python test runs.
 *
 * @param io - The engine.
 * @param cwd - The session's working directory.
 * @returns The candidates.
 */
export async function projectCommands(io: Io, cwd: string) {
  const out: Array<Candidate> = [];
  const has = (file: string) => io.exists(`${cwd}/${file}`).catch(() => false);
  const read = (file: string) => io.read(`${cwd}/${file}`).catch(() => undefined);

  const [git, pkg, makefile, cargo, gomod, pytestIni, conftest, pyproject] = await Promise.all([has(".git"), read("package.json"), read("Makefile"), has("Cargo.toml"), has("go.mod"), has("pytest.ini"), has("conftest.py"), read("pyproject.toml")]);

  if (git) {
    out.push(bash("git status --short && git diff --stat", "Show what changed: which files are modified, staged or untracked, with a per-file count of changed lines"), bash("git diff", "Show the full line-by-line diff of unstaged changes"), bash("git log --oneline -n 15", "Show the 15 most recent commits"));
  }

  if (typeof pkg === "string") {
    const scripts = scriptsOf(pkg);

    const runner = await packageRunner(io, cwd);

    for (const name of Object.keys(scripts).filter((n) => isSafeScript(n) && typeof scripts[n] === "string")) {
      const command = name === "test" && runner !== "bun" ? `${runner} test` : `${runner} run ${name}`;

      out.push(bash(command, `Run the project's "${name}" script (${clipScript(scripts[name])})`));
    }
  }

  if (typeof makefile === "string") {
    const targets = new Set([...makefile.matchAll(/^([A-Za-z][\w-]*):(?!=)/gm)].map((m) => m[1]));

    for (const t of [...targets].filter((t) => SAFE_MAKE.test(t))) {
      out.push(bash(`make ${t}`, `Run the Makefile's "${t}" target`));
    }
  }

  if (cargo) {
    out.push(bash("cargo test", "Run the Rust tests"), bash("cargo check", "Type-check the Rust project"), bash("cargo clippy", "Lint the Rust project"));
  }

  if (gomod) {
    out.push(bash("go test ./...", "Run the Go tests"), bash("go vet ./...", "Vet the Go code"), bash("go build ./...", "Build the Go packages"));
  }

  if (pytestIni || conftest || /\[tool\.pytest/.test(String(pyproject ?? ""))) {
    out.push(bash("python -m pytest -q", "Run the Python tests"));
  }

  return out;
}
