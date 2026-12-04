import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DeadlineError } from "../src/bin/errors.ts";
import { ensureMergeable } from "../src/bin/mergeable.ts";
import { run, setDeadline, SPAWN_TIMEOUT_MS } from "../src/bin/run.ts";

const made: Array<string> = [];

const envBackup: Record<string, string | undefined> = {};

function setEnv(k: string, v: string): void {
  if (!(k in envBackup)) {
    envBackup[k] = process.env[k];
  }

  process.env[k] = v;
}

afterEach(() => {
  vi.restoreAllMocks();

  vi.resetModules();

  for (const [k, v] of Object.entries(envBackup)) {
    if (v === undefined) {
      Reflect.deleteProperty(process.env, k);
    } else {
      process.env[k] = v;
    }

    Reflect.deleteProperty(envBackup, k);
  }

  setDeadline(Infinity);

  for (const d of made.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

describe("run()", () => {
  test("a deadline in the past throws DeadlineError and spawns nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "tf-mergeable-"));

    made.push(dir);

    const marker = join(dir, "touched");

    setDeadline(0, () => 1);

    expect(() => run(process.execPath, ["-e", `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "x")`])).toThrow(DeadlineError);
    expect(existsSync(marker)).toBe(false);
  });

  test("without a deadline the command runs and succeeds", () => {
    const r = run(process.execPath, ["-e", ""]);

    expect(r.ok).toBe(true);
    expect(r.code).toBeUndefined();
  });

  test("a missing program reports ENOENT and is not ok", () => {
    const r = run("taskflow-no-such-program-4711", []);

    expect(r.ok).toBe(false);
    expect(r.code).toBe("ENOENT");
  });

  test("stdout and stderr are captured: stdout without trailing newlines, stderr trimmed", () => {
    const r = run(process.execPath, ["-e", String.raw`process.stdout.write('out\n\n'); process.stderr.write(' err \n'); process.exitCode = 3`]);

    expect(r.ok).toBe(false);
    expect(r.out).toBe("out");
    expect(r.err).toBe("err");
  });

  const hang = ["-e", "setTimeout(() => {}, 30000)"];

  test("left < the spawn cap: the timeout is capped to the time left and its ETIMEDOUT is a DeadlineError", () => {
    setDeadline(100, () => 0, 200);

    expect(() => run(process.execPath, hang)).toThrow(DeadlineError);
  });

  test("left >= the spawn cap (also exactly equal): the cap applies and its ETIMEDOUT is an ordinary failure", () => {
    for (const at of [10_000, 200]) {
      setDeadline(at, () => 0, 200);

      const r = run(process.execPath, hang);

      expect(r.ok).toBe(false);
      expect(r.code).toBe("ETIMEDOUT");
    }
  });

  test("the per-spawn cap is 120 s", () => {
    expect(SPAWN_TIMEOUT_MS).toBe(120_000);
  });
});

const STUB = `#!${process.execPath}
const fs = require("node:fs");
const a = process.argv.slice(2);
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify(a) + "\\n");
if (process.argv[1].endsWith("gh")) {
  console.log(JSON.stringify({ mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" }));
} else if (a[0] === process.env.STUB_HANG && a[1] !== "--abort") {
  setTimeout(() => {}, 30000);
} else if (a[0] === "rev-parse" && a.includes("MERGE_HEAD")) {
  process.exit(process.env.STUB_MERGE_HEAD === "1" ? 0 : 1);
} else if (a[0] === "rev-parse") {
  console.log("abc1234");
}
`;

function conflictRun(trigger: string, hangOn: string, mergeHead: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "tf-mergeable-"));

  made.push(dir);

  for (const n of ["gh", "git"]) {
    writeFileSync(join(dir, n), STUB);

    chmodSync(join(dir, n), 0o755);
  }

  const log = join(dir, "log");

  writeFileSync(log, "");

  setEnv("PATH", dir);

  setEnv("STUB_LOG", log);

  setEnv("STUB_HANG", hangOn);

  setEnv("STUB_MERGE_HEAD", mergeHead ? "1" : "0");

  setEnv("SHIP_MERGE_POLL_RETRIES", "1");

  setEnv("SHIP_MERGE_POLL_INTERVAL", "0");

  const calls = (): Array<Array<string>> =>
    readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l): Array<string> => JSON.parse(l));

  setDeadline(1_000_000, () => (calls().some((c) => c[0] === trigger) ? 1_000_000 - 100 : 0));

  let err: unknown;

  try {
    ensureMergeable("github", "feature", "main", "7");
  } catch (error) {
    err = error;
  }

  return { err, calls: calls() };
}

describe("a deadline during the conflict merge", () => {
  test("git merge killed by the deadline: the merge in progress is aborted, then the DeadlineError is rethrown", () => {
    const { err, calls } = conflictRun("fetch", "merge", true);

    expect(err).toBeInstanceOf(DeadlineError);
    expect(calls).toContainEqual(["merge", "--abort"]);
  });

  test("no MERGE_HEAD: nothing to abort", () => {
    const { err, calls } = conflictRun("fetch", "merge", false);

    expect(err).toBeInstanceOf(DeadlineError);
    expect(calls).not.toContainEqual(["merge", "--abort"]);
  });

  test("git push killed after a finished merge: the unpushed merge commit is named and nothing is aborted", () => {
    const { err, calls } = conflictRun("merge", "push", false);

    expect(err).toBeInstanceOf(DeadlineError);
    expect(err).toHaveProperty("note", expect.stringContaining("abc1234"));
    expect(calls).not.toContainEqual(["merge", "--abort"]);
  });
});

describe("ship-pr.ts with an already-passed deadline", () => {
  test("prints exactly one blocked JSON line", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tf-mergeable-"));

    made.push(dir);

    const title = join(dir, "title");
    const body = join(dir, "body");

    writeFileSync(title, "T\n");

    writeFileSync(body, "B\n");

    // oxlint-disable-next-line landmines/no-test-doubles -- ship-pr.ts sets a 540 s deadline from the global clock at import and no seam passes time; fake timers cannot advance inside its synchronous run
    vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(1e12);

    const argv = process.argv;

    process.argv = ["node", "ship-pr", "feature", "main", "--title-file", title, "--body-file", body];

    const stdout = vi.spyOn(process.stdout, "write");

    try {
      // oxlint-disable-next-line landmines/no-cold-import-in-test -- the import itself is the test: ship-pr.ts must start no work at import
      await import("../src/bin/ship-pr.ts");
    } finally {
      process.argv = argv;
      process.exitCode = undefined;
    }

    const written = stdout.mock.calls.map(([c]) => String(c)).filter((c) => c.includes("\"status\""));

    expect(written).toHaveLength(1);

    const res: { status: string; detail: string } = JSON.parse(written[0]);

    expect(res.status).toBe("blocked");
    expect(res.detail).toContain("deadline");
  });
});
