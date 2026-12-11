import type { Dict } from "./world.ts";

export const isRecord = (v: unknown): v is Dict => typeof v === "object" && v !== null;

export const asRecord = (v: unknown): Dict => (isRecord(v) ? v : {});

export const keysOf = (v: unknown) => (isRecord(v) ? Object.keys(v) : []);
