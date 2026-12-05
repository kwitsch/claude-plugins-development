import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, test } from "vitest";
import { makeEnv } from "../../../test/support/lint-hook.ts";
import type { LintEnv } from "../../../test/support/lint-hook.ts";
import { POOL_AGENT, poolOwnerOf } from "../edits/pool.ts";
import { journal, ownerOf } from "../edits/records.ts";
import { fileChangedHandler } from "./file-changed.ts";

const REAL_PATH = process.env.PATH;

let sessions = 0;
const sid = () => `pool-test-${sessions++}`;
const owned = (owner: string) => [...journal.keys()].filter((n) => n.endsWith(`-${owner}.json`));

let shared: LintEnv;

function git(e: LintEnv, ...args: Array<string>) {
  const r = spawnSync("git", args, {
    cwd: e.cwd,
    encoding: "utf8",
    env: { PATH: REAL_PATH, HOME: e.home, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" },
  });

  assert.equal(r.status, 0, r.stderr);
}

beforeAll(() => {
  shared = makeEnv();

  shared.recStub("shellcheck", 1);

  git(shared, "init", "-q");

  shared.file("modified.sh", "echo a\n");

  shared.file("clean.sh", "echo a\n");

  shared.file("linted.sh", "echo a\n");

  shared.file(".gitignore", "ignored.sh\n");

  shared.file("ignored.sh", "echo a\n");

  git(shared, "add", ".");

  git(shared, "commit", "-q", "-m", "init");
});

async function inEnv(body: (e: LintEnv) => Promise<void>) {
  const e = shared;

  writeFileSync(e.record, "");

  const keys = ["PATH", "OUT", "RECORD", "HOME", "GIT_CONFIG_NOSYSTEM", "UNIVERSAL_LINT_SETTLE_MS", "CLAUDE_PLUGIN_DATA"];
  const keep = keys.map((k) => [k, process.env[k]] as const);

  Object.assign(process.env, { PATH: `${e.bin}${path.delimiter}${process.env.PATH ?? ""}`, OUT: "a.sh:1:6: note: m [SC2086]", RECORD: e.record, HOME: e.home, GIT_CONFIG_NOSYSTEM: "1", UNIVERSAL_LINT_SETTLE_MS: "0", CLAUDE_PLUGIN_DATA: e.data });

  try {
    await body(e);
  } finally {
    for (const [k, v] of keep) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

const payload = (e: LintEnv, fp: string, session_id: string, agent_id?: string) => {
  const base = { cwd: e.cwd, file_path: fp, event: "change", session_id, hook_event_name: "FileChanged" };

  return agent_id === undefined ? base : { ...base, agent_id };
};

test("a pool payload on a modified file is journaled under the pool owner, runs no linter and holds nothing", async () => {
  await inEnv(async (e) => {
    const fp = e.file("modified.sh", "echo changed\n");
    const s = sid();

    assert.deepEqual(await fileChangedHandler(payload(e, fp, s, POOL_AGENT)), {});

    assert.deepEqual(e.lines(), [], "no linter was spawned");

    assert.equal(owned(poolOwnerOf(s)).length, 1, "the record stays for the sweep");

    assert.deepEqual(owned(ownerOf({ cwd: "", session_id: s })), [], "nothing under the main owner");
  });
});

test("a pool payload on a git-clean file deletes its record: the git skips come before the pool return", async () => {
  await inEnv(async (e) => {
    const fp = path.join(e.cwd, "clean.sh");
    const s = sid();

    assert.deepEqual(await fileChangedHandler(payload(e, fp, s, POOL_AGENT)), {});

    assert.deepEqual(owned(poolOwnerOf(s)), []);

    assert.deepEqual(e.lines(), []);
  });
});

test("a pool payload on a git-ignored file deletes its record", async () => {
  await inEnv(async (e) => {
    const fp = e.file("ignored.sh", "echo changed\n");
    const s = sid();

    assert.deepEqual(await fileChangedHandler(payload(e, fp, s, POOL_AGENT)), {});

    assert.deepEqual(owned(poolOwnerOf(s)), []);

    assert.deepEqual(e.lines(), []);
  });
});

test("a payload without the pool agent lints as before, under the main owner", async () => {
  await inEnv(async (e) => {
    const fp = e.file("linted.sh", "echo changed\n");
    const s = sid();

    const out = await fileChangedHandler(payload(e, fp, s));

    assert.match(String(out.hookSpecificOutput?.additionalContext), /SC2086/);

    assert.equal(e.lines().length, 1, "the linter ran");

    assert.deepEqual(owned(poolOwnerOf(s)), []);
  });
});
