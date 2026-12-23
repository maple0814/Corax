import { candidate } from "./candidate.js";
import { tmpdir } from "node:os";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { realpathSync } from "node:fs";
import type { ModelOption, ModelSelection } from "@corax/protocol";
import { decodeModels } from "./models.js";
import { CORAX_VERSION } from "../config/index.js";
import {
  captureGroup,
  resolveExecutable,
  stopProcessTree,
  type AppServerIdentity,
  type Member,
} from "./process-tree.js";
import {
  CodexFailure,
  CodexRpcError,
  decodeRpc,
  extractRecord,
  type CodexServerRequest,
  type RpcResponse,
} from "./rpc.js";
export {
  CodexFailure,
  CodexRpcError,
  extractRecord,
  extractString,
  type CodexNotification,
  type CodexServerRequest,
} from "./rpc.js";
export type { AppServerIdentity } from "./process-tree.js";

function serverRequestKey(id: number | string): string {
  return `${typeof id}:${String(id)}`;
}

type Pending = {
  resolve: (result: RpcResponse) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};
type Started = { id: string; raw: Record<string, unknown> };

export class CodexAppServer extends EventEmitter {
  private child?: ChildProcessWithoutNullStreams;
  private effectiveModel?: string;
  get threadModel() {
    return this.effectiveModel;
  }
  private spawned?: AppServerIdentity;
  private group: Member[] = [];
  private nextRequestId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly serverRequests = new Map<string, CodexServerRequest>();
  private hasStderr = false;
  private initialized = false;
  private stopPromise?: Promise<boolean>;

  constructor(
    private readonly options: {
      cwd: string;
      env: NodeJS.ProcessEnv;
      executable?: string;
      requestTimeoutMs?: number;
    },
  ) {
    super();
  }

  get identity(): AppServerIdentity | undefined {
    return this.spawned;
  }
  get stderrText(): string {
    return this.hasStderr ? "present_redacted" : "";
  }
  get isRunning(): boolean {
    return Boolean(
      this.child?.pid &&
      this.child.exitCode === null &&
      this.child.signalCode === null,
    );
  }

  async start(onSpawn?: (identity: AppServerIdentity) => void): Promise<void> {
    if (this.child || this.stopPromise)
      throw new CodexFailure("codex_spawn_failed");
    const { env } = this.options;
    const cwd = realpathSync(this.options.cwd);
    let executable: string;
    try {
      executable = resolveExecutable(
        this.options.executable ?? "codex",
        env,
        cwd,
      );
    } catch {
      throw new CodexFailure("codex_not_found");
    }
    try {
      const child = spawn(
        executable,
        [
          "app-server",
          "--listen",
          "stdio://",
          "--disable",
          "plugins",
          "--disable",
          "apps",
          "--disable",
          "skill_mcp_dependency_install",
        ],
        {
          cwd,
          env,
          stdio: ["pipe", "pipe", "pipe"],
          detached: process.platform !== "win32",
          shell: false,
        },
      );
      this.child = child;
      this.attachStreams(child);
      if (!child.pid) await once(child, "spawn");
      if (!child.pid) throw new CodexFailure("codex_spawn_failed");
      this.spawned = Object.freeze({
        pid: child.pid,
        startedAt: new Date().toISOString(),
        executable,
        parentPid: process.pid,
        processGroupId: process.platform === "win32" ? null : child.pid,
        cwd,
        version: "unknown",
      });
      onSpawn?.(this.spawned);
      const response = await this.request("initialize", {
        clientInfo: { name: "corax-runner", version: CORAX_VERSION },
      });
      const agent = response.result?.userAgent;
      if (typeof agent !== "string" || !agent.trim())
        throw new CodexFailure("codex_protocol_error");
      const version =
        typeof agent === "string"
          ? /(?:^|\/)(\d+\.\d+\.\d+)(?:\s|$)/.exec(agent)?.[1]
          : undefined;
      if (version) this.spawned = Object.freeze({ ...this.spawned, version });
      this.group = captureGroup(this.spawned);
      this.write({ jsonrpc: "2.0", method: "initialized", params: {} });
      this.initialized = true;
    } catch (error) {
      try {
        await this.stop();
      } catch {
        // Runner rollback checks the same cached stop promise and retains the receipt.
      }
      if (!this.spawned) throw new CodexFailure("codex_spawn_failed");
      throw error;
    }
  }

