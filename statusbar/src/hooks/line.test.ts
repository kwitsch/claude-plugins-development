import { expect, test } from "vitest";
import { boxesWidth, gitBranch, statusFields, statusLine } from "./line.ts";
import type { Field, GitFs, LineInput } from "./line.ts";

const R = "\u001b[0;31m";
const G = "\u001b[0;32m";
const Y = "\u001b[0;33m";
const X = "\u001b[0m";
const DIR = "\u{1F4C2}";
const BR = "\u{2387}";
const TREE = "\u{1F333}";
const CTX = "\u{1F5C3}\u{FE0F}";
const H5 = "\u{1F554}";
const D7 = "\u{1F5D3}\u{FE0F}";
const BASE: LineInput = { cwd: "/work/proj", isGit: true, branch: "main" };
const HEAD = `${DIR} proj | ${BR} main`;
const T7 = ` | ${D7} 0%`;

const contextRows: Array<[string, number | undefined, string]> = [
  ["undefined", undefined, `${CTX} 0%`],
  ["0", 0, `${G}${CTX} 0%${X}`],
  ["-0", -0, `${G}${CTX} 0%${X}`],
  ["60", 60, `${G}${CTX} 60%${X}`],
  ["60.5", 60.5, `${G}${CTX} 60%${X}`],
  ["61", 61, `${Y}${CTX} 61%${X}`],
  ["61.5", 61.5, `${Y}${CTX} 62%${X}`],
  ["80", 80, `${Y}${CTX} 80%${X}`],
  ["80.5", 80.5, `${Y}${CTX} 80%${X}`],
  ["81", 81, `${R}${CTX} 81%${X}`],
  ["NaN", Number.NaN, `${CTX} 0%`],
];

for (const [label, context, seg] of contextRows) {
  test(`context ${label}`, () => {
    expect(statusLine({ ...BASE, context })).toBe(`${HEAD} | ${seg} | ${H5} 0%${T7}`);
  });
}

const fiveRows: Array<[string, number | undefined, string]> = [
  ["undefined", undefined, `${H5} 0%`],
  ["79", 79, `${G}${H5} 79%${X}`],
  ["79.5", 79.5, `${Y}${H5} 80%${X}`],
  ["80", 80, `${Y}${H5} 80%${X}`],
  ["89", 89, `${Y}${H5} 89%${X}`],
  ["90", 90, `${R}${H5} 90%${X}`],
  ["Infinity", Number.POSITIVE_INFINITY, `${H5} 0%`],
];

for (const [label, fiveHour, seg] of fiveRows) {
  test(`5h ${label}`, () => {
    expect(statusLine({ ...BASE, fiveHour })).toBe(`${HEAD} | ${CTX} 0% | ${seg}${T7}`);
  });
}

const sevenRows: Array<[string, number | undefined, string]> = [
  ["undefined", undefined, `${D7} 0%`],
  ["0", 0, `${G}${D7} 0%${X}`],
  ["79", 79, `${G}${D7} 79%${X}`],
  ["79.4", 79.4, `${G}${D7} 79%${X}`],
  ["79.5", 79.5, `${Y}${D7} 80%${X}`],
  ["80", 80, `${Y}${D7} 80%${X}`],
  ["89", 89, `${Y}${D7} 89%${X}`],
  ["90", 90, `${R}${D7} 90%${X}`],
  ["Infinity", Number.POSITIVE_INFINITY, `${D7} 0%`],
  ["NaN", Number.NaN, `${D7} 0%`],
];

for (const [label, sevenDay, seg] of sevenRows) {
  test(`7d ${label}`, () => {
    expect(statusLine({ ...BASE, sevenDay })).toBe(`${HEAD} | ${CTX} 0% | ${H5} 0% | ${seg}`);
  });
}

