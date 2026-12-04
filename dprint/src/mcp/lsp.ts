/**
 * Minimal `dprint lsp` client.
 *
 * @remarks
 * One lazily spawned child per {@link DprintLsp} speaks Content-Length framed JSON-RPC over stdio. Calls to
 * {@link DprintLsp.format} run one at a time (promise-chain mutex) and the child is respawned after a crash.
 *
 * @packageDocumentation
 */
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

/** Default per-request timeout; a request that exceeds it kills the child, the next format respawns it. */
const REQUEST_TIMEOUT_MS = 30_000;

/** Idle time after which the child exits (it holds the memory of the largest document it formatted); the next format respawns it. */
const IDLE_MS = 120_000;
/** After a request timeout, formats of the same document fail at once for this long (offline plugin host). */
const COOLDOWN_MS = 60_000;
/** After dprint was not found, {@link DprintLsp.start} does not search again for this long (a dprint installed mid-session is picked up). */
const NOT_FOUND_RETRY_MS = 30_000;
/** Required by the LSP formatting requests; dprint takes its real settings from the project config. */
const FORMAT_OPTIONS = { tabSize: 2, insertSpaces: true };

/** A request that got no response in time (as opposed to an error response or a dead child). */
class TimeoutError extends Error {}

/** A JSON-RPC message from the child, as far as this client reads it; every field is checked before use. */
type RpcMessage = {
  /** Request/response id; absent or `null` on notifications. */
  id?: unknown;
  /** Set on server-to-client requests and notifications. */
  method?: unknown;
  /** Response payload. */
  result?: unknown;
  /** Error response payload. */
  error?: { message?: unknown } | null;
};

/** An in-flight request awaiting its response. */
type Pending = {
  /** Settles the request with the response `result`. */
  resolve: (v: unknown) => void;
  /** Settles the request with an error response, a timeout or the child's death. */
  reject: (e: Error) => void;
  /** Timeout of the request. */
  timer: NodeJS.Timeout;
};

