import { expect, test } from "vitest";
import { statusFields, statusLine } from "./fields.ts";
import type { Field, LineInput } from "./types.ts";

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

const hideRows: Array<[string, LineInput, string]> = [
  ["figures set", { ...BASE, context: 42, fiveHour: 85, sevenDay: 95, hideContext: true }, `${HEAD} | ${Y}${H5} 85%${X} | ${R}${D7} 95%${X}`],
  ["context 42 only", { ...BASE, context: 42, hideContext: true }, `${HEAD} | ${H5} 0%${T7}`],
  ["context undefined is omitted, not 0%", { ...BASE, context: undefined, hideContext: true }, `${HEAD} | ${H5} 0%${T7}`],
  ["not a git repo", { ...BASE, isGit: false, context: 42, hideContext: true }, `${R}${DIR} proj${X} | ${H5} 0%${T7}`],
];

for (const [label, input, line] of hideRows) {
  test(`line: hideContext ${label}`, () => {
    expect(statusLine(input)).toBe(line);
  });
}

test("line: hideContext false equals no flag", () => {
  const withFlag = statusLine({ ...BASE, context: 42, fiveHour: 85, hideContext: false });

  expect(withFlag).toBe(statusLine({ ...BASE, context: 42, fiveHour: 85 }));
  expect(withFlag).toContain(CTX);
});

test("fields: hideContext keeps folder, branch, 5h and 7d in order", () => {
  expect(statusFields({ ...BASE, context: 42, fiveHour: 85, sevenDay: 95, hideContext: true })).toStrictEqual([
    { text: `${DIR} proj` },
    { text: `${BR} main` },
    { text: `${H5} 85%`, color: "yellow" },
    { text: `${D7} 95%`, color: "red" },
  ]);
});

test("fields: hideContext leaves no field with the context glyph", () => {
  expect(statusFields({ ...BASE, context: undefined, hideContext: true }).some((f) => f.text.includes(CTX))).toBe(false);
});
