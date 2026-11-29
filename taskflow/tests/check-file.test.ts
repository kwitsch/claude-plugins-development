// Unit tests of src/hooks/check-file.ts
import { describe, expect, it } from "vitest";
import { lensLines, MAX_LENS_NAME_CHARS, MAX_LENSES, MAX_READ_BYTES, parseCheckInput, utf8Bytes } from "../src/hooks/check-file.ts";

describe("parseCheckInput", () => {
  it.each([
    [{ path: "/tmp/x.md" }, { path: "/tmp/x.md", lenses: false }],
    [{ path: "C:\\x" }, { path: "C:\\x", lenses: false }],
    [{ path: "C:/x" }, { path: "C:/x", lenses: false }],
    [{ path: "/a", lenses: true }, { path: "/a", lenses: true }],
    [{ path: "/a", lenses: false }, { path: "/a", lenses: false }],
  ])("accepts %j", (input, want) => {
    expect(parseCheckInput(input)).toEqual(want);
  });

  it.each([[{ path: "a/b" }], [{ path: "./a" }], [{ path: "" }], [{ path: 5 }], [{}]])("refuses the path of %j", (input) => {
    expect(parseCheckInput(input)).toEqual({ error: "path must be an absolute path" });
  });

  it("refuses a non-boolean lenses", () => {
    expect(parseCheckInput({ path: "/a", lenses: "yes" })).toEqual({ error: "lenses must be a boolean" });
  });
});

describe("utf8Bytes", () => {
  it.each([
    ["abc", 3],
    ["é", 2],
    ["😀", 4],
    ["", 0],
  ])("%j is %i bytes", (text, n) => {
    expect(utf8Bytes(text)).toBe(n);
  });
});

describe("lensLines", () => {
  it("lists two lens sections in file order", () => {
    expect(lensLines("# Exploration reports\n\n## Lens: one\nbody\n_End of lens: one_\n\n## Lens: two\nbody\n_End of lens: two_\n")).toEqual({ lensHeaders: ["one", "two"], lensFooters: ["one", "two"] });
  });

  it("drops exactly one final underscore of a footer and keeps the others", () => {
    expect(lensLines("## Lens: a_b\n_End of lens: a_b_\n_End of lens: x__\n")).toEqual({ lensHeaders: ["a_b"], lensFooters: ["a_b", "x_"] });
  });

  it("reads CRLF lines", () => {
    expect(lensLines("## Lens: a\r\nbody\r\n_End of lens: a_\r\n")).toEqual({ lensHeaders: ["a"], lensFooters: ["a"] });
  });

  it("ignores an escaped header and a footer line without the final underscore", () => {
    expect(lensLines("\\## Lens: x\n_End of lens: y\n")).toEqual({ lensHeaders: [], lensFooters: [] });
  });

  it("answers empty lists for an empty text", () => {
    expect(lensLines("")).toEqual({ lensHeaders: [], lensFooters: [] });
  });

  it("keeps a name of MAX_LENS_NAME_CHARS code points and cuts one longer", () => {
    const kept = "n".repeat(MAX_LENS_NAME_CHARS);
    expect(lensLines(`## Lens: ${kept}\n_End of lens: ${kept}_\n`)).toEqual({ lensHeaders: [kept], lensFooters: [kept] });
    expect(lensLines(`## Lens: ${kept}z\n_End of lens: ${kept}z_\n`)).toEqual({ lensHeaders: [kept], lensFooters: [kept] });
  });

  it("cuts by code point, never inside a surrogate pair", () => {
    const name = `${"a".repeat(MAX_LENS_NAME_CHARS - 1)}😀b`;
    const want = `${"a".repeat(MAX_LENS_NAME_CHARS - 1)}😀`;
    expect(lensLines(`## Lens: ${name}\n`).lensHeaders).toEqual([want]);
  });

  it("keeps MAX_LENSES entries per list and drops the rest", () => {
    const text = (n: number) => Array.from({ length: n }, (_, i) => `## Lens: l${i}\n_End of lens: l${i}_`).join("\n");
    expect(lensLines(text(MAX_LENSES)).lensHeaders).toHaveLength(MAX_LENSES);
    const cut = lensLines(text(MAX_LENSES + 1));
    expect(cut.lensHeaders).toHaveLength(MAX_LENSES);
    expect(cut.lensFooters).toHaveLength(MAX_LENSES);
    expect(cut.lensHeaders.at(-1)).toBe(`l${MAX_LENSES - 1}`);
  });
});

describe("caps", () => {
  it("are the specified values", () => {
    expect(MAX_READ_BYTES).toBe(8 * 1024 * 1024);
    expect(MAX_LENSES).toBe(64);
    expect(MAX_LENS_NAME_CHARS).toBe(200);
  });
});
