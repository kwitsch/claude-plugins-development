import { describe, expect, it } from "vitest";
import { parseReview } from "./verdict.ts";

const obj = (v: unknown) => JSON.stringify(v);

describe("parseReview", () => {
  it("reads a strict verdict and drops unknown keys", () => {
    expect(parseReview(obj({ summary: "ok", findings: [{ path: "a.ts", line: 3, severity: "major", body: "bad", extra: 1 }], x: 2 }))).toEqual({ summary: "ok", findings: [{ path: "a.ts", line: 3, severity: "major", body: "bad" }] });
  });

  it("takes the last top-level object", () => {
    expect(parseReview(`${obj({ summary: "old", findings: [] })}\nthen\n${obj({ summary: "new", findings: [] })}`)?.summary).toBe("new");
  });

  it("finds the object inside prose and a code fence", () => {
    expect(parseReview(`Here is my review:\n\`\`\`json\n${obj({ summary: "s", findings: [] })}\n\`\`\`\nDone.`)).toEqual({ summary: "s", findings: [] });
  });

  it("is not fooled by braces inside strings", () => {
    expect(parseReview(obj({ summary: "a } b {", findings: [] }))?.summary).toBe("a } b {");
  });

  it("defaults a missing line to null and a missing path to empty", () => {
    expect(parseReview(obj({ summary: "s", findings: [{ severity: "minor", body: "b" }] }))?.findings).toEqual([{ path: "", line: null, severity: "minor", body: "b" }]);
  });

  it.each([
    ["a bad severity", obj({ summary: "s", findings: [{ severity: "nit", body: "b" }] })],
    ["an empty body", obj({ summary: "s", findings: [{ severity: "minor", body: "  " }] })],
    ["findings not an array", obj({ summary: "s", findings: {} })],
    ["no JSON", "I could not review this."],
    ["only a broken object", "{oops}"],
  ])("%s is no verdict", (_name, stdout) => {
    expect(parseReview(stdout)).toBeUndefined();
  });

  it("reads the verdict before a stray closing brace in the prose", () => {
    expect(parseReview(`${obj({ summary: "ok", findings: [] })}\nDone (see \`}\` in foo.ts).`)).toEqual({ summary: "ok", findings: [] });
  });

  it("reads the verdict after an unbalanced brace in the prose", () => {
    expect(parseReview("see `if (x) {` and \"quoted\"\n{\"summary\":\"ok\",\"findings\":[]}")).toEqual({ summary: "ok", findings: [] });
  });
});
