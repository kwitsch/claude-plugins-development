import type { Plugin, TestApi } from "./api.ts";
import type { Data, HookFn, On, Origin } from "./hook.ts";

export interface Hook {
  plugin: string;
  tier: string;
  idx: number;
  event: string;
  matcher?: Data;
  fn: HookFn;
  catcher?: HookFn;
}

export interface Caller {
  plugin: string;
  idx: number;
  hook: Hook;
  active: () => boolean;
}

export interface Ctx {
  origin: Origin;
  caller?: Caller;
  signal?: AbortSignal;
  // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
  bottom?: (e: Data) => unknown;
}

/** What `createKit` and a test hand an engine. */
export interface EngineConfig {
  /** The built hooks module. */
  module: URL;
  /** The plugin's name. */
  plugin: string;
  /** The tier it loads in (`user` when not given). */
  tier?: string;
  /** The `options` its `register(on, options)` gets. */
  options?: Data;
  /** Inline plugins loaded with it. */
  plugins?: Array<Plugin>;
  /** What stands for vitest's `test` (the kit's own tests). */
  runner?: (name: string, opts: { timeout: number }, fn: () => Promise<void>) => void;
}

export interface TestOptions {
  options?: Data;
  plugins?: Array<Plugin>;
  timeoutMs?: number;
}

export type Body = ($: TestApi, on: On) => void | Promise<void>;
