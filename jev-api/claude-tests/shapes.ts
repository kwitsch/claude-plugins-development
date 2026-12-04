import type { mock } from "claude-code/testing";
import type { TestApi } from "claude-code/testing";

/** The test's `on`, taken from the kit's own types. */
export type On = Parameters<typeof mock.clock>[0];

/** The test's `$`. */
export type Runner = TestApi;

/** A JSON-like test payload; `undefined` stands for a field a test leaves out or breaks on purpose. */
export type TestJson = string | number | boolean | null | undefined | Array<TestJson> | { [k: string]: TestJson };

export interface JsonTable {
  [key: string]: TestJson;
}

export interface StringTable {
  [key: string]: string;
}
