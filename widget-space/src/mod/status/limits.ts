import { isObject } from "../registry/json.js";
import { messageOf } from "../text.js";
import type { Usage } from "./types.js";

/** One shared rate-limit window (the 5-hour and the 7-day ones; spend limits are never shared). */
export type Window = { kind: "five_hour" | "seven_day"; percentUsed: number; resetsAt?: string };

/** What sessions share through `$.store` `limits`: the windows and `at`, the `$.clock.now()` (ms) of the session that stamped them. */
export type Reading = { at: number; rateLimits: Array<Window> };

/** A session's own reading: the signature of its windows and when this session first saw them change (undefined: age unknown, the first sighting). */
export type OwnReading = { sig: string; at: number | undefined };

/** The engine calls the sharing needs, as closures (`register.ts` owns `$`). */
export type LimitsIo = {
  /** `await $.clock.now()`, in milliseconds. */
  now(): Promise<number>;
  /** `readReading($.store.get("limits"))`: the shared reading, parsed at the boundary (undefined: none or invalid). */
  readLimits(): Promise<Reading | undefined>;
  /** `$.store.set("limits", reading)`. */
  saveLimits(reading: Reading): Promise<void>;
  /** A debug log line. */
  debug(text: string): void;
};

const isKind = (v: unknown): v is Window["kind"] => v === "five_hour" || v === "seven_day";

const windowOf = (kind: Window["kind"], percentUsed: number, resetsAt: unknown) => (typeof resetsAt === "string" ? { kind, percentUsed, resetsAt } : { kind, percentUsed });

function isOpen(w: Window, now: number) {
  if (w.resetsAt === undefined) {
    return true;
  }

  const end = Date.parse(w.resetsAt);

  return Number.isNaN(end) || end > now;
}

/**
 * Parses a stored shared reading.
 *
 * @param value - What `$.store.get("limits")` returned.
 * @returns The reading, or undefined unless `value` is an object with a finite `at` and a `rateLimits` array that keeps at least one valid entry (kind `five_hour`/`seven_day`, finite `percentUsed`, `resetsAt` a string or absent; the first entry of a kind wins).
 */
export function readReading(value: unknown) {
  if (!isObject(value)) {
    return undefined;
  }

  const at = value["at"];
  const list = value["rateLimits"];

  if (typeof at !== "number" || !Number.isFinite(at) || !Array.isArray(list)) {
    return undefined;
  }

  const seen = new Set<string>();
  const rateLimits: Array<Window> = [];

  for (const entry of list as Array<unknown>) {
    if (!isObject(entry)) {
      continue;
    }

    const kind = entry["kind"];
    const percentUsed = entry["percentUsed"];
    const resetsAt = entry["resetsAt"];

    if (!isKind(kind) || seen.has(kind) || typeof percentUsed !== "number" || !Number.isFinite(percentUsed) || (resetsAt !== undefined && typeof resetsAt !== "string")) {
      continue;
    }

    seen.add(kind);

    rateLimits.push(windowOf(kind, percentUsed, resetsAt));
  }

  return rateLimits.length === 0 ? undefined : { at, rateLimits };
}

async function readShared(io: LimitsIo) {
  let reading: Reading | undefined;

  try {
    reading = await io.readLimits();
  } catch (error) {
    io.debug(`reading the shared limits failed: ${messageOf(error)}`);

    return undefined;
  }

  if (reading === undefined) {
    return undefined;
  }

  return reading;
}

/**
 * The rate limits a session shows: the freshest (by timestamp, never by percent) of its own reading and the one the sessions of this config dir share through `$.store`. Never throws: a store failure is a debug line and the own reading stays.
 * The session's own change is stamped with `io.now()` when first seen (the first sighting has no stamp: it loses to any shared reading and is never published) and published only when newer than the shared reading, so an adopted value is never re-published and an idle session never writes.
 *
 * @param own - The session's stamp; updated in place (lives in `StatusState`, survives `/clear`).
 * @param io - The engine closures.
 * @param usageLimits - `$.session.usage().rateLimits`.
 * @returns The own limits unchanged when they win or nothing is shared, else the shared windows whose `resetsAt` has not passed, merged per kind over the own ones (own entries stay for kinds the shared reading lacks).
 */
export async function sharedLimits(own: { current: OwnReading | undefined }, io: LimitsIo, usageLimits: Usage["rateLimits"]) {
  const mine: Array<Window> = [];

  for (const r of usageLimits ?? []) {
    const kind = r.kind;

    if (isKind(kind) && typeof r.percentUsed === "number" && Number.isFinite(r.percentUsed)) {
      mine.push(windowOf(kind, r.percentUsed, r.resetsAt));
    }
  }

  const sig = JSON.stringify(mine);

  if (own.current === undefined) {
    own.current = { sig, at: undefined };
  } else if (own.current.sig !== sig) {
    own.current = { sig, at: await io.now() };
  }

  const stamp = own.current.at;

  const shared = await readShared(io);

  const now = await io.now();

  const openMine = mine.filter((w) => isOpen(w, now));

  if (openMine.length > 0 && stamp !== undefined && stamp > (shared?.at ?? Number.NEGATIVE_INFINITY)) {
    try {
      await io.saveLimits({ at: stamp, rateLimits: openMine });
    } catch (error) {
      io.debug(`publishing the limits failed: ${messageOf(error)}`);
    }
  }

  if (shared === undefined || (stamp !== undefined && stamp >= shared.at)) {
    return usageLimits;
  }

  const sharedOpen = shared.rateLimits.filter((w) => isOpen(w, now));

  if (sharedOpen.length === 0) {
    return usageLimits;
  }

  const kinds = new Set<string>(sharedOpen.map((w) => w.kind));

  return [...sharedOpen, ...(usageLimits ?? []).filter((r) => !kinds.has(r.kind))];
}
