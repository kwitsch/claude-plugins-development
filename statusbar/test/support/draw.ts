import type { RenderComponent, RenderSurface } from "claude-code";
import { expect } from "claude-code/testing";
import type { Mounted } from "claude-code/testing";

type Site = { find(q: { type: string; text: RegExp }): Promise<{ props: { color?: unknown }; children: Array<unknown> } | undefined> };

type Drawn = { type: string; props?: object; children?: Array<unknown> };

export const rabbit = async (ui: Site) => {
  const node = await ui.find({ type: "Text", text: /\u{1F407}/u });

  return node === undefined ? undefined : { text: node.children.join(""), color: node.props.color };
};

const isDrawn = (v: unknown): v is Drawn => typeof v === "object" && v !== null && "type" in v && typeof v.type === "string";

export const tree = (v: Drawn): Drawn => {
  const node: Drawn = { type: v.type };

  if (v.props !== undefined && Object.keys(v.props).length > 0) {
    expect(Object.values(v.props).filter((x) => x === undefined)).toEqual([]);

    node.props = v.props;
  }

  const kids = (v.children ?? []).map((c) => (isDrawn(c) ? tree(c) : c));

  if (kids.length > 0) {
    node.children = kids;
  }

  return node;
};

export const drawn = async <P extends RenderSurface, C extends RenderComponent>(ui: Mounted<P, C>): Promise<Drawn | undefined> => {
  const row = await ui.drawn();

  return isDrawn(row) ? tree(row) : undefined;
};
