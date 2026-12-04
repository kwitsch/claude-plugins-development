import type { Data } from "./hook.ts";

/** A drawn element: plain `{ type, props, children }` data. */
export interface UiElement {
  /** The element name. */
  type: string;
  /** Its props. */
  props: Data;
  /** Its children. */
  children: Array<unknown>;
}

export interface Query {
  type?: string;
  text?: string | RegExp;
  key?: string;
}

export interface Mounted {
  find(q: Query): Promise<UiElement | undefined>;
  findAll(q?: Query): Promise<Array<UiElement>>;
  // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
  press(t: { key: string }): Promise<unknown>;
  // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
  input(t: { key: string; text: string; kind?: string }): Promise<unknown>;
  // oxlint-disable-next-line quality/no-unknown-returns -- engine double: hands back whatever the mod under test returned
  select(t: { key: string; value: unknown }): Promise<unknown>;
  unmount(): Promise<void>;
}

export interface Site {
  e: Data;
  tree: unknown;
  drawing: Promise<unknown>;
  mounted: boolean;
  redraw: () => void;
}
