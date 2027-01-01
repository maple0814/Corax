import { relayFlags } from "./relay-flags.js";
import { codexTurnPermission, writablePermission } from "./turn-permission.js";
import { CodexAccount } from "./account.js";
import {
  additionalContext,
  supportsAdditionalContext,
} from "./additional-context.js";
import {
  referencePrompt,
  type ContextReferences,
} from "../context/turn-input.js";
import { candidate } from "./candidate.js";
import { matchesRootTurn } from "./child-lineage.js";
import { analysisToolSpec } from "./analysis-proposal.js";
import { dataDomain } from "./profile.js";
import { matchesWorkspace } from "./thread-scope.js";
import {
  NativeFailure,
  NativeHistory,
  nativePolicy,
  type NativePort,
} from "./native-history.js";
import { ThreadOwnership } from "./thread-ownership.js";
import { readRpcLines } from "./rpc-lines.js";
import { hasNativeModes, NativeModes } from "./native-mode.js";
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
  method: string;
  resolve: (result: RpcResponse) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};
type Started = { id: string; raw: Record<string, unknown> };

// Public in-process observation. Parameters and responses never cross this event.
export type CodexRequestMethod = { version: 1; method: string };

export class CodexAppServer extends EventEmitter {
  private readonly ownership = new ThreadOwnership();
  private readonly analysisThreads = new Set<string>();
  private readonly modes = new NativeModes();
  private readonly elevated = new Set<string>();
  private modesAvailable = false;
  get nativePlan() {
    return this.initialized && this.modesAvailable;
  }
  get nativeCompact() {
    return this.initialized && this.modesAvailable;
  }
  private child?: ChildProcessWithoutNullStreams;
  threadModel(threadId: string) {
    return this.ownership.threadModel(threadId);
  }
  threadEffort(threadId: string) {
    return this.ownership.threadEffort(threadId);
  }
  private spawned?: AppServerIdentity;
  private launchDomain?: string;
  private group: Member[] = [];
  private nextRequestId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly serverRequests = new Map<string, CodexServerRequest>();
  private hasStderr = false;
  private initialized = false;
  private stopPromise?: Promise<boolean>;

  readonly account = new CodexAccount(
    async (method, params) =>
      (await this.request(method, params, 8_000)).result,
    () =>
      this.initialized &&
      !this.stopPromise &&
      this.options.env.CORAX_MODE === "desktop" &&
      this.spawned?.version === "0.177.4" &&
      this.providerInstanceId !== "codex:unknown",
  );

  constructor(
    private readonly options: {
      cwd: string;
      env: NodeJS.ProcessEnv;
      executable?: string;
      requestTimeoutMs?: number;
      relay?: Parameters<typeof relayFlags>[0];
      nativeHistory?: boolean;
      temporaryAnalysisTool?: true;
      unassociated?: boolean;
    },
  ) {
    super();
  }

