import type { HookApi } from "./api.ts";

/** Who fires an event: a plugin (or `engine`/`test`) and its tier. */
export interface Origin {
  /** The plugin's name. */
  plugin: string;
  /** Its tier. */
  tier: string;
}

/** An event's input, and the fields a matcher compares. */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- engine event input: the test double carries whatever the mod under test fires
export type Data = Record<string, unknown>;

/** The `next` a hook gets: calls the rest of the chain and carries the dispatch's context. */
export interface Next {
  /** Runs the rest of the chain with `e`; returns its result (a Promise, or an async generator for a streaming event). */
  // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
  (e: Data): unknown;
  /** Who fired the event. */
  origin: Origin;
  /** The event name. */
  event: string;
  /** Aborted when the event's caller gives up (a cancelled timer). */
  signal: AbortSignal;
  /** Why the hook failed; set only for a `.catch` handler. */
  error?: { kind: string; message: string };
  /** Whether the failed hook had called `next`; set only for a `.catch` handler. */
  called?: boolean;
}

/** A hook function as a mod registers it (or a test stub): its `$`, the event's input and `next`. */
// oxlint-disable-next-line quality/no-unsafe-dictionary-type, quality/no-unknown-returns -- engine double: event input and result are whatever the mod under test fires and returns
export type HookFn = ($: HookApi, e: Data, next: Next) => unknown;

/** What `on(...)` returns. */
export interface Registration {
  /** Sets the handler that answers in place of the hook when it throws. */
  catch: (handler: HookFn) => void;
}

/** The `on` a mod's `register` (and a test) gets: `on(event, fn)` or `on(event, matcher, fn)`. */
export interface On {
  /** Hooks `event` (a name, `ns.*` or `*`). */
  (event: string, fn: HookFn): Registration;
  /** Hooks `event` for inputs holding every field of `matcher`. */
  (event: string, matcher: Data, fn: HookFn): Registration;
}