const folderRows: Array<[string, LineInput, string]> = [
  ["git repo with branch", BASE, `${HEAD} | ${CTX} 0% | ${H5} 0%${T7}`],
  ["not a git repo: red folder, no branch", { ...BASE, isGit: false }, `${R}${DIR} proj${X} | ${CTX} 0% | ${H5} 0%${T7}`],
  ["git with empty branch: no branch segment", { ...BASE, branch: "" }, `${DIR} proj | ${CTX} 0% | ${H5} 0%${T7}`],
  ["folder with a space", { ...BASE, cwd: "/work/my proj" }, `${DIR} my proj | ${BR} main | ${CTX} 0% | ${H5} 0%${T7}`],
  ["cwd /", { ...BASE, cwd: "/" }, `${DIR} / | ${BR} main | ${CTX} 0% | ${H5} 0%${T7}`],
  ["cwd /a/b/", { ...BASE, cwd: "/a/b/" }, `${DIR} b | ${BR} main | ${CTX} 0% | ${H5} 0%${T7}`],
  ["POSIX folder with a literal backslash", { ...BASE, cwd: String.raw`/work/my\proj` }, `${DIR} my\\proj | ${BR} main | ${CTX} 0% | ${H5} 0%${T7}`],
  ["Windows path", { ...BASE, cwd: "C:\\work\\proj\\" }, `${DIR} proj | ${BR} main | ${CTX} 0% | ${H5} 0%${T7}`],
  [
    "all segments",
    { ...BASE, context: 42, fiveHour: 85, sevenDay: 95 },
    `${HEAD} | ${G}${CTX} 42%${X} | ${Y}${H5} 85%${X} | ${R}${D7} 95%${X}`,
  ],
  ["root names the folder, not the cwd", { ...BASE, cwd: "/work/wt", root: "/main/repo" }, `${DIR} repo | ${BR} main | ${CTX} 0% | ${H5} 0%${T7}`],
  ["root with a trailing separator", { ...BASE, cwd: "/work/wt", root: "/main/repo/" }, `${DIR} repo | ${BR} main | ${CTX} 0% | ${H5} 0%${T7}`],
  ["root \"/\" shows the main checkout", { ...BASE, cwd: "/a/b", root: "/" }, `${DIR} / | ${BR} main | ${CTX} 0% | ${H5} 0%${T7}`],
  ["empty root falls back to the cwd", { ...BASE, root: "" }, `${HEAD} | ${CTX} 0% | ${H5} 0%${T7}`],
  ["linked worktree: tree before the branch", { ...BASE, root: "/work/proj", worktree: true }, `${DIR} proj | ${TREE} ${BR} main | ${CTX} 0% | ${H5} 0%${T7}`],
  ["linked worktree with empty branch: no branch segment", { ...BASE, branch: "", worktree: true }, `${DIR} proj | ${CTX} 0% | ${H5} 0%${T7}`],
  ["not a git repo ignores root: red cwd folder", { ...BASE, isGit: false, root: "/main/repo" }, `${R}${DIR} proj${X} | ${CTX} 0% | ${H5} 0%${T7}`],
];

for (const [label, input, line] of folderRows) {
  test(`line: ${label}`, () => {
    expect(statusLine(input)).toBe(line);
  });
}

const fieldRows: Array<[string, LineInput, Array<Field>]> = [
  ["git repo: uncolored folder and branch, figures without data", BASE, [{ text: `${DIR} proj` }, { text: `${BR} main` }, { text: `${CTX} 0%` }, { text: `${H5} 0%` }, { text: `${D7} 0%` }]],
  ["not a git repo: red folder, no branch", { ...BASE, isGit: false }, [{ text: `${DIR} proj`, color: "red" }, { text: `${CTX} 0%` }, { text: `${H5} 0%` }, { text: `${D7} 0%` }]],
  ["linked worktree: tree before the branch", { ...BASE, worktree: true }, [{ text: `${DIR} proj` }, { text: `${TREE} ${BR} main` }, { text: `${CTX} 0%` }, { text: `${H5} 0%` }, { text: `${D7} 0%` }]],
  ["empty branch: no branch field", { ...BASE, branch: "" }, [{ text: `${DIR} proj` }, { text: `${CTX} 0%` }, { text: `${H5} 0%` }, { text: `${D7} 0%` }]],
  ["all figures", { ...BASE, context: 42, fiveHour: 85, sevenDay: 95 }, [{ text: `${DIR} proj` }, { text: `${BR} main` }, { text: `${CTX} 42%`, color: "green" }, { text: `${H5} 85%`, color: "yellow" }, { text: `${D7} 95%`, color: "red" }]],
];

