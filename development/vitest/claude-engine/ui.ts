import { isRegExp } from "node:util/types";
import { isCallable, isData } from "./data.ts";
import type { Data } from "./types/hook.ts";
import type { Query, UiElement } from "./types/ui.ts";

const textOf = (n: unknown): string => {
  const children: Array<unknown> = isData(n) && Array.isArray(n.children) ? n.children : [];

  return children.map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : isData(c) ? textOf(c) : "")).join("");
};

const isElement = (n: unknown): n is UiElement => isData(n) && typeof n.type === "string";

export const nodes = (n: unknown, out: Array<UiElement> = []): Array<UiElement> => {
  if (Array.isArray(n)) {
    for (const c of n) {
      nodes(c, out);
    }
  } else if (isElement(n)) {
    out.push(n);

    nodes(n.children ?? [], out);
  }

  return out;
};

export const matches = (n: UiElement, q: Query) =>
  (q.type === undefined || n.type === q.type) && (q.key === undefined || n.props?.key === q.key)
  && (q.text === undefined || (isRegExp(q.text) ? q.text.test(textOf(n)) : textOf(n).includes(q.text)));

export const handle = (n: UiElement, name: string, ...args: Array<unknown>) => {
  const f = n.props[name];

  return isCallable(f) ? f(...args) : undefined;
};

interface ElementFactories {
  [type: string]: (props?: Data) => UiElement;
}

export const elements = new Proxy({}, {
  get: (_, type) =>
    typeof type === "string"
      ? (props: Data = {}) => {
        const { children, ...rest } = props;

        return { type, props: rest, children: children === undefined ? [] : [children].flat() };
      }
      : undefined,
}) as ElementFactories;
