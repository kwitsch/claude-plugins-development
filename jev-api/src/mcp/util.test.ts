import { describe, expect, it } from "vitest";
import { json, messageOf as message } from "../shared/basics.ts";
import { decodedOrSame, parsedUrl } from "../shared/url-parse.ts";
import { isOptionalString, isOverflow, isRecord, isText, isType } from "./guards.ts";
import { questionId, questionsBody } from "./questions.ts";
import { DEFAULT_TIMEOUT_S, MAX_TIMEOUT_S, seconds } from "./timeout.ts";
import { fail, MAX_BODY_BYTES, ok } from "./util.ts";

describe("guards", () => {
  it("isOverflow takes exactly the three overflow modes", () => {
    expect(["error", "truncate", "haiku"].map(isOverflow)).toEqual([true, true, true]);
    expect(["Error", "", undefined, 1, null].map(isOverflow)).toEqual([false, false, false, false, false]);
  });

  it("isRecord takes plain objects, also one without a prototype, and refuses arrays, null and primitives", () => {
    expect([{}, { a: 1 }, Object.create(null)].map(isRecord)).toEqual([true, true, true]);
    expect([[], null, "x", 3, undefined].map(isRecord)).toEqual([false, false, false, false, false]);
  });

  it("isOptionalString takes a string or undefined only", () => {
    expect([undefined, "", "x"].map(isOptionalString)).toEqual([true, true, true]);
    expect([null, 0, {}].map(isOptionalString)).toEqual([false, false, false]);
  });

  it("isType takes exactly the three question types", () => {
    expect(["noul", "choice", "score"].map(isType)).toEqual([true, true, true]);
    expect(["batch", "", undefined].map(isType)).toEqual([false, false, false]);
  });

  it("isText refuses blank strings and non-strings", () => {
    expect([" a ", "x"].map(isText)).toEqual([true, true]);
    expect(["", "  \n\t", 5, undefined].map(isText)).toEqual([false, false, false, false]);
  });
});

describe("json", () => {
  it("answers undefined for text that is not JSON and the value for valid JSON, null included", () => {
    expect(json("{nope")).toBeUndefined();
    expect(json("")).toBeUndefined();
    expect(json("null")).toBeNull();
    expect(json("{\"a\":[1]}")).toEqual({ a: [1] });
  });

  it("applies the reviver", () => {
    expect(json("{\"a\":1,\"b\":\"x\"}", (_key, value) => (typeof value === "number" ? value + 1 : value))).toEqual({ a: 2, b: "x" });
  });
});

describe("fail", () => {
  it("answers a deny that starts with the tool name", () => {
    expect(fail("boom")).toEqual({ deny: "request: boom" });
  });
});

describe("MAX_BODY_BYTES", () => {
  it("is 1 MiB", () => {
    expect(MAX_BODY_BYTES).toBe(1_048_576);
  });
});

describe("seconds", () => {
  it("refuses non-numbers, non-finite numbers, zero and negatives", () => {
    expect(["5", Number.NaN, Number.POSITIVE_INFINITY, 0, -1, null, undefined].map(seconds)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
  });

  it("keeps a value up to the maximum", () => {
    expect(seconds(0.5)).toBe(0.5);
    expect(seconds(DEFAULT_TIMEOUT_S)).toBe(DEFAULT_TIMEOUT_S);
    expect(seconds(MAX_TIMEOUT_S)).toBe(MAX_TIMEOUT_S);
  });

  it("caps a value above the maximum", () => {
    expect(seconds(MAX_TIMEOUT_S + 0.001)).toBe(MAX_TIMEOUT_S);
    expect(seconds(1e12)).toBe(MAX_TIMEOUT_S);
  });
});

describe("message", () => {
  it("is an Error's message", () => {
    expect(message(new TypeError("bad input"))).toBe("bad input");
  });

  it("is the text of any other value, and a fixed text when the value cannot be turned into one", () => {
    expect(message("plain")).toBe("plain");
    expect(message(7)).toBe("7");
    expect(message(undefined)).toBe("undefined");
    expect(message(Object.create(null))).toBe("unknown error");
  });
});

describe("question keys", () => {
  it("questionsBody keys the questions q0, q1, ... in input order", () => {
    const a = { type: "noul" as const, instructions: "A?" };
    const b = { type: "score" as const, instructions: "B", criteria: ["low", "high"] };
    const body = questionsBody([a, b]);

    expect(Object.keys(body)).toEqual(["q0", "q1"]);
    expect(body["q0"]).toBe(a);
    expect(body["q1"]).toBe(b);
    expect(questionId(12)).toBe("q12");
  });
});

describe("answers", () => {
  it("fail prefixes the tool name as a deny, ok names the model in every answer unless it is no plain name", () => {
    expect(fail("boom")).toEqual({ deny: "request: boom" });
    expect(ok([{ a: 1 }, { a: 2 }], "d1-2b")).toEqual({ result: JSON.stringify([{ a: 1, model: "d1-2b" }, { a: 2, model: "d1-2b" }]) });
    expect(ok([{ a: 1 }], "two words")).toEqual({ result: JSON.stringify([{ a: 1 }]) });
  });
});

describe("url text helpers", () => {
  it("parsedUrl parses a URL and gives undefined for text that is none", () => {
    expect(parsedUrl("https://example.test/a?b=c")?.pathname).toBe("/a");
    expect(parsedUrl("not a url")).toBeUndefined();
  });

  it("decodedOrSame decodes percent escapes and keeps a text that is no valid encoding", () => {
    expect(decodedOrSame("a%20b")).toBe("a b");
    expect(decodedOrSame("100%")).toBe("100%");
  });
});
