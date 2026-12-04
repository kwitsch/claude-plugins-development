// Unit tests of the notice module (src/hooks/register.ts, probe.ts) that need no engine: the registration list, the drift
// checks of the constants copied from the skill scripts and the built-file check. The behaviour tests are
// claude-tests/notice.test.ts.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test as plainTest } from "vitest";
import { CONFIG_NAMES as MOD_TEST_CONFIG_NAMES } from "../claude-tests/config-names.ts";
import { CONFIG_NAMES as PROBE_CONFIG_NAMES } from "../src/hooks/probe.ts";
import { register } from "../src/hooks/register.ts";
import { CONFIG_NAMES } from "../src/skills/dprint/config-names.ts";

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../plugin");

plainTest("registers exactly session.start and tool.call for Bash, EnterWorktree and ExitWorktree", () => {
  const out: { event: string; matcher: unknown; hook: unknown }[] = [];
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
  for (const h of out) assert.equal(typeof h.hook, "function");
});

plainTest("the config names copied into claude-tests/ equal the shared CONFIG_NAMES", () => {
  assert.deepEqual(MOD_TEST_CONFIG_NAMES, [...CONFIG_NAMES]);
});

plainTest("the module's own config names equal the shared CONFIG_NAMES", () => {
  assert.deepEqual([...PROBE_CONFIG_NAMES], [...CONFIG_NAMES]);
});

plainTest("the probe constants, MIN_VERSION and version regex equal the shared sources'", () => {
  const read = (f) => readFileSync(path.join(PLUGIN, "..", "src", f), "utf8");
  const notice = read("hooks/probe.ts");
  const find = read("skills/dprint/find-dprint.ts");
  const check = read("skills/dprint/check-dprint.ts");
  const num = (src, name) => new RegExp(`const ${name} = ([\\d_]+);`).exec(src)?.[1];
  assert.ok(num(find, "NPX_PROBE_TIMEOUT_MS"));
  assert.equal(num(notice, "PROBE_TIMEOUT_MS"), num(find, "NPX_PROBE_TIMEOUT_MS"));
  assert.ok(num(find, "NPX_RETRY_MS"));
  assert.equal(num(notice, "PROBE_RETRY_MS"), num(find, "NPX_RETRY_MS"));
  const min = (src) => /^(?:export )?const MIN_VERSION = "([0-9.]+)";$/m.exec(src)?.[1];
  assert.ok(min(check));
  assert.equal(min(notice), min(check));
  const versionRe = "/^dprint (\\d+)\\.(\\d+)\\.(\\d+)(-\\S+)?/";
  assert.ok(check.includes(versionRe) && notice.includes(versionRe), "version regex");
  assert.ok(find.includes("[\"--yes\", \"dprint\"]") && notice.includes("[\"npx\", \"--no\", \"--prefer-offline\", \"--\", \"dprint\", \"--version\"]"), "npx argv (notice never downloads)");
  assert.ok(find.includes("join(homedir(), \".dprint\")") && notice.includes("${home}/.dprint/bin/dprint") && find.includes("process.env.DPRINT_INSTALL") && notice.includes("DPRINT_INSTALL"), "home path");
});

plainTest("the built register.js is one self-contained module that keeps the names Claude Code's static check needs", () => {
  const built = readFileSync(path.join(PLUGIN, "hooks/register.js"), "utf8");
  assert.doesNotMatch(built, /(?:^|[;}\s])import\s*[{*"'`(]/, "no import of any kind");
  assert.ok(!built.startsWith("#!"));
  assert.match(built, /\bregister\b/);
  assert.match(built, /\$\.fs\.exists\(/);
  assert.match(built, /\$\.ui\.toast\(/);
  assert.match(built, /\$\.session\.cwd\(\)/);
  assert.match(built, /\$\.process\.run\(/);
  assert.match(built, /\$\.env\.get\(["'`]HOME["'`]\)/);
  assert.match(built, /\$\.env\.get\(["'`]PATH["'`]\)/);
  for (const gone of ["hooks/register.mjs", "hooks/lib.mjs", "shared"]) assert.ok(!existsSync(path.join(PLUGIN, gone)), gone);
});
