import { describe, expect, it } from "vitest";
import { JEV_TIMEOUT_S } from "../jev/request.ts";
import { checkRequest, verdictRequest } from "./request.ts";

describe("the requests", () => {
  it("the verdict request asks two choice questions with the recipe's deadline and no truncation", () => {
    const { input, paragraphs } = verdictRequest("Do X.", "Done.\n\n```\nwhy?\n```\n\nPR open.");

    expect(paragraphs).toEqual(["Done.", "PR open."]);
    expect(input.timeout).toBe(JEV_TIMEOUT_S);
    expect(input.overflow).toBe("error");
    expect(input.questions.map((q) => q.type)).toEqual(["choice", "choice"]);
    expect(Object.keys(input.questions[1]?.criteria ?? {})).toEqual(["none", "p1", "p2"]);
    expect(input.state.startsWith("USER TASK:\nDo X.\n\nASSISTANT'S FINAL ANSWER")).toBe(true);
  });

  it("the task is cut to 1500 code points and an unknown task is named so", () => {
    expect(verdictRequest("x".repeat(2000), "a").input.state).toContain(`USER TASK:\n${"x".repeat(1500)}\n\n`);
    expect(verdictRequest("", "a").input.state).toContain("USER TASK:\n(unknown)\n\n");
  });

  it("over 40 paragraphs keeps the first 10 and the last 30, each option cut to 300 code points", () => {
    const answer = Array.from({ length: 50 }, (_, i) => `para ${i} ${"y".repeat(400)}`).join("\n\n");
    const { input, paragraphs } = verdictRequest("t", answer);

    expect(paragraphs.length).toBe(40);
    expect(paragraphs[10]?.startsWith("para 20 ")).toBe(true);
    expect([...(input.questions[1]?.criteria["p1"] ?? "")].length).toBe(300);
  });

  it("the paragraph check asks one noul question on the paragraph alone", () => {
    const r = checkRequest("Which way to go:");

    expect(r.state).toBe("Which way to go:");
    expect(r.questions.map((q) => q.type)).toEqual(["noul"]);
  });
});
