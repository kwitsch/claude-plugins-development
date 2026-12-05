import type { Tool } from "@modelcontextprotocol/server";
import { DEFAULT_OVERFLOW, OVERFLOWS } from "./options.js";
import { DEFAULT_TIMEOUT_S, MAX_TIMEOUT_S } from "./timeout.js";
import { TOOL, TYPES } from "./types.js";

const STATE = { type: "string", description: "The text the question is about." };

const TIMEOUT = { type: "number", exclusiveMinimum: 0, description: `Optional: the HTTP timeout of the request in seconds, at most ${MAX_TIMEOUT_S}. Default: ${DEFAULT_TIMEOUT_S}.` };

const OVERFLOW = { type: "string", enum: [...OVERFLOWS], description: `Optional: what happens when the state and questions are too large for System One (or for the timeout): error refuses with the numbers, truncate cuts the middle of the state, haiku answers with Claude Haiku. Default: ${DEFAULT_OVERFLOW}.` };

/** The most options a `choice` question may have. */
export const MAX_OPTIONS = 255;

/** The fewest levels a `score` question may have (the API refuses one). */
export const MIN_LEVELS = 2;

/** The most levels a `score` question may have. */
export const MAX_LEVELS = 10;

/** The server's one tool (`mcp__plugin_jev-api_jev__request`): visible to the model, no output schema (the answer is a JSON array). */
export const SPEC: Tool = {
  name: TOOL,
  description: "Ask TypeSafe Jev one or more noul (yes/no probability), choice (pick one of named options) and score (rate along ordered levels) questions about one text in a single request; returns a JSON array of the answers in question order: noul = the probability (0..1) that the answer is true; choice = the choice, its confidence and every option's probability; score = the expected level (0 is the first, values between levels are fractional), its confidence, each level's probability and the legend. One invalid or unanswered question fails the whole call.",
  inputSchema: {
    type: "object",
    properties: {
      state: STATE,
      timeout: TIMEOUT,
      overflow: OVERFLOW,
      questions: {
        type: "array",
        description: "The questions, each { type, instructions, criteria }; timeout and overflow apply to the whole request.",
        minItems: 1,
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: [...TYPES], description: "The question type." },
            instructions: { type: "string", description: "The question." },
            criteria: { description: `noul: optional { true, false } strings; choice: 1 to ${MAX_OPTIONS} option names -> descriptions; score: ${MIN_LEVELS} to ${MAX_LEVELS} levels, lowest first; scores start at 0.` },
          },
          required: ["type", "instructions"],
        },
      },
    },
    required: ["state", "questions"],
  },
};
