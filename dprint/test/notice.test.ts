import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test as plainTest } from "vitest";
import { CONFIG_NAMES as MOD_TEST_CONFIG_NAMES } from "../claude-tests/config-names.ts";
import { CONFIG_NAMES as PROBE_CONFIG_NAMES } from "../src/hooks/probe.ts";
import { register } from "../src/hooks/register.ts";
import { CONFIG_NAMES } from "../src/skills/dprint/config-names.ts";

const SRC = path.resolve(import.meta.dirname, "../src");

plainTest("registers exactly session.start and tool.call for Bash, EnterWorktree and ExitWorktree", () => {
  const out: Array<{ event: string; matcher: unknown; hook: unknown }> = [];

  register((event: string, a: unknown, b?: unknown) => {
    out.push(b === undefined ? { event, matcher: undefined, hook: a } : { event, matcher: a, hook: b });
  });

  assert.deepEqual(
    out.map(({ event, matcher }) => ({ event, matcher })),
    [
      { event: "session.start", matcher: undefined },
      { event: "tool.call", matcher: { tool: "Bash" } },
      { event: "tool.call", matcher: { tool: "EnterWorktree" } },
      { event: "tool.call", matcher: { tool: "ExitWorktree" } },
    ],
  );

  for (const h of out) {
    assert.equal(typeof h.hook, "function");
  }
});

plainTest("the config names copied into claude-tests/ equal the shared CONFIG_NAMES", () => {
  assert.deepEqual(MOD_TEST_CONFIG_NAMES, [...CONFIG_NAMES]);
});

plainTest("the module's own config names equal the shared CONFIG_NAMES", () => {
  assert.deepEqual([...PROBE_CONFIG_NAMES], [...CONFIG_NAMES]);
});

const readSrc = (f) => readFileSync(path.join(SRC, f), "utf8");

const constNumber = (src, name) => new RegExp(`const ${name} = ([\\d_]+);`).exec(src)?.[1];

const minVersion = (src) => /^(?:export )?const MIN_VERSION = "([0-9.]+)";$/m.exec(src)?.[1];

plainTest("the probe constants, MIN_VERSION and version regex equal the shared sources'", () => {
  const notice = readSrc("hooks/probe.ts");
  const find = readSrc("skills/dprint/find-dprint.ts");
  const check = readSrc("skills/dprint/check-dprint.ts");

  assert.ok(constNumber(find, "NPX_PROBE_TIMEOUT_MS"));

  assert.equal(constNumber(notice, "PROBE_TIMEOUT_MS"), constNumber(find, "NPX_PROBE_TIMEOUT_MS"));

  assert.ok(constNumber(find, "NPX_RETRY_MS"));

  assert.equal(constNumber(notice, "PROBE_RETRY_MS"), constNumber(find, "NPX_RETRY_MS"));

  assert.ok(minVersion(check));

  assert.equal(minVersion(notice), minVersion(check));

  const versionRe = String.raw`/^dprint (\d+)\.(\d+)\.(\d+)(-\S+)?/`;

  assert.ok(check.includes(versionRe) && notice.includes(versionRe), "version regex");

  assert.ok(find.includes("[\"--yes\", \"dprint\"]") && notice.includes("[\"npx\", \"--no\", \"--prefer-offline\", \"--\", \"dprint\", \"--version\"]"), "npx argv (notice never downloads)");

  assert.ok(find.includes("join(homedir(), \".dprint\")") && notice.includes("${home}/.dprint/bin/dprint") && find.includes("process.env.DPRINT_INSTALL") && notice.includes("DPRINT_INSTALL"), "home path");
});
