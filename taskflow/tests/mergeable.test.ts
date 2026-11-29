// Unit tests of run() in src/bin/mergeable.ts: the deadline (no spawn once it passed, a capped timeout is the
// deadline), the missing-program code and the output capture. No wall-clock thresholds: only error types and results.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { DeadlineError, run, setDeadline, SPAWN_TIMEOUT_MS } from "../src/bin/mergeable.ts";

/** Throwaway directories, removed after each test. */
const made: string[] = [];

afterEach(() => {
  setDeadline(Infinity);
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("run()", () => {
  test("a deadline in the past throws DeadlineError and spawns nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "tf-mergeable-"));
    made.push(dir);
    const marker = join(dir, "touched");
    setDeadline(Date.now() - 1);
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
    const r = run(process.execPath, ["-e", "process.stdout.write('out\\n\\n'); process.stderr.write(' err \\n'); process.exitCode = 3"]);
    expect(r.ok).toBe(false);
    expect(r.out).toBe("out");
    expect(r.err).toBe("err");
  });

  test("a child that outlives a deadline below the per-spawn cap throws DeadlineError", () => {
    setDeadline(Date.now() + 300);
    expect(() => run(process.execPath, ["-e", "setTimeout(() => {}, 5000)"])).toThrow(DeadlineError);
  });

  test("the per-spawn cap is 120 s", () => {
    expect(SPAWN_TIMEOUT_MS).toBe(120_000);
  });
});
