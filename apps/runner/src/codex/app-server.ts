import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";

export type JsonRpcMessage = {
  jsonrpc?: "2.0";
  id?: string | number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string; data?: unknown };
};

type PendingRequest = {
  resolve: (message: JsonRpcMessage) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

function waitForExit(child: ChildProcessWithoutNullStreams, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (exited: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.off("exit", onExit);
      resolve(exited);
    };
    const onExit = (): void => finish(true);
    const timer = setTimeout(() => finish(false), timeoutMs);
    child.once("exit", onExit);
  });
}

export type CodexNotification = {
  method: string;
  params: Record<string, unknown>;
};

export type AppServerIdentity = {
  pid: number;
  startedAt: string;
  executable: string;
  parentPid: number;
};

export class CodexAppServer extends EventEmitter {
  private child: ChildProcessWithoutNullStreams | undefined;
  private nextRequestId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly startedAt = new Date().toISOString();
  private stderr = "";
  private initialized = false;
  private stopPromise: Promise<boolean> | undefined;

  constructor(
    private readonly options: { cwd: string; env: NodeJS.ProcessEnv },
  ) {
    super();
  }

  get identity(): AppServerIdentity | undefined {
    if (!this.child?.pid) return undefined;
    return {
      pid: this.child.pid,
      startedAt: this.startedAt,
      executable: "codex",
      parentPid: process.pid,
    };
  }

  get stderrText(): string {
    return this.stderr;
  }

  get isRunning(): boolean {
    return Boolean(this.child && this.child.exitCode === null && this.child.signalCode === null);
  }

  async start(): Promise<void> {
    if (this.child) throw new Error("Codex app-server already started");
    try {
      this.child = spawn("codex", ["app-server", "--listen", "stdio://"], {
        cwd: this.options.cwd,
        env: this.options.env,
        stdio: ["pipe", "pipe", "pipe"],
        detached: process.platform !== "win32",
        shell: false,
      });
      // Attach the error listener before checking pid. ENOENT and other spawn
      // failures are delivered asynchronously by ChildProcess.
      this.attachStreams(this.child);
      if (!this.child.pid) throw new Error("Codex app-server did not provide a pid");
      const response = await this.request("initialize", {
        clientInfo: { name: "corax-runner", version: "0.1.0" },
      });
      if (response.error) throw this.rpcError("initialize", response.error);
      this.sendNotification("initialized", {});
      this.initialized = true;
    } catch (error) {
      // A failed initialize, timeout, or spawn must not leave an app-server
      // outside the manifest's cleanup boundary.
      await this.stop();
      throw error;
    }
  }

  async startThread(cwd: string): Promise<{ id: string; raw: Record<string, unknown> }> {
    this.assertReady();
    const response = await this.request("thread/start", {
      cwd,
      ephemeral: true,
      approvalPolicy: "on-request",
      sandbox: "read-only",
    });
    if (response.error) throw this.rpcError("thread/start", response.error);
    const thread = response.result?.thread;
    if (!thread || typeof thread !== "object" || typeof (thread as { id?: unknown }).id !== "string") {
      throw new Error("thread/start did not return a thread id");
    }
    return { id: (thread as { id: string }).id, raw: thread as Record<string, unknown> };
  }

  async startTurn(threadId: string, text: string): Promise<{ id: string; raw: Record<string, unknown> }> {
    this.assertReady();
    const response = await this.request("turn/start", {
      threadId,
      input: [{ type: "text", text }],
    });
    if (response.error) throw this.rpcError("turn/start", response.error);
    const turn = response.result?.turn;
    if (!turn || typeof turn !== "object" || typeof (turn as { id?: unknown }).id !== "string") {
      throw new Error("turn/start did not return a turn id");
    }
    return { id: (turn as { id: string }).id, raw: turn as Record<string, unknown> };
  }

  async interruptTurn(threadId: string, turnId: string): Promise<void> {
    this.assertReady();
    const response = await this.request("turn/interrupt", { threadId, turnId });
    if (response.error) throw this.rpcError("turn/interrupt", response.error);
  }

