import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { pathToFileURL } from "node:url";
import { dprintArgv, findDprint } from "../skills/dprint/find-dprint.js";

/** LSP range: zero-based line and UTF-16 character offsets, end exclusive. */
type LspRange = {
  /** First position inside the range. */
  start: { line: number; character: number };
  /** First position after the range. */
  end: { line: number; character: number };
};

/** LSP `TextEdit`: replace `range` with `newText`. */
type TextEdit = {
  /** Range of the original document to replace. */
  range: LspRange;
  /** Replacement text. */
  newText: string;
};

const isTextEdits = (value: unknown): value is Array<TextEdit> =>
  Array.isArray(value)
  && value.every((e: unknown) => typeof e === "object" && e !== null && "range" in e && "newText" in e && typeof e.newText === "string");

const REQUEST_TIMEOUT_MS = 30_000;

const IDLE_MS = 120_000;
const COOLDOWN_MS = 60_000;
const NOT_FOUND_RETRY_MS = 30_000;
const FORMAT_OPTIONS = { tabSize: 2, insertSpaces: true };

class TimeoutError extends Error {}

type RpcMessage = {
  id?: unknown;
  method?: unknown;
  result?: unknown;
  error?: { message?: unknown } | null;
};

type Pending = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
};

/** Client for one `dprint lsp` child rooted at one working directory. */
export class DprintLsp {
  private readonly cwd: string;
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private buf: Buffer = Buffer.alloc(0);
  private chunks: Array<Buffer> = [];
  private pendingLen = 0;
  private need = 0;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private queue: Promise<unknown> = Promise.resolve();
  private active = 0;
  private readonly timeoutMs: number;
  private readonly idleMs: number;
  private closed = false;
  private idle: NodeJS.Timeout | undefined;
  private readonly failedAt = new Map<string, number>();
  private noDprintUntil = 0;

  /**
   * Create a client; the child is spawned lazily on the first {@link DprintLsp.format}.
   *
   * @param opts - Client options; `cwd` is the working directory and LSP root of the child, `timeoutMs`
   * (default 30 s; tests) the request timeout, `idleMs` (default 2 min; tests) the idle time before the child exits.
   */
  constructor(opts: { cwd: string; timeoutMs?: number; idleMs?: number }) {
    this.cwd = opts.cwd;
    this.idleMs = opts.idleMs ?? IDLE_MS;
    this.timeoutMs = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  /** `true` while a format is queued or running. */
  get busy() {
    return this.active > 0;
  }

  /**
   * Format a document as dprint would format the file at `uri`.
   *
   * @param uri - `file://` URI of the document; dprint picks the plugin by its extension.
   * @param text - Document content (sent via `didOpen`, nothing is read from disk).
   * @returns The formatted text, or `null` when dprint returns no edits (already formatted).
   * Rejects on any failure: dprint missing, crash, timeout, cooldown or error response.
   */
  format(uri: string, text: string) {
    clearTimeout(this.idle);

    this.active++;

    const run = this.queue.then(() => this.formatNow(uri, text));

    const tail = run.catch(() => {}).then(() => {
      this.active--;

      if (this.queue === tail) {
        this.idle = setTimeout(() => this.dispose(), this.idleMs).unref();
      }
    });

    this.queue = tail;

    return run;
  }

  /**
   * Kill the child, if any, and reject every in-flight request.
   */
  dispose() {
    clearTimeout(this.idle);

    this.resetBuf();

    const child = this.child;

    this.child = null;
    this.ready = null;

    child?.kill();

    this.failPending(new Error("dprint lsp disposed"));
  }

  /**
   * Retire the client for good (eviction, shutdown): like {@link DprintLsp.dispose}, but formats still queued or
   * started later fail instead of spawning a child nobody tracks.
   */
  close() {
    this.closed = true;

    this.dispose();
  }

  private failPending(err: Error) {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);

      p.reject(err);
    }