for (const [label, input, fields] of fieldRows) {
  test(`fields: ${label}`, () => {
    expect(statusFields(input)).toStrictEqual(fields);
  });
}

const contextFieldRows: Array<[string, number | undefined, Field]> = [
  ["undefined", undefined, { text: `${CTX} 0%` }],
  ["60", 60, { text: `${CTX} 60%`, color: "green" }],
  ["61", 61, { text: `${CTX} 61%`, color: "yellow" }],
  ["80", 80, { text: `${CTX} 80%`, color: "yellow" }],
  ["81", 81, { text: `${CTX} 81%`, color: "red" }],
];

for (const [label, context, field] of contextFieldRows) {
  test(`fields: context ${label}`, () => {
    expect(statusFields({ ...BASE, context })[2]).toStrictEqual(field);
  });
}

const quotaFieldRows: Array<[string, number | undefined, string | undefined, "green" | "yellow" | "red" | undefined]> = [
  ["undefined", undefined, "0%", undefined],
  ["79", 79, "79%", "green"],
  ["80", 80, "80%", "yellow"],
  ["89", 89, "89%", "yellow"],
  ["90", 90, "90%", "red"],
];

for (const [label, value, shown, color] of quotaFieldRows) {
  test(`fields: 5h ${label}`, () => {
    expect(statusFields({ ...BASE, fiveHour: value })[3]).toStrictEqual(color === undefined ? { text: `${H5} ${shown}` } : { text: `${H5} ${shown}`, color });
  });

  test(`fields: 7d ${label}`, () => {
    expect(statusFields({ ...BASE, sevenDay: value })[4]).toStrictEqual(color === undefined ? { text: `${D7} ${shown}` } : { text: `${D7} ${shown}`, color });
  });
}

const widthRows: Array<[string, Array<string>, number]> = [
  ["no boxes", [], 0],
  ["ASCII text plus 2 border columns", ["proj"], 6],
  ["U+10FF counts 1", ["\u{10FF}"], 3],
  ["U+1100 counts 2", ["\u{1100}"], 4],
  ["emoji and CJK count 2", ["\u{1F4C2} \u{65E5}\u{672C}"], 9],
  ["variation selector counts 2", ["\u{1F5C3}\u{FE0F} 42%"], 10],
  ["sum over several boxes", ["proj", "\u{1100}", "\u{1F5C3}\u{FE0F} 42%"], 20],
];

for (const [label, texts, width] of widthRows) {
  test(`boxesWidth: ${label}`, () => {
    expect(boxesWidth(texts)).toBe(width);
  });
}

function memFs(files: Map<string, string>, failRead?: string): GitFs {
  return {
    exists: async (path) => files.has(path) || [...files.keys()].some((k) => k.startsWith(`${path}/`)),
    read: async (path) => {
      const text = files.get(path);

      if (path === failRead || text === undefined) {
        throw new Error(`ENOENT: ${path}`);
      }

      return text;
    },
  };
}

const SHA = "0123456789abcdef0123456789abcdef01234567";
const MAIN = "ref: refs/heads/main\n";

type Git = { isGit: boolean; branch: string; worktree: boolean; root: string };

const NONE: Git = { isGit: false, branch: "", worktree: false, root: "" };
const repo = (branch: string, root: string): Git => ({ isGit: true, branch, worktree: false, root });
const tree = (branch: string, root: string): Git => ({ isGit: true, branch, worktree: true, root });

const WT: Array<[string, string]> = [
  ["/w/.git", "gitdir: /r/.git/worktrees/w\n"],
  ["/r/.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"],
  ["/r/.git/worktrees/w/commondir", "../..\n"],
];