  get identity(): AppServerIdentity | undefined {
    return this.spawned;
  }
  get analysisTool() {
    return (
      this.initialized &&
      this.options.temporaryAnalysisTool === true &&
      !this.options.nativeHistory &&
      process.platform === "darwin" &&
      this.spawned?.version === "0.177.4" &&
      this.providerInstanceId !== "codex:unknown"
    );
  }
  hasAnalysisTool(threadId: string) {
    return this.analysisThreads.has(threadId) && this.analysisTool;
  }
  protected resolveDomain() {
    return dataDomain(this.options.env);
  }
  get providerInstanceId() {
    const current = this.resolveDomain();
    return this.launchDomain === undefined || this.launchDomain === current
      ? current
      : "codex:unknown";
  }
  get history(): NativePort | undefined {
    if (
      !this.options.nativeHistory ||
      !this.initialized ||
      this.spawned?.version !== "0.177.4"
    )
      return;
    const owner = this.providerInstanceId;
    if (owner === "codex:unknown") return;
    const check = () => {
      if (owner !== this.providerInstanceId || !this.initialized)
        throw new NativeFailure("binding_changed");
    };
    return new NativeHistory(
      this.spawned.cwd,
      async (method, params) => {
        check();
        const response = await this.request(method, params);
        check();
        return response;
      },
      (id, previous, model, effort, afterPlan) => {
        this.ownership.resume(id, previous, model, effort);
        if (afterPlan) this.modes.afterPlan(id);
      },
    );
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
      this.launchDomain = this.resolveDomain();
      const child = spawn(
        executable,
        [
          ...(this.options.relay ? relayFlags(this.options.relay) : []),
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
        ...(process.platform === "darwin" || this.options.relay?.permissions
          ? { capabilities: { experimentalApi: true } }
          : {}),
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
      if (process.platform === "darwin" && version === "0.177.4") {
        const reply = await this.request(
          "collaborationMode/list",
          {},
          1500,
        ).catch((error) => {
          if (
            error instanceof CodexRpcError ||
            (error instanceof CodexFailure && error.code === "codex_timeout")
          )
            return;
          throw error;
        });
        this.modesAvailable = hasNativeModes(reply?.result?.data);
      }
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

  async startThread(
    cwd: string,
    temporary?: boolean,
    threadSource?: "user",
  ): Promise<Started> {
    this.assertReady();
    if (realpathSync(cwd) !== this.spawned?.cwd)
      throw new CodexFailure("codex_protocol_error");
    const register = this.analysisTool;
    const thread = await this.startEntity("thread", {
      cwd: this.spawned.cwd,
      ephemeral:
        temporary === true || (threadSource !== "user" && !this.history),
      ...(threadSource ? { threadSource } : {}),
      ...nativePolicy,
      ...(this.options.relay
        ? {
            model: this.options.relay.model,
            modelProvider: this.options.relay.provider,
            config: {
              mcp_servers: Object.fromEntries(
                (this.options.relay.disabledMcp ?? []).map((name) => [
                  name,
                  { enabled: false },
                ]),
              ),
              web_search: "disabled",
              project_doc_max_bytes: 0,
            },
          }
        : {}),
      ...(this.options.unassociated
        ? { config: { project_doc_max_bytes: 0 } }
        : {}),
      ...(register
        ? {
            dynamicTools: [analysisToolSpec()],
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
          }
        : {}),
    });
    if (register) this.analysisThreads.add(thread.id);
    return thread;
  }

  async generateCandidate(
    prompt: string,
    model: string,
    signal: AbortSignal,
    bound?: Parameters<typeof candidate>[5],
  ) {
    this.assertReady();
    return this.ownership.generate(
      this,
      (method, params, timeout) => this.request(method, params, timeout),
      this.spawned!.cwd,
      prompt,
      model,
      signal,
      bound,
    );
  }
  async generateInThread(
    threadId: string,
    prompt: string,
    model: string,
    signal: AbortSignal,
    bound?: Parameters<typeof candidate>[5],
  ) {
    this.assertReady();
    if (this.spawned?.version !== "0.177.4") throw new Error("executor_policy");
    this.ownership.assertMain(threadId);
    return candidate(this, threadId, model, prompt, signal, bound);
  }
  async matchesThreadWorkspace(
    threadId: string,
    workspace: string,
  ): Promise<boolean> {
    this.assertReady();
    const { result } = await this.request("thread/list", {
      includedThreadIds: [threadId],
      sourceKinds: ["appServer"],
      currentAccountOnly: true,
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
    return record?.id === threadId && matchesWorkspace(record.cwd, workspace);
  }

  async listModels(): Promise<ModelOption[]> {
    this.assertReady();
    const response = await this.request("model/list", {});
    return decodeModels(
      response.result?.data ?? response.result?.models,
      this.spawned?.version === "0.177.4",
    );
  }

  async startCompact(threadId: string): Promise<void> {
    this.assertReady();
    if (
      process.platform !== "darwin" ||
      this.spawned?.version !== "0.177.4" ||
      !this.nativeCompact ||
      this.elevated.has(threadId)
    )
      throw new NativeFailure("capability_unavailable");
    this.ownership.assertMain(threadId);
    this.ownership.beforeTurn(threadId);
    const { result } = await this.request(
      "thread/compact/start",
      { threadId },
      5000,
    );
    if (!result || Object.keys(result).length !== 0)
      throw new CodexFailure("codex_protocol_error");
  }

  acceptCompact(threadId: string, turnId: string) {
    this.ownership.assertMain(threadId);
    this.ownership.acceptTurn(threadId, turnId);
  }

  async steerRelayWorker(threadId: string, turn: string, text: string) {
    this.assertReady();
    if (
      process.platform !== "win32" ||
      this.options.relay?.permissions !== false ||
      this.spawned?.version !== "0.180.0" ||
      !this.ownership.activeMain(threadId, turn)
    )
      return "refused" as const;
    return this.sendSteer(threadId, turn, text);
  }
  async steerMain(threadId: string, turn: string, text: string) {
    this.assertReady();
    if (
      this.spawned?.version !== "0.177.4" ||
      !this.ownership.activeMain(threadId, turn)
    )
      return "refused" as const;
    return this.sendSteer(threadId, turn, text);
  }
  private async sendSteer(threadId: string, turn: string, text: string) {
    try {
      const { result } = await this.request(
        "turn/steer",
        { threadId, expectedTurnId: turn, input: [{ type: "text", text }] },
        5000,
      );
      return result?.turnId === turn && Object.keys(result).length === 1
        ? ("accepted" as const)
        : ("unknown" as const);
    } catch (error) {
      if (
        this.options.relay?.permissions === false &&
        error instanceof CodexRpcError
      )
        return "refused" as const;
      return "unknown" as const;
    }
  }
  async startTurn(
    threadId: string,
    text: string,
    selection?: ModelSelection,
    mode?: "plan",
    references?: ContextReferences,
    permission?: import("@corax/protocol").TurnPermission,
    images?: string[],
  ): Promise<Started> {
    this.assertReady();
    // Arm before stdio. A rejected or lost reply is not proof of a reset.
    const effective =
      permission ?? (this.elevated.has(threadId) ? "read-only" : undefined);
    if (effective !== undefined) {
      this.ownership.assertMain(threadId);
      if (mode && effective !== "read-only")
        throw new NativeFailure("capability_unavailable");
    }
    const access =
      effective === undefined
        ? undefined
        : codexTurnPermission(
            effective,
            this.spawned?.version,
            this.options.relay?.permissions,
          );
    if (selection?.serviceTier && this.spawned?.version !== "0.177.4")
      throw new NativeFailure("capability_unavailable");
    this.ownership.beforeTurn(threadId);
    const operation = this.modes.prepare(
      this.ownership,
      this.nativePlan,
      threadId,
      selection,
      mode,
    );
    const separateContext = supportsAdditionalContext(this.spawned?.version);
    if (writablePermission(effective)) this.elevated.add(threadId);
    const turn = await this.startEntity("turn", {
      ...access,
      threadId,
      input: [
        {
          type: "text",
          text: separateContext
            ? text
            : referencePrompt(text, references ?? {}),
        },
        ...(images ?? []).map((url) => ({ type: "image", url })),
      ],
      ...(separateContext
        ? { additionalContext: additionalContext(references ?? {}) }
        : {}),
      ...(operation
        ? { collaborationMode: operation.collaborationMode }
        : { model: selection?.id, effort: selection?.effort }),
      ...(selection?.serviceTier
        ? { serviceTierForTurn: selection.serviceTier }
        : {}),
    });
    this.ownership.acceptTurn(
      threadId,
      turn.id,
      selection?.id,
      selection?.effort,
    );
    if (!writablePermission(effective)) this.elevated.delete(threadId);
    operation?.accepted();
    return turn;
  }

  private async startEntity(
    kind: "thread" | "turn",
    params: Record<string, unknown>,
  ): Promise<Started> {
    const response =
      kind === "thread"
        ? await this.ownership.start(
            (method, input) => this.request(method, input),
            params,
            this.spawned!.cwd,
          )
        : await this.request("turn/start", params);
    const raw = extractRecord(response.result, kind);
    if (
      !raw ||
      (kind === "turn" &&
        ((raw.threadId !== undefined && raw.threadId !== params.threadId) ||
          (response.result?.threadId !== undefined &&
            response.result.threadId !== params.threadId))) ||
      typeof raw.id !== "string" ||
      !raw.id.trim() ||
      raw.id.length > 128 ||
      (kind === "turn" && !matchesRootTurn(raw, raw.id))
    )
      throw new CodexFailure("codex_protocol_error");
    return { id: raw.id, raw };
  }

  async interruptTurn(threadId: string, turnId: string): Promise<void> {
    this.assertReady();
    await this.request("turn/interrupt", { threadId, turnId });
  }

  forgetServerRequest(id: number | string): void {
    this.serverRequests.delete(serverRequestKey(id));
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
    readRpcLines(
      child.stdout,
      (line) => this.handleLine(line),
      () => this.protocolFailure(),
    );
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
      this.account.close();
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

  private handleLine(line: string): "turn/start" | void {
    const frame = decodeRpc(line);
    if (!frame) return this.protocolFailure();
    if (frame.kind === "notification") {
      if (frame.value.method.startsWith("account/")) {
        if (frame.value.method === "account/login/completed")
          this.account.complete(frame.value.params);
        return;
      }
      if (!this.ownership.restoredStart(frame.value))
        this.emit("notification", frame.value);
      return;
    }
    if (frame.kind === "request") {
      try {
        const key = serverRequestKey(frame.value.id);
        if (this.serverRequests.has(key)) {
          try {
            this.rejectServerRequest(
              frame.value.id,
              -32600,
              "Duplicate server request",
            );
          } finally {
            // Ownership is ambiguous even if the error frame could not be written.
            this.emit("requestConflict", frame.value.id);
          }
          return;
        }
        if (this.serverRequests.size >= 64) {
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
    if (pending.method === "turn/start") return "turn/start";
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
    timeoutMs = this.options.requestTimeoutMs ?? 30_000,
  ): Promise<RpcResponse> {
    if (this.pending.size >= 32) throw new CodexFailure("codex_backpressure");
    const id = this.nextRequestId++;
    const response = await new Promise<RpcResponse>((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.pending.delete(id);
          reject(new CodexFailure("codex_timeout"));
        },
        Math.min(this.options.requestTimeoutMs ?? timeoutMs, timeoutMs),
      );
      this.pending.set(id, { method, resolve, reject, timer });
      try {
        this.emit("requestMethod", {
          version: 1,
          method,
        } satisfies CodexRequestMethod);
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
  Partial<
    Pick<
      CodexAppServer,
      | "account"
      | "steerMain"
      | "generateCandidate"
      | "forgetServerRequest"
      | "nativePlan"
      | "nativeCompact"
      | "hasAnalysisTool"
      | "startCompact"
      | "acceptCompact"
      | "threadModel"
      | "threadEffort"
      | "providerInstanceId"
      | "history"
      | "generateInThread"
    >
  > &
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