    this.pending.clear();
  }

  private async formatNow(uri: string, text: string) {
    if (this.closed) {
      throw new Error("dprint lsp: client closed");
    }

    const now = Date.now();

    if (now - (this.failedAt.get(uri) ?? 0) < COOLDOWN_MS) {
      throw new Error("dprint lsp: cooling down after a timeout");
    }

    try {
      await this.start();
    } catch (error) {
      this.noteTimeout(uri, error, now);

      throw error;
    }

    this.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "", version: 1, text },
    });

    try {
      const edits: unknown = await this.request(
        "textDocument/formatting",
        { textDocument: { uri }, options: FORMAT_OPTIONS },
      );

      return isTextEdits(edits) && edits.length > 0 ? applyTextEdits(text, edits) : null;
    } catch (error) {
      this.noteTimeout(uri, error, now);

      throw error;
    } finally {
      this.notify("textDocument/didClose", { textDocument: { uri } });
    }
  }

  private noteTimeout(uri: string, e: unknown, now: number) {
    if (!(e instanceof TimeoutError)) {
      return;
    }

    for (const [u, t] of this.failedAt) {
      if (now - t >= COOLDOWN_MS) {
        this.failedAt.delete(u);
      }
    }

    this.failedAt.set(uri, Date.now());
  }

  private async start() {
    if (this.ready) {
      return this.ready;
    }

    if (Date.now() < this.noDprintUntil) {
      throw new Error("dprint not found");
    }

    const cmd = await findDprint();

    if (this.closed) {
      throw new Error("dprint lsp: client closed");
    }

    if (this.ready) {
      return this.ready;
    }

    if (!cmd) {
      this.noDprintUntil = Date.now() + NOT_FOUND_RETRY_MS;

      throw new Error("dprint not found");
    }

    const child = spawn(...dprintArgv(cmd, ["lsp"]), { cwd: this.cwd, stdio: "pipe" });

    this.child = child;

    this.resetBuf();

    child.stdin.on("error", () => {});

    child.stderr.on("data", (d: Buffer) => process.stderr.write(d));

    child.stdout.on("data", (d: Buffer) => {
      if (this.child === child) {
        this.onData(d);
      }
    });

    const dead = (err: Error) => {
      if (this.child !== child) {
        return;
      }

      this.child = null;
      this.ready = null;

      this.failPending(err);
    };

    child.on("error", (e) => dead(e));

    child.on("exit", (code, signal) => dead(new Error(`dprint lsp exited (${code ?? signal})`)));

    const ready = this.request("initialize", {
      processId: process.pid,
      rootUri: pathToFileURL(this.cwd).href,
      capabilities: {},
    }).then(
      () => this.notify("initialized", {}),
      (error: unknown) => {
        if (this.child === child) {
          this.dispose();
        }

        throw error;
      },
    );

    this.ready = ready;

    return ready;
  }

  private onData(chunk: Buffer) {
    this.chunks.push(chunk);

    this.pendingLen += chunk.length;

    if (this.pendingLen < this.need) {
      return;
    }

    this.buf = Buffer.concat([this.buf, ...this.chunks]);
    this.chunks = [];
    this.pendingLen = 0;
    this.need = 0;

    for (;;) {
      const sep = this.buf.indexOf("\r\n\r\n");

      if (sep === -1) {
        return;
      }

      const len = /content-length:\s*(\d+)/i.exec(
        this.buf.subarray(0, sep).toString("ascii"),
      )?.[1];

      if (len === undefined) {
        this.broken();

        return;
      }

      const end = sep + 4 + Number(len);

      if (this.buf.length < end) {
        this.need = end - this.buf.length;

        return;
      }

      const body = this.buf.subarray(sep + 4, end).toString("utf8");

      this.buf = end === this.buf.length ? Buffer.alloc(0) : this.buf.subarray(end);

      let msg: unknown;

      try {
        msg = JSON.parse(body);
      } catch {
        this.broken();

        return;
      }

      if (typeof msg === "object" && msg !== null) {
        this.onMessage(msg);
      }
    }
  }

  private resetBuf() {
    this.buf = Buffer.alloc(0);
    this.chunks = [];
    this.pendingLen = 0;
    this.need = 0;
  }

  private broken() {
    this.resetBuf();

    this.dispose();
  }

  private onMessage(msg: RpcMessage) {
    if (msg.id === undefined || msg.id === null) {
      return;
    }

    if (msg.method !== undefined) {
      this.send({ jsonrpc: "2.0", id: msg.id, result: null });

      return;
    }

    if (typeof msg.id !== "number") {
      return;
    }

    const p = this.pending.get(msg.id);

    if (!p) {
      return;
    }

    this.pending.delete(msg.id);

    clearTimeout(p.timer);

    if (msg.error) {
      p.reject(
        new Error(
          typeof msg.error.message === "string"
            ? msg.error.message
            : "JSON-RPC error",
        ),
      );
    } else {
      p.resolve(msg.result);
    }
  }

  private request(method: string, params: unknown) {
    if (!this.child) {
      return Promise.reject(new Error("dprint lsp is not running"));
    }

    const id = this.nextId++;

    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);

        reject(new TimeoutError(`dprint lsp: ${method} timed out`));

        this.dispose();
      }, this.timeoutMs);

      this.pending.set(id, { resolve, reject, timer });

      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  private notify(method: string, params: unknown) {
    this.send({ jsonrpc: "2.0", method, params });
  }

  private send(msg: unknown) {
    const body = Buffer.from(JSON.stringify(msg), "utf8");

    this.child?.stdin.write(
      Buffer.concat([
        Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii"),
        body,
      ]),
    );
  }
}

/**
 * Apply LSP text edits to a document.
 *
 * @remarks
 * Positions past a line's end clamp to the line end (before a CRLF's `\r`); lines past the end clamp to the
 * document end. Edits starting at the same position are applied in array order.
 *
 * shortcut: positions assume `\n` or `\r\n` line breaks and UTF-16 offsets (LSP default); upgrade if dprint
 * ever negotiates `positionEncoding`.
 *
 * @param text - Original document.
 * @param edits - Non-overlapping edits against `text`, in any order.
 * @returns The edited document.
 */
export function applyTextEdits(text: string, edits: Array<TextEdit>) {
  const starts = [0];

  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) {
    starts.push(i + 1);
  }

  const offset = (p: { line: number; character: number }) => {
    if (p.line >= starts.length) {
      return text.length;
    }

    let lineEnd = p.line + 1 < starts.length ? starts[p.line + 1] - 1 : text.length;

    if (p.line + 1 < starts.length && text[lineEnd - 1] === "\r") {
      lineEnd--;
    }

    return Math.min(starts[p.line] + p.character, lineEnd);
  };

  const spans = edits
    .map((e, i) => ({
      s: offset(e.range.start),
      e: offset(e.range.end),
      t: e.newText,
      i,
    }))
    .sort((x, y) => x.s - y.s || x.i - y.i);

  const parts: Array<string> = [];
  let pos = 0;

  for (const { s, e, t } of spans) {
    parts.push(text.slice(pos, s), t);

    pos = e;
  }

  parts.push(text.slice(pos));

  return parts.join("");
}