const gitRows: Array<[string, string, Array<[string, string]>, string | undefined, Git]> = [
  ["repo root", "/r", [["/r/.git/HEAD", MAIN]], undefined, repo("main", "/r")],
  ["subdirectory", "/r/a/b", [["/r/.git/HEAD", MAIN]], undefined, repo("main", "/r")],
  ["trailing separator on cwd", "/r/a/", [["/r/.git/HEAD", MAIN]], undefined, repo("main", "/r")],
  ["slash branch", "/r", [["/r/.git/HEAD", "ref: refs/heads/feature/x\n"]], undefined, repo("feature/x", "/r")],
  ["detached HEAD", "/r", [["/r/.git/HEAD", `${SHA}\n`]], undefined, repo("0123456", "/r")],
  ["detached HEAD, sha256", "/r", [["/r/.git/HEAD", `${SHA}${SHA.slice(0, 24)}\n`]], undefined, repo("0123456", "/r")],
  ["linked worktree without commondir", "/w/sub", [["/w/.git", "gitdir: /r/.git/worktrees/w\n"], ["/r/.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"]], undefined, repo("wt", "/w")],
  ["relative gitdir", "/m", [["/m/.git", "gitdir: modules/m\n"], ["/m/modules/m/HEAD", "ref: refs/heads/dev\n"]], undefined, repo("dev", "/m")],
  ["no .git up to /", "/x/y", [["/r/.git/HEAD", MAIN]], undefined, NONE],
  [".git file without gitdir", "/w", [["/w/.git", "something else\n"]], undefined, NONE],
  ["HEAD read rejects", "/r", [["/r/.git/HEAD", MAIN]], "/r/.git/HEAD", repo("", "/r")],
  ["garbage HEAD", "/r", [["/r/.git/HEAD", "garbage\n"]], undefined, repo("", "/r")],
  ["ref outside refs/heads", "/r", [["/r/.git/HEAD", "ref: refs/remotes/origin/main\n"]], undefined, repo("", "/r")],
  ["POSIX backslash is no separator", String.raw`/w/a\b`, [["/w/a/.git/HEAD", MAIN]], undefined, NONE],
  [".git at the root", "/a", [["/.git/HEAD", "ref: refs/heads/root\n"]], undefined, repo("root", "/")],
  ["linked worktree, relative commondir", "/w", WT, undefined, tree("wt", "/r")],
  ["linked worktree, cwd in a subdirectory", "/w/src/deep", WT, undefined, tree("wt", "/r")],
  ["linked worktree, absolute commondir", "/w", [["/w/.git", "gitdir: /r/.git/worktrees/w\n"], ["/r/.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"], ["/r/.git/worktrees/w/commondir", "/r/.git\n"]], undefined, tree("wt", "/r")],
  [
    "relative gitdir and relative commondir",
    "/p/w",
    [["/p/w/.git", "gitdir: ../r/.git/worktrees/w\n"], ["/p/w/../r/.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"], ["/p/w/../r/.git/worktrees/w/commondir", "../..\n"]],
    undefined,
    tree("wt", "/p/r"),
  ],
  ["submodule: no commondir", "/s/m", [["/s/m/.git", "gitdir: /s/.git/modules/m\n"], ["/s/.git/modules/m/HEAD", MAIN]], undefined, repo("main", "/s/m")],
  ["empty commondir is no worktree", "/w", [["/w/.git", "gitdir: /r/.git/worktrees/w\n"], ["/r/.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"], ["/r/.git/worktrees/w/commondir", "\n"]], undefined, repo("wt", "/w")],
  ["rejected commondir read is no worktree", "/w", WT, "/r/.git/worktrees/w/commondir", repo("wt", "/w")],
  [
    "bare common dir drops its .git suffix",
    "/w",
    [["/w/.git", "gitdir: /x/repo.git/worktrees/w\n"], ["/x/repo.git/worktrees/w/HEAD", "ref: refs/heads/wt\n"], ["/x/repo.git/worktrees/w/commondir", "../..\n"]],
    undefined,
    tree("wt", "/x/repo"),
  ],
];

for (const [label, cwd, files, failRead, expected] of gitRows) {
  test(`gitBranch: ${label}`, async () => {
    expect(await gitBranch(cwd, memFs(new Map(files), failRead))).toEqual(expected);
  });
}

test("gitBranch: a rejected .git file read propagates", async () => {
  await expect(gitBranch("/w", memFs(new Map([["/w/.git", "gitdir: /r\n"]]), "/w/.git"))).rejects.toThrow("ENOENT");
});
