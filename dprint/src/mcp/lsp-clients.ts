import { DprintLsp } from "./lsp.js";

const clients = new Map<string, DprintLsp>();

const MAX_CLIENTS = 8;

export const client = (cwd: string, key = cwd) => {
  let c = clients.get(key);

  if (c) {
    clients.delete(key);
  } else {
    c = new DprintLsp({ cwd });

    for (const [k, old] of clients) {
      if (clients.size < MAX_CLIENTS) {
        break;
      }

      if (old.busy) {
        continue;
      }

      old.close();

      clients.delete(k);
    }
  }

  clients.set(key, c);

  return c;
};

/**
 * Kill every `dprint lsp` child (called when MCP stdin closes).
 */
export function disposeLsp() {
  for (const c of clients.values()) {
    c.close();
  }

  clients.clear();
}
