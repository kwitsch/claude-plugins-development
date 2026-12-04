import type { Data, On } from "./hook.ts";
import type { Mounted, UiElement } from "./ui.ts";

/** What `$.clock.every` and `$.clock.after` return. */
export type Timer = {
  /** Stops the timer: drops its held wait. */
  cancel: () => void;
};

/** A mods API call or a fired event: resolves to its result. */
// oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
export type Call = (...args: Array<unknown>) => Promise<unknown>;

/** The `$` a hook gets; each namespace with own members also takes every other name as a `Call`. */
export type HookApi = {
  /** Drawing. */
  ui: {
    /** The element factories of a render site. */
    resolve: (e?: unknown) => Record<string, (props?: Data) => UiElement>;
    /** Queues a redraw of the sites of an event. */
    invalidate: (...args: Array<unknown>) => void;
  } & Record<string, Call>;
  /** Timers. */
  clock: {
    /** Runs `fn` every `ms`. */
    every: (ms: number, fn: () => void | Promise<void>) => Timer;
    /** Runs `fn` once after `ms`. */
    after: (ms: number, fn: () => void | Promise<void>) => Timer;
  } & Record<string, Call>;
} & Record<string, Record<string, Call>>;

// oxlint-disable-next-line quality/no-unknown-returns -- engine double: the result is whatever the mod under test returned
export type Fire = (input?: Data) => Promise<unknown>;

export type TestApi = {
  ui: {
    mount: (e: Data) => Promise<Mounted>;
    // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
    press: (target: { plugin: string; requestId?: string; key: string }) => Promise<unknown>;
  } & Record<string, Fire>;
  turn: {
    step: (input?: Data) => AsyncGenerator<unknown, unknown>;
  } & Record<string, Fire>;
  process: {
    spawn: (input?: Data) => AsyncGenerator<unknown, unknown>;
  } & Record<string, Fire>;
} & Record<string, Record<string, Fire>>;

/** An inline plugin of a test (`plugins` option). */
export interface Plugin {
  /** The plugin's name. */
  name: string;
  /** Its tier (`user` when not given). */
  tier?: string;
  /** Registers its hooks. */
  register: (on: On, options: unknown) => void;
}
