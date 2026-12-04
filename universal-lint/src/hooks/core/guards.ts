import type { Json } from "./hook-types.js";

export const isRecord = (v: unknown): v is Record<string, Json> => typeof v === "object" && v !== null;

export const isStrings = (v: unknown): v is Array<string> => Array.isArray(v) && v.every((l) => typeof l === "string");
