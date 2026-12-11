import { activity, journal } from "./records.js";
import type { EditRecord } from "./records.js";

export function lastActivity(owner: string) {
  return activity.get(owner) ?? 0;
}

export function journalTail(rec: EditRecord | null) {
  if (!rec) {
    return null;
  }

  return [...journal.keys()].filter((n) => n.startsWith(`${rec.key}-`)).sort().at(-1) ?? null;
}

export function recordNames(key: string, owner: string) {
  return [...journal.keys()].filter((n) => n.startsWith(`${key}-`) && n.endsWith(`-${owner}.json`)).sort();
}

export function readRecords(names: ReadonlyArray<string>) {
  return names.map((n) => {
    const r = journal.get(n);

    if (!r) {
      throw new Error("record gone");
    }

    return r;
  });
}

export function clearRecords(names: ReadonlyArray<string>) {
  for (const n of names) {
    journal.delete(n);
  }
}
