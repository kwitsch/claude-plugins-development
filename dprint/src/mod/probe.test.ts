import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { CONFIG_NAMES as SKILL_CONFIG_NAMES } from "../skills/dprint/config-names.ts";
import { afterSessionCwd, CONFIG_NAMES } from "./probe.ts";
import type { NoticeIo, NoticeState } from "./types.ts";

const readSrc = (f: string) => readFileSync(path.join(import.meta.dirname, "..", f), "utf8");

const constNumber = (src: string, name: string) => new RegExp(`const ${name} = ([\\d_]+);`).exec(src)?.[1];

const minVersion = (src: string) => /^(?:export )?const MIN_VERSION = "([0-9.]+)";$/m.exec(src)?.[1];

test("the module's own config names equal the shared CONFIG_NAMES", () => {
  expect([...CONFIG_NAMES]).toEqual([...SKILL_CONFIG_NAMES]);
});

test("the probe constants, MIN_VERSION and version regex equal the shared sources'", () => {
  const notice = readSrc("mod/probe.ts");
  const find = readSrc("skills/dprint/find-dprint.ts");
  const check = readSrc("skills/dprint/check-dprint.ts");

  expect(constNumber(find, "NPX_PROBE_TIMEOUT_MS")).toBeTruthy();
  expect(constNumber(notice, "PROBE_TIMEOUT_MS")).toBe(constNumber(find, "NPX_PROBE_TIMEOUT_MS"));
  expect(constNumber(find, "NPX_RETRY_MS")).toBeTruthy();
  expect(constNumber(notice, "PROBE_RETRY_MS")).toBe(constNumber(find, "NPX_RETRY_MS"));
  expect(minVersion(check)).toBeTruthy();
  expect(minVersion(notice)).toBe(minVersion(check));

  const versionRe = String.raw`/^dprint (\d+)\.(\d+)\.(\d+)(-\S+)?/`;

  expect(check.includes(versionRe) && notice.includes(versionRe)).toBe(true);
  expect(find.includes("[\"--yes\", \"dprint\"]") && notice.includes("[\"npx\", \"--no\", \"--prefer-offline\", \"--\", \"dprint\", \"--version\"]")).toBe(true);
  expect(find.includes("join(homedir(), \".dprint\")") && notice.includes("${home}/.dprint/bin/dprint") && find.includes("process.env.DPRINT_INSTALL") && notice.includes("DPRINT_INSTALL")).toBe(true);
});

function makeIo(configDir: string, sessionCwd: string, toast: (text: string) => void) {
  const io: NoticeIo = {
    now: () => Promise.resolve(1000),
    cwd: () => Promise.resolve(sessionCwd),
    home: () => Promise.resolve("/home/u"),
    pathVar: () => Promise.resolve(null),
    install: () => Promise.resolve(null),
    exists: (p) => Promise.resolve(p === `${configDir}/dprint.json`),
    run: () => Promise.reject(new Error("spawn ENOENT")),
    toast,
    debug: () => undefined,
  };

  return io;
}

const FRESH: NoticeState = { shownAt: undefined, probe: null, dprintRuns: false, lastDir: undefined };

for (const [tool, key] of [["EnterWorktree", "worktreePath"], ["ExitWorktree", "restoredCwd"]] as const) {
  test(`${tool}: a \`tool_response\` on the event names the dir to check, before the session cwd`, async () => {
    let result = "";

    const toasted = new Promise<string>((resolve) => {
      void afterSessionCwd(makeIo("/wt", "/elsewhere", resolve), { ...FRESH }, { tool, tool_response: { [key]: "/wt" } }, () => Promise.resolve("next-result")).then((r) => {
        result = r;
      });
    });

    expect(await toasted).toBe("dprint: /wt (or a parent up to the git root) has a dprint config but npx could not start or took over 10 s to answer --version; run /dprint:dprint init");

    expect(result).toBe("next-result");
  });
}
