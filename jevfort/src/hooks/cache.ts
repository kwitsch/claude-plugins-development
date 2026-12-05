import { isRecord } from "./jev/answers.js";

/** How long the prompt cache stays warm after the last request, by write lifetime. */
export const CACHE_TTL = { "5m": 5 * 60_000, "1h": 60 * 60_000 } as const;

/** A cache write lifetime. */
export type CacheTtl = keyof typeof CACHE_TTL;

const CACHE_YELLOW_MIN = 20;
const CACHE_RED_MIN = 5;

type CacheUsage = {
  input_tokens?: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

const positive = (v: unknown) => typeof v === "number" && v > 0;

function cacheTtlOf(usage: unknown) {
  const c = isRecord(usage) ? usage["cache_creation"] : undefined;

  if (isRecord(c) && positive(c["ephemeral_1h_input_tokens"])) {
    return "1h";
  }

  if (isRecord(c) && positive(c["ephemeral_5m_input_tokens"])) {
    return "5m";
  }

  return undefined;
}

function mostlyCached(usage: unknown) {
  const u = (usage ?? {}) as CacheUsage;
  const read = u.cache_read_input_tokens ?? 0;
  const all = read + (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);

  return all > 0 && read / all > 0.5;
}

/**
 * The lifetime a response implies, given the one known so far.
 *
 * @param usage - The response usage.
 * @param known - The lifetime assumed until now.
 * @param sinceLast - Milliseconds since the previous response, when there was one.
 * @returns The lifetime to use from now on.
 */
export function nextTtl(usage: unknown, known: CacheTtl, sinceLast: number | undefined) {
  const ttl = cacheTtlOf(usage) ?? (sinceLast !== undefined && sinceLast > CACHE_TTL["5m"] && mostlyCached(usage) ? "1h" : undefined);

  return ttl && !(ttl === "5m" && known === "1h" && mostlyCached(usage)) ? ttl : known;
}

/**
 * Whole minutes left, rounded up: 1 means under a minute, 0 means cold.
 *
 * @param expires - When the cache goes cold (`0`: no response seen yet).
 * @param now - The time now.
 * @returns The minutes, or `null` before the first response.
 */
export function minutesLeft(expires: number, now: number) {
  if (expires <= 0) {
    return null;
  }

  const left = expires - now;

  return left <= 0 ? 0 : Math.ceil(left / 60_000);
}

/**
 * The band's words for the time left.
 *
 * @param minutes - From {@link minutesLeft}, never `null`.
 * @returns `"cache 58m"`, `"cache <1m"` or `"cache cold"`.
 */
export function cacheLabel(minutes: number) {
  return minutes <= 0 ? "cache cold" : minutes === 1 ? "cache <1m" : `cache ${minutes - 1}m`;
}

/**
 * The countdown's colour: none while there is time, yellow at 20 minutes or fewer, red at 5 or fewer, cyan once cold.
 *
 * @param minutes - From {@link minutesLeft}, never `null`.
 * @returns A colour name, or `undefined` for the dim default.
 */
export function cacheColor(minutes: number) {
  if (minutes <= 0) {
    return "cyan";
  }

  const shown = minutes - 1;

  return shown > CACHE_YELLOW_MIN ? undefined : shown <= CACHE_RED_MIN ? "red" : "yellow";
}

/** How long before the cache expires an auto-compact may start. */
export const CACHE_COMPACT_WINDOW_MS = 10 * 60_000;

/**
 * Whether the cache is close enough to expiry (or already past it) for an auto-compact.
 * Only the 1-hour lifetime has a window: a 5-minute lifetime is shorter than the window, so it compacts once cold.
 *
 * @param expires - When the cache goes cold (`0`: no response seen yet).
 * @param now - The time now.
 * @param ttl - The lifetime in use.
 * @returns `true` when `expires - now` is at most the window.
 */
export function compactDue(expires: number, now: number, ttl: CacheTtl) {
  return expires > 0 && expires - now <= (ttl === "1h" ? CACHE_COMPACT_WINDOW_MS : 0);
}