  async startThread(cwd: string): Promise<Started> {
    this.assertReady();
    if (realpathSync(cwd) !== this.spawned?.cwd)
      throw new CodexFailure("codex_protocol_error");
    return this.startEntity("thread", {
      cwd: this.spawned.cwd,
      ephemeral: true,
      approvalPolicy: "on-request",
      sandbox: "read-only",
    });
  }

  async generateCandidate(prompt: string, model: string, signal: AbortSignal) {
    this.assertReady();
    signal.throwIfAborted();
    const cwd = realpathSync(tmpdir());
    if (cwd === this.spawned?.cwd) throw new Error("executor_cwd");
    const { result } = await this.request("thread/start", {
      cwd,
      ephemeral: true,
      model,
      sandbox: "read-only",
      approvalPolicy: "never",
      baseInstructions:
        "You return JSON candidate text only. Never call tools or read files.",
      config: {
        features: {
          shell_tool: false,
          apps: false,
          plugins: false,
          skip_host_skill_discovery: true,
          skill_mcp_dependency_install: false,
          multi_agent: false,
        },
        mcp_servers: {},
        web_search: "disabled",
        project_doc_max_bytes: 0,
      },
    });
    const thread = extractRecord(result, "thread");
    if (
      !thread ||
      typeof thread.id !== "string" ||
      !thread.id ||
      thread.id.length > 128
    )
      throw new Error("executor_thread");
    try {
      if (
        result?.model !== model ||
        result.approvalPolicy !== "never" ||
        extractRecord(result, "sandbox")?.type !== "readOnly" ||
        result.cwd !== cwd
      )
        throw new Error("executor_policy");
      return await candidate(this, thread.id, model, prompt, signal);
    } finally {
      await this.request("thread/unsubscribe", { threadId: thread.id }).catch(
        () => {},
      );
    }
  }
  async matchesThreadWorkspace(
    threadId: string,
    workspace: string,
  ): Promise<boolean> {
    this.assertReady();
    const { result } = await this.request("thread/list", {
      includedThreadIds: [threadId],
      sourceKinds: ["appServer"],
      useStateDbOnly: true,
      limit: 1,
    });
    if (
      !Array.isArray(result?.data) ||
      result.data.length > 1 ||
      result.nextCursor !== null
    )
      throw new CodexFailure("codex_protocol_error");
    // Ephemeral threads need not have an indexed rollout. A match never grants write access.
    if (!result.data.length) return true;
    const record = extractRecord({ thread: result.data[0] }, "thread");
    if (record?.id !== threadId || typeof record.cwd !== "string") return false;
    return realpathSync(record.cwd) === realpathSync(workspace);
  }

  async listModels(): Promise<ModelOption[]> {
    this.assertReady();
    const response = await this.request("model/list", {});
    return decodeModels(response.result?.data ?? response.result?.models);
  }

  async startTurn(
    threadId: string,
    text: string,
    selection?: ModelSelection,
  ): Promise<Started> {
    this.assertReady();
    return this.startEntity("turn", {
      threadId,
      input: [{ type: "text", text }],
      model: selection?.id,
      effort: selection?.effort,
    });
  }

  private async startEntity(
    kind: "thread" | "turn",
    params: Record<string, unknown>,
  ): Promise<Started> {
    const response = await this.request(`${kind}/start`, params);
    const raw = extractRecord(response.result, kind);
    const model = response.result?.model;
    if (
      kind === "thread" &&
      typeof model === "string" &&
      /^[a-zA-Z0-9_./:[\]-]{1,128}$/.test(model)
    )
      this.effectiveModel = model;
    if (
      !raw ||
      typeof raw.id !== "string" ||
      !raw.id.trim() ||
      raw.id.length > 128
    )
      throw new CodexFailure("codex_protocol_error");
    return { id: raw.id, raw };
  }

  async interruptTurn(threadId: string, turnId: string): Promise<void> {
    this.assertReady();
    await this.request("turn/interrupt", { threadId, turnId });
  }

  respondToServerRequest(
    id: number | string,
    result: Record<string, unknown>,
  ): void {
    const key = serverRequestKey(id);
    if (!this.serverRequests.delete(key))
      throw new CodexFailure("codex_protocol_error");
    this.write({ jsonrpc: "2.0", id, result });
  }