  async stop(): Promise<boolean> {
    if (this.stopPromise) return this.stopPromise;
    this.stopPromise = (async (): Promise<boolean> => {
      const child = this.child;
      if (!child) return true;
      if (child.exitCode === null && child.signalCode === null) {
        if (process.platform !== "win32" && child.pid) {
          try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
        } else {
          child.kill("SIGTERM");
        }
      }
      if (!(await waitForExit(child, 1_250))) {
        if (process.platform !== "win32" && child.pid) {
          try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
        } else {
          child.kill("SIGKILL");
        }
        await waitForExit(child, 1_500);
      }
      return child.exitCode !== null || child.signalCode !== null;
    })();
    return this.stopPromise;
  }

  private attachStreams(child: ChildProcessWithoutNullStreams): void {
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => this.handleLine(line));
    child.stderr.on("data", (chunk: Buffer) => {
      this.stderr += chunk.toString("utf8").replaceAll(/(Bearer\s+)[^\s]+/gi, "$1[REDACTED]");
      if (this.stderr.length > 16_000) this.stderr = this.stderr.slice(-16_000);
    });
    child.on("error", (error) => this.failPending(error));
    child.on("exit", (code, signal) => {
      this.failPending(new Error(`Codex app-server exited (${code ?? "null"}, ${signal ?? "no signal"})`));
      this.emit("exit", { code, signal });
    });
  }

  private handleLine(line: string): void {
    try {
      const message = JSON.parse(line) as JsonRpcMessage;
      if (message.id !== undefined && this.pending.has(Number(message.id))) {
        const pending = this.pending.get(Number(message.id));
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pending.delete(Number(message.id));
        pending.resolve(message);
        return;
      }
      if (message.method) {
        this.emit("notification", {
          method: message.method,
          params: message.params ?? {},
        } satisfies CodexNotification);
      }
    } catch {
      this.emit("diagnostic", { type: "invalid_json", line: line.slice(0, 500) });
    }
  }

  private request(method: string, params: Record<string, unknown>): Promise<JsonRpcMessage> {
    if (!this.child?.stdin || this.child.exitCode !== null || this.child.signalCode !== null) {
      return Promise.reject(new Error("Codex app-server is not running"));
    }
    const id = this.nextRequestId++;
    const message = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Codex request timed out: ${method}`));
      }, 30_000);
      this.pending.set(id, { resolve, reject, timer });
      this.child?.stdin.write(`${message}\n`);
    });
  }

  private sendNotification(method: string, params: Record<string, unknown>): void {
    this.child?.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }

  private assertReady(): void {
    if (!this.initialized) throw new Error("Codex app-server is not initialized");
  }

  private rpcError(method: string, error: NonNullable<JsonRpcMessage["error"]>): Error {
    return new Error(`Codex ${method} failed (${error.code ?? "unknown"}): ${error.message ?? "unknown error"}`);
  }

  private failPending(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }
}

export function safeEnvironment(): NodeJS.ProcessEnv {
  const allowed = [
    "PATH", "HOME", "USER", "LOGNAME", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "LC_CTYPE",
    "TERM", "TERM_PROGRAM", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "CODEX_HOME",
  ];
  const environment: NodeJS.ProcessEnv = {};
  for (const key of allowed) {
    const value = process.env[key];
    if (value !== undefined) environment[key] = value;
  }
  environment.CORAX_MODE = "dev-isolated";
  return environment;
}

export function extractString(value: unknown, keys: string[]): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const object = value as Record<string, unknown>;
  for (const key of keys) if (typeof object[key] === "string") return object[key] as string;
  return undefined;
}

export function extractRecord(value: unknown, key: string): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = (value as Record<string, unknown>)[key];
  return record && typeof record === "object" ? record as Record<string, unknown> : undefined;
}

export function requestId(): string {
  return randomUUID();
}
