import { PHASE_TEXT, phaseGroup } from "./phase.js";
import type { Phase } from "./phase.js";
import type { Priority } from "./rating/priority.js";
import { cut, mdEscape, printable } from "./text.js";

/** The id of the ticket pane (`$.ui.open`, the `ui.render` matcher). */
export const PANE_ID = "github-issues";

/** The ticket pane's title. */
export const PANE_TITLE = "GitHub issues";

/** One ticket row of the pane; `rank` is the issue's place in dispatch order. */
export type TicketRow = { number: number; title: string; url: string; phase: Phase; detail?: string; priority?: Priority; prNumber?: number; prUrl?: string; rank: number };

/** The pane's header line. */
export type PaneHeader = { repo: string; on: boolean; lastTick: number | undefined; error: string | undefined; tools: string };

const PANE_MAX = 100_000;

const GITHUB = "https://github.com/";

const LEVEL = { high: 0, normal: 1, low: 2 };

const safe = (text: string) => mdEscape(cut(printable(text, false), 80));

const link = (label: string, url: string | undefined) => (url !== undefined && url.startsWith(GITHUB) && !/[\s()<>]/.test(url) ? `[${label}](${url})` : label);

const priorityText = (p: Priority | undefined) => (p === undefined ? "unrated" : `${p.level}${p.source === "rule" ? "*" : ""}`);

const clock = (ms: number | undefined) => (ms === undefined ? "never" : new Date(ms).toISOString().slice(11, 19));

const level = (r: TicketRow) => (r.priority === undefined ? 3 : LEVEL[r.priority.level]);

function sortRows(rows: ReadonlyArray<TicketRow>) {
  return [...rows].sort((a, b) => phaseGroup(a.phase) - phaseGroup(b.phase) || (phaseGroup(a.phase) === 1 ? level(a) - level(b) : 0) || a.rank - b.rank);
}

/**
 * The pane's markdown: a header line and one bullet per ticket (issue link, priority, phase, PR link, detail).
 *
 * @param header - The header data.
 * @param rows - The tickets.
 * @returns The markdown, at most 100,000 code points.
 */
export function ticketsMarkdown(header: PaneHeader, rows: ReadonlyArray<TicketRow>) {
  const head = `**${mdEscape(printable(header.repo, false))}** · ${header.on ? "on" : "off"} · last tick ${clock(header.lastTick)}${header.error === undefined ? "" : ` · error: ${safe(header.error)}`}\n\n${mdEscape(printable(header.tools, false))}`;

  const bullets = sortRows(rows).map((r) => {
    const parts = [link(`#${String(r.number)} ${safe(r.title)}`, r.url)];

    if (r.phase !== "merged") {
      parts.push(priorityText(r.priority));
    }

    parts.push(PHASE_TEXT[r.phase]);

    if (r.prNumber !== undefined) {
      parts.push(link(`PR #${String(r.prNumber)}`, r.prUrl));
    }

    if (r.detail !== undefined && r.detail !== "") {
      parts.push(safe(r.detail));
    }

    return `- ${parts.join(" · ")}`;
  });

  return cut([head, "", ...(bullets.length === 0 ? ["No tickets."] : bullets)].join("\n"), PANE_MAX);
}

/**
 * The tickets as plain text lines (the `status` answer).
 *
 * @param rows - The tickets.
 * @returns One line per ticket, or a no-ticket line.
 */
export function statusLines(rows: ReadonlyArray<TicketRow>) {
  if (rows.length === 0) {
    return "issues: no tickets";
  }

  return sortRows(rows)
    .map((r) => {
      const parts = [`#${String(r.number)} ${cut(printable(r.title, false), 80)}`];

      if (r.phase !== "merged") {
        parts.push(priorityText(r.priority));
      }

      parts.push(PHASE_TEXT[r.phase]);

      if (r.prNumber !== undefined) {
        parts.push(`PR #${String(r.prNumber)}`);
      }

      if (r.detail !== undefined && r.detail !== "") {
        parts.push(cut(printable(r.detail, false), 200));
      }

      return parts.join(" · ");
    })
    .join("\n");
}