  rejectServerRequest(
    id: number | string,
    code = -32601,
    message = "Unsupported request",
  ): void {
    const key = serverRequestKey(id);
    if (!this.serverRequests.delete(key))
      throw new CodexFailure("codex_protocol_error");
    this.write({ jsonrpc: "2.0", id, error: { code, message } });
  }

  stop(): Promise<boolean> {
    this.initialized = false;
    this.stopPromise ??=
      this.child && this.spawned
        ? stopProcessTree(this.child, this.spawned, this.group)
        : Promise.resolve(!this.child?.pid);
    return this.stopPromise;
  }

  private attachStreams(child: ChildProcessWithoutNullStreams): void {
    let buffer = "";
    let dropping = false;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      const lines = chunk.split("\n");
      for (const [index, part] of lines.entries()) {
        if (!dropping) buffer += part;
        if (buffer.length > 4 * 1024 * 1024) {
          this.protocolFailure();
          dropping = true;
          buffer = "";
        }
        if (index === lines.length - 1) break;
        if (!dropping) this.handleLine(buffer);
        buffer = "";
        dropping = false;
      }
    });
    child.stderr.on("data", () => {
      this.hasStderr = true;
    });
    const disconnected = (): void =>
      this.failPending(new CodexFailure("codex_process_exited"));
    child.stdin.on("error", disconnected);
    child.stdout.on("error", disconnected);
    child.on("error", disconnected);
    child.on("exit", (code, signal) => {
      this.initialized = false;
      this.serverRequests.clear();
      disconnected();
      child.stdout.destroy();
      child.stderr.destroy();
      this.emit("exit", { code, signal });
    });
  }

  private protocolFailure(): void {
    this.failPending(new CodexFailure("codex_protocol_error"));
    this.emit("diagnostic", { type: "codex_protocol_error" });
  }

  private handleLine(line: string): void {
    const frame = decodeRpc(line);
    if (!frame) return this.protocolFailure();
    if (frame.kind === "notification") {
      this.emit("notification", frame.value);
      return;
    }
    if (frame.kind === "request") {
      try {
        const key = serverRequestKey(frame.value.id);
        if (this.serverRequests.has(key) || this.serverRequests.size >= 64) {
          this.write({
            jsonrpc: "2.0",
            id: frame.value.id,
            error: {
              code: -32600,
              message: "Invalid or duplicate server request",
            },
          });
          return;
        }
        this.serverRequests.set(key, frame.value);
        if (this.listenerCount("request") === 0) {
          this.rejectServerRequest(frame.value.id);
          return;
        }
        this.emit("request", frame.value);
      } catch {
        this.protocolFailure();
      }
      return;
    }
    const pending = this.pending.get(frame.value.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(frame.value.id);
    pending.resolve(frame.value);
  }

  private write(message: object): void {
    const stream = this.child?.stdin;
    if (!this.isRunning || !stream?.writable || this.stopPromise)
      throw new CodexFailure("codex_process_exited");
    if (stream.writableNeedDrain || stream.writableLength > 128 * 1024)
      throw new CodexFailure("codex_backpressure");
    stream.write(`${JSON.stringify(message)}\n`);
  }

  private async request(
    method: string,
    params: Record<string, unknown>,
  ): Promise<RpcResponse> {
    if (this.pending.size >= 32) throw new CodexFailure("codex_backpressure");
    const id = this.nextRequestId++;
    const response = await new Promise<RpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new CodexFailure("codex_timeout"));
      }, this.options.requestTimeoutMs ?? 30_000);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.write({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
    if (response.error)
      throw new CodexRpcError(
        method,
        response.error.code,
        response.error.message,
      );
    return response;
  }

  private assertReady(): void {
    if (!this.initialized) throw new CodexFailure("codex_process_exited");
  }
  private failPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}

export type CodexAppServerPort = Pick<EventEmitter, "on"> &
  Partial<Pick<CodexAppServer, "generateCandidate" | "threadModel">> &
  Pick<
    CodexAppServer,
    | "start"
    | "startThread"
    | "listModels"
    | "matchesThreadWorkspace"
    | "startTurn"
    | "interruptTurn"
    | "stop"
    | "identity"
    | "stderrText"
    | "respondToServerRequest"
    | "rejectServerRequest"
  >;

export { safeEnvironment } from "./environment.js";
