import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseInput } from "./input.ts";
import { DEFAULT_OVERFLOW, OVERFLOWS } from "./options.ts";
import { DEFAULT_TIMEOUT_S, MAX_TIMEOUT_S } from "./timeout.ts";
import { MAX_LEVELS, MAX_OPTIONS, MIN_LEVELS, SPEC } from "./tools.ts";
import { TOOL, TYPES } from "./types.ts";

const leaf = z.object({ enum: z.array(z.string()).optional(), description: z.string().optional() });
const schemas = z.record(z.string(), leaf.extend({ items: z.object({ properties: z.record(z.string(), leaf), required: z.array(z.string()) }).optional() }));
const props = schemas.parse(SPEC.inputSchema.properties);
const question = props["questions"]?.items;

describe("SPEC", () => {
  it("offers every question type and describes the criteria of each with the validator's limits", () => {
    expect(question?.properties["type"]?.enum).toEqual([...TYPES]);

    const criteria = question?.properties["criteria"]?.description ?? "";

    for (const type of TYPES) {
      expect(criteria).toContain(`${type}:`);
    }

    expect(criteria).toContain(`1 to ${MAX_OPTIONS} option names`);
    expect(criteria).toContain(`${MIN_LEVELS} to ${MAX_LEVELS} levels`);
  });

  it("names the tool request with every overflow mode and the code defaults, no option wording", () => {
    expect(SPEC.name).toBe(TOOL);
    expect(SPEC.inputSchema.required).toEqual(["state", "questions"]);
    expect(props["overflow"]?.enum).toEqual([...OVERFLOWS]);
    expect(props["timeout"]?.description).toBe(`Optional: the HTTP timeout of the request in seconds, at most ${MAX_TIMEOUT_S}. Default: ${DEFAULT_TIMEOUT_S}.`);
    expect(props["overflow"]?.description?.endsWith(`Default: ${DEFAULT_OVERFLOW}.`)).toBe(true);
    expect(JSON.stringify(SPEC)).not.toContain("the plugin's");
    expect(SPEC).not.toHaveProperty("_meta");
    expect(SPEC).not.toHaveProperty("outputSchema");
  });

  it("a call holding only what the schema requires, one per question type, passes the validator", () => {
    expect(question?.required).toEqual(["type", "instructions"]);

    const criteria = { choice: { a: "first" }, score: ["low", "high"] };

    for (const type of TYPES) {
      const r = parseInput({ state: "text", questions: [type === "noul" ? { type, instructions: "Q" } : { type, instructions: "Q", criteria: criteria[type] }] });

      expect(typeof r, `${type}: ${JSON.stringify(r)}`).toBe("object");
    }
  });
});
