import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

type JsonRecord = Record<string, unknown>;
export type AcpUpdate = (value: JsonRecord) => void;
export type PermissionRequest = (
  value: JsonRecord,
) => Promise<
  { outcome: "selected"; optionId: string } | { outcome: "cancelled" }
>;
type Pending = {
  resolve: (value: JsonRecord) => void;
  reject: (reason: Error) => void;
};
const record = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const failure = () => new Error("gemini_acp_unavailable");

export class AcpClient {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly child: ChildProcess;
  private closed = false;
  private sessionId?: string;

  private constructor(
    child: ChildProcess,
    private readonly onUpdate: AcpUpdate,
    private readonly permission: PermissionRequest,
  ) {
    this.child = child;
    const output = createInterface({
      input: child.stdout!,
      crlfDelay: Infinity,
    });
    output.on("line", (line) => void this.message(line));
    output.on("close", () => this.failPending());
    child.once("error", () => this.failPending());
    child.once("exit", () => this.failPending());
    child.stderr?.resume();
  }

  static async start(
    executable: string,
    args: string[],
    options: {
      cwd: string;
      env: NodeJS.ProcessEnv;
      onUpdate: AcpUpdate;
      permission: PermissionRequest;
      onSpawn?: (child: ChildProcess) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
    },
  ) {
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env,
      detached: process.platform !== "win32",
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
    });
    if (!child.pid || !child.stdin || !child.stdout) {
      child.kill();
      throw failure();
    }
    const client = new AcpClient(child, options.onUpdate, options.permission);
    const abort = () => {
      client.failPending();
      child.stdin?.end();
    };
    options.signal?.addEventListener("abort", abort, { once: true });
    try {
      options.signal?.throwIfAborted();
      options.onSpawn?.(child);
      const timeout = options.timeoutMs ?? 10_000;
      const initialized = await client.request(
        "initialize",
        {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: {
            name: "corax",
            title: "Corax",
            version: "0.9.0",
          },
        },
        timeout,
      );
      if (
        initialized.protocolVersion !== 1 ||
        !record(initialized.agentInfo) ||
        initialized.agentInfo.name !== "gemini-cli" ||
        typeof initialized.agentInfo.version !== "string"
      )
        throw failure();
      const session = await client.request(
        "session/new",
        { cwd: options.cwd, mcpServers: [] },
        timeout,
      );
      if (
        typeof session.sessionId !== "string" ||
        session.sessionId.length > 128
      )
        throw failure();
      client.sessionId = session.sessionId;
      options.signal?.throwIfAborted();
      return client;
    } catch (error) {
      await client.close();
      throw error;
    } finally {
      options.signal?.removeEventListener("abort", abort);
    }
  }

  get process() {
    return this.child;
  }

  prompt(text: string, timeoutMs: number) {
    if (!this.sessionId) return Promise.reject(failure());
    return this.request(
      "session/prompt",
      {
        sessionId: this.sessionId,
        prompt: [{ type: "text", text }],
      },
      timeoutMs,
    );
  }

  cancel() {
    if (this.closed || !this.sessionId) return;
    void this.notify("session/cancel", { sessionId: this.sessionId }).catch(
      () => this.failPending(),
    );
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.failPending();
    this.child.stdin?.end();
  }

  private request(method: string, params: JsonRecord, timeoutMs: number) {
    if (this.closed) return Promise.reject(failure());
    const id = this.nextId++;
    return new Promise<JsonRecord>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(failure());
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      void this.send({ jsonrpc: "2.0", id, method, params }).catch(
        (error: Error) => {
          const pending = this.pending.get(id);
          this.pending.delete(id);
          pending?.reject(error);
        },
      );
    });
  }

  private notify(method: string, params: JsonRecord) {
    return this.send({ jsonrpc: "2.0", method, params });
  }

  private send(message: JsonRecord) {
    if (this.closed || !this.child.stdin?.writable)
      return Promise.reject(failure());
    const line = JSON.stringify(message);
    if (line.length > 1_048_576) return Promise.reject(failure());
    return new Promise<void>((resolve, reject) =>
      this.child.stdin!.write(line + "\n", (error) =>
        error ? reject(failure()) : resolve(),
      ),
    );
  }

  private async message(line: string) {
    if (line.length > 2_097_152) return this.failPending();
    let value: unknown;
    try {
      value = JSON.parse(line) as unknown;
    } catch {
      return this.failPending();
    }
    if (!record(value) || value.jsonrpc !== "2.0") return this.failPending();
    if (Number.isSafeInteger(value.id) && this.pending.has(Number(value.id))) {
      const pending = this.pending.get(Number(value.id))!;
      this.pending.delete(Number(value.id));
      if (record(value.error)) pending.reject(failure());
      else if (record(value.result)) pending.resolve(value.result);
      else pending.reject(failure());
      return;
    }
    if (
      Number.isSafeInteger(value.id) &&
      value.method === "session/request_permission" &&
      record(value.params) &&
      value.params.sessionId === this.sessionId
    ) {
      try {
        const result = await this.permission(value.params);
        await this.send({
          jsonrpc: "2.0",
          id: value.id,
          result: { outcome: result },
        });
      } catch {
        await this.send({
          jsonrpc: "2.0",
          id: value.id,
          result: { outcome: { outcome: "cancelled" } },
        });
      }
      return;
    }
    if (value.method === "session/update" && record(value.params)) {
      try {
        this.onUpdate(value.params);
      } catch {
        this.failPending();
      }
      return;
    }
    if (value.method === "session/request_permission")
      return this.failPending();
    if (value.method === "session/notification" && record(value.params)) {
      try {
        this.onUpdate(value.params);
      } catch {
        this.failPending();
      }
      return;
    }
    if (value.id !== undefined) this.failPending();
  }

  private failPending() {
    for (const pending of this.pending.values()) pending.reject(failure());
    this.pending.clear();
  }
}