/** Client for one `dprint lsp` child rooted at one working directory. */
export class DprintLsp {
  /** Working directory and `rootUri` of the child; decides which dprint config applies. */
  private readonly cwd: string;
  /** The running child, or `null` before the first format and after it died. */
  private child: ChildProcessWithoutNullStreams | null = null;
  /** Settles once `initialize` succeeded; `null` until the child is (re)started. */
  private ready: Promise<void> | null = null;
  /** Unconsumed stdout bytes (an incomplete frame). */
  private buf: Buffer = Buffer.alloc(0);
  /** Chunks read while the frame at the head of {@link buf} is still incomplete; joined once per frame. */
  private chunks: Array<Buffer> = [];
  /** Bytes in {@link chunks}. */
  private pendingLen = 0;
  /** Bytes still missing for the frame at the head of {@link buf}; `0` while its size is unknown. */
  private need = 0;
  /** Id of the next request. */
  private nextId = 1;
  /** In-flight requests by id. */
  private readonly pending = new Map<number, Pending>();
  /** Tail of the format queue; every format waits for the previous one. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Formats queued or running; eviction must not close a client while this is above 0. */
  private active = 0;
  /** Request timeout in ms. */
  private readonly timeoutMs: number;
  /** Idle time in ms before the child is stopped. */
  private readonly idleMs: number;
  /** Set by {@link DprintLsp.close}: the client was evicted or shut down and must not start a child again. */
  private closed = false;
  /** Pending idle stop; armed when the format queue drains, cleared by the next format. */
  private idle: NodeJS.Timeout | undefined;
  /** `Date.now()` of the last request timeout by document URI; pruned when it grows. */
  private readonly failedAt = new Map<string, number>();
  /** `Date.now()` until which {@link DprintLsp.start} does not search for dprint again after a miss. */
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
  get busy(): boolean {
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
  format(uri: string, text: string): Promise<string | null> {
    clearTimeout(this.idle);

    this.active++;

    const run = this.queue.then(() => this.formatNow(uri, text));

    const tail = run.catch(() => {}).then(() => { // a failed call must not block the next one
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
  dispose(): void {
    clearTimeout(this.idle);

    this.resetBuf(); // a big last reply must not stay pinned in a client without a child

    const child = this.child;

    this.child = null;
    this.ready = null;

    child?.kill();

    this.failPending(new Error("dprint lsp disposed")); // the exit handler ignores a disposed child
  }

  /**
   * Retire the client for good (eviction, shutdown): like {@link DprintLsp.dispose}, but formats still queued or
   * started later fail instead of spawning a child nobody tracks.
   */
  close(): void {
    this.closed = true;

    this.dispose();
  }

  /**
   * Reject and forget every in-flight request.
   *
   * @param err - Rejection reason.
   */
  private failPending(err: Error): void {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);

      p.reject(err);
    }

    this.pending.clear();
  }

  /**
   * Body of {@link DprintLsp.format}, run under the queue.
   *
   * @param uri - `file://` URI of the document.
   * @param text - Document content.
   * @returns The formatted text, or `null` when there are no edits.
   *
   * @remarks
   * Fails at once for {@link COOLDOWN_MS} after a request timeout for the same `uri`; other documents are
   * not affected.
   */
  private async formatNow(uri: string, text: string): Promise<string | null> {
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
      this.noteTimeout(uri, error, now); // an initialize timeout starts the cooldown too

      throw error;
    }

    this.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "", version: 1, text },
    });

    try {
      const edits = await this.request<Array<TextEdit> | null>(
        "textDocument/formatting",
        { textDocument: { uri }, options: FORMAT_OPTIONS },
      );

      return edits && edits.length > 0 ? applyTextEdits(text, edits) : null;
    } catch (error) {
      this.noteTimeout(uri, error, now);

      throw error;
    } finally {
      this.notify("textDocument/didClose", { textDocument: { uri } });
    }
  }

  /**
   * Start the cooldown of a document after a request timeout; other errors are ignored.
   *
   * @param uri - `file://` URI of the document whose request failed.
   * @param e - The error the request rejected with.
   * @param now - `Date.now()` at the start of the format, for pruning expired entries.
   */
  private noteTimeout(uri: string, e: unknown, now: number): void {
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

  /**
   * Spawn and initialize the child unless it is already running.
   *
   * @returns Settles once the child answered `initialize`; rejects when dprint is missing (not searched again
   * for 30 s after a miss) or fails to start.
   */
  private async start(): Promise<void> {
    if (this.ready) {
      return this.ready;
    }

    if (Date.now() < this.noDprintUntil) {
      throw new Error("dprint not found");
    }

    const cmd = await findDprint();

    if (this.closed) {
      throw new Error("dprint lsp: client closed");
    } // closed while the lookup (an npx probe) ran

    if (this.ready) {
      return this.ready;
    } // another caller started the child while the lookup (an npx probe) ran

    if (!cmd) {
      this.noDprintUntil = Date.now() + NOT_FOUND_RETRY_MS;

      throw new Error("dprint not found");
    }

    // via npx the child is npx; killing it also ends the dprint lsp it started (checked: npx -> sh -> dprint)
    const child = spawn(...dprintArgv(cmd, ["lsp"]), { cwd: this.cwd, stdio: "pipe" });

    this.child = child;

    this.resetBuf();

    child.stdin.on("error", () => {}); // EPIPE after a crash; the crash itself surfaces via exit/error

    child.stderr.on("data", (d: Buffer) => process.stderr.write(d));

    child.stdout.on("data", (d: Buffer) => {
      if (this.child === child) {
        this.onData(d);
      } // a replaced child's late bytes must not corrupt the new buffer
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

  /**
   * Split stdout into Content-Length frames and dispatch each complete message.
   *
   * @param chunk - Bytes just read from the child's stdout.
   */
  private onData(chunk: Buffer): void {
    this.chunks.push(chunk);

    this.pendingLen += chunk.length;

    if (this.pendingLen < this.need) {
      return;
    } // a big body arrives in many chunks: join once, not per chunk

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

      // an empty view would pin the whole buffer the reply was assembled in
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

  /** Drop all buffered stdout bytes. */
  private resetBuf(): void {
    this.buf = Buffer.alloc(0);
    this.chunks = [];
    this.pendingLen = 0;
    this.need = 0;
  }

  /**
   * Handle an unparseable frame: the stream is out of sync, so kill the child and let pending requests
   * reject now instead of timing out.
   */
  private broken(): void {
    this.resetBuf();

    this.dispose();
  }

  /**
   * Route one JSON-RPC message from the child.
   *
   * @param msg - Parsed message: a response settles its pending request, a server-to-client request is
   * answered with `null`, a notification is ignored.
   */
  private onMessage(msg: RpcMessage): void {
    if (msg.id === undefined || msg.id === null) {
      return;
    } // server notification

    if (msg.method !== undefined) {
      this.send({ jsonrpc: "2.0", id: msg.id, result: null }); // server->client request

      return;
    }

    if (typeof msg.id !== "number") {
      return;
    } // not one of ours: this client only sends numeric ids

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

  /**
   * Send a request and wait for its response.
   *
   * @typeParam T - Type of the response `result` (the LSP spec's result type for `method`; not checked).
   * @param method - JSON-RPC method.
   * @param params - Method parameters.
   * @returns The response `result`; rejects with an `Error` on an error response or when the child is not running or dies, with a
   * {@link TimeoutError} on a timeout (which also kills the child).
   */
  private request<T = unknown>(method: string, params: unknown): Promise<T> {
    if (!this.child) {
      return Promise.reject(new Error("dprint lsp is not running"));
    }

    const id = this.nextId++;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);

        reject(new TimeoutError(`dprint lsp: ${method} timed out`));

        this.dispose(); // detach now, not on the async exit: the next queued format() must respawn
      }, this.timeoutMs);

      // the result is trusted to match T: dprint answers per the LSP spec for `method`
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject, timer });

      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  /**
   * Send a notification (no response expected).
   *
   * @param method - JSON-RPC method.
   * @param params - Method parameters.
   */
  private notify(method: string, params: unknown): void {
    this.send({ jsonrpc: "2.0", method, params });
  }

  /**
   * Write one Content-Length framed message to the child's stdin; a no-op when no child runs.
   *
   * @param msg - JSON-RPC message.
   */
  private send(msg: unknown): void {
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
export function applyTextEdits(text: string, edits: Array<TextEdit>): string {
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
    } // CRLF: the line ends before the "\r"

    return Math.min(starts[p.line] + p.character, lineEnd); // LSP: past the line end means the line end
  };

  const spans = edits
    .map((e, i) => ({
      s: offset(e.range.start),
      e: offset(e.range.end),
      t: e.newText,
      i,
    }))
    .sort((x, y) => x.s - y.s || x.i - y.i); // same start: array order, so inserts land as listed

  const parts: Array<string> = [];
  let pos = 0;

  for (const { s, e, t } of spans) {
    parts.push(text.slice(pos, s), t);

    pos = e;
  }

  parts.push(text.slice(pos));

  return parts.join("");
}
