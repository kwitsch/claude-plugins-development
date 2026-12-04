import type { mock } from "claude-code/testing";
import type { TestApi } from "claude-code/testing";
import type { Dict } from "./world.js";

/** The test's `on`, taken from the kit's own types. */
export type On = Parameters<typeof mock.clock>[0];

/** One question of a request call as the fake saw it: its id (its instructions when unknown), its input, the call's `state` (JSON text) and the call's index (0 for the first request call). */
export type Asked = { id: string; type: string; instructions: string; state: string; criteria?: unknown; timeout?: unknown; call: number };

/** The fake Jev, called once per request question: the answer object, a raw result string (the whole request result), a number (an HTTP error status: the request denies), `undefined` (a neutral answer), or a Promise that never settles (no answer). */
export type Jev = (q: Asked) => Dict | string | number | undefined | Promise<Dict | string | number | undefined>;

export type Msg = { role: "user" | "assistant"; text: string; toolUses: Array<Dict>; toolResults?: Array<Dict> };

export type Chunk = { kind: string } & Dict;

/** The test's `$` (the kit does not export its type): `$.<ns>.<event>` fires an event. */
export type Runner = TestApi;
