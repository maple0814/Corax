import { sessionModels } from "./session-info.js";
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
export type AcpRuntime = "gemini" | "antigravity" | "grok-build";
export function matchesInitialize(
  value: JsonRecord,
  runtime: AcpRuntime,
  version?: string,
) {
  if (value.protocolVersion !== 1) return false;
  if (runtime === "grok-build") {
    const caps = value.agentCapabilities;
    return (
      version === "1.0.112" &&
      value.agentInfo === undefined &&
      record(caps) &&
      record(caps.sessionCapabilities) &&
      ["list", "resume", "close"].every((k) =>
        record((caps.sessionCapabilities as JsonRecord)[k]),
      )
    );
  }
  const info = value.agentInfo;
  return (
    record(info) &&
    info.name ===
      (runtime === "gemini" ? "gemini-cli" : "Antigravity ACP Server") &&
    typeof info.version === "string" &&
    (version === undefined || version === info.version) &&
    (runtime !== "antigravity" || version === "1.6.7")
  );
}
const failure = () => new Error("gemini_acp_unavailable");

export class AcpClient {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly child: ChildProcess;
  private closed = false;
  private sessionId?: string;
  private models?: ReturnType<typeof sessionModels>;
  get sessionModels() {
    return this.models;
  }
  private readonly requests = new Set<number | string>();
  private prompting = false;
  private generation = 0;
  private invalid = false;
  get alive() {
    return (
      !this.closed &&
      !this.invalid &&
      this.child.exitCode === null &&
      this.child.signalCode === null
    );
  }

  private constructor(
    child: ChildProcess,
    private readonly onUpdate: AcpUpdate,
    private readonly permission: PermissionRequest,
    private readonly runtime: AcpRuntime,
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
    child.stdin?.on("error", () => this.failPending());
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
      version?: string;
      runtime?: AcpRuntime;
      initializeOnly?: boolean;
      onInitialized?: () => void;
      modeId?: "default" | "autoEdit" | "yolo" | "plan";
    },
  ) {
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env,
      detached: process.platform !== "win32",
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    if (!child.pid || !child.stdin || !child.stdout) {
      child.kill();
      throw failure();
    }
    const runtime = options.runtime ?? "gemini";
    const client = new AcpClient(
      child,
      options.onUpdate,
      options.permission,
      runtime,
    );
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
        !matchesInitialize(
          initialized,
          options.runtime ?? "gemini",
          options.version,
        )
      )
        throw failure();
      options.onInitialized?.();
      if (options.initializeOnly) return client;
      if (runtime === "antigravity") {
        if (
          !options.env.GEMINI_API_KEY ||
          !Array.isArray(initialized.authMethods) ||
          initialized.authMethods.filter(
            (m) => record(m) && m.id === "gemini-api-key",
          ).length !== 1
        )
          throw failure();
        const authenticated = await client.request(
          "authenticate",
          { methodId: "gemini-api-key" },
          timeout,
        );
        if (Object.keys(authenticated).length) throw failure();
      }
      const session = await client.request(
        "session/new",
        { cwd: options.cwd, mcpServers: [] },
        timeout,
      );
      if (
        typeof session.sessionId !== "string" ||
        !session.sessionId ||
        session.sessionId.length > 128
      )
        throw failure();
      if (runtime !== "gemini") {
        client.models = sessionModels(session);
        if (!client.models || options.modeId || !client.alive) throw failure();
      }
      client.sessionId = session.sessionId;
      const { modeId } = options;
      if (modeId) {
        const modes = session.modes;
        if (
          !record(modes) ||
          !Array.isArray(modes.availableModes) ||
          !modes.availableModes.some((m) => record(m) && m.id === modeId)
        )
          throw failure();
        if (modes.currentModeId !== modeId) {
          if (modeId !== "plan" && modeId !== "default") throw failure();
          await client.request(
            "session/set_mode",
            { sessionId: session.sessionId, modeId },
            timeout,
          );
        }
      }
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
    if (!this.alive || !this.sessionId || this.prompting)
      return Promise.reject(failure());
    this.generation++;
    this.prompting = true;
    return this.request(
      "session/prompt",
      {
        sessionId: this.sessionId,
        prompt: [{ type: "text", text }],
      },
      timeoutMs,
    ).finally(() => {
      this.prompting = false;
    });
  }

  cancel() {
    if (this.closed || !this.sessionId) return;
    void this.notify("session/cancel", { sessionId: this.sessionId }).catch(
      () => this.failPending(),
    );
    this.failPending();
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.failPending();
    this.child.stdin?.end();
  }

  private request(method: string, params: JsonRecord, timeoutMs: number) {
    if (!this.alive) return Promise.reject(failure());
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
    if (
      value.method === undefined &&
      Number.isSafeInteger(value.id) &&
      this.pending.has(Number(value.id))
    ) {
      const pending = this.pending.get(Number(value.id))!;
      this.pending.delete(Number(value.id));
      if ("error" in value) pending.reject(failure());
      else if (record(value.result)) pending.resolve(value.result);
      else pending.reject(failure());
      return;
    }
    if (
      ((typeof value.id === "number" && Number.isSafeInteger(value.id)) ||
        (typeof value.id === "string" &&
          !!value.id &&
          value.id.length <= 128)) &&
      value.method === "session/request_permission" &&
      this.prompting &&
      !!this.sessionId &&
      record(value.params) &&
      value.params.sessionId === this.sessionId
    ) {
      if (this.requests.has(value.id) || this.requests.size >= 512)
        return this.failPending();
      this.requests.add(value.id);
      const generation = this.generation;
      try {
        const result = await this.permission(value.params);
        if (!this.prompting || !this.alive || generation !== this.generation)
          return;
        await this.send({
          jsonrpc: "2.0",
          id: value.id,
          result: { outcome: result },
        });
      } catch {
        if (!this.prompting || !this.alive || generation !== this.generation)
          return;
        await this.send({
          jsonrpc: "2.0",
          id: value.id,
          result: { outcome: { outcome: "cancelled" } },
        }).catch(() => this.failPending());
      }
      return;
    }
    // An ACP extension can announce commands while session/new is in flight.
    if (
      this.runtime !== "gemini" &&
      !this.prompting &&
      value.method === "session/update" &&
      value.id === undefined &&
      record(value.params) &&
      record(value.params.update) &&
      (value.params.update.sessionUpdate === "available_commands_update" ||
        value.params.update.sessionUpdate === "session_info_update")
    )
      return;
    if (value.method === "session/update" && record(value.params)) {
      if (!this.sessionId || value.params.sessionId !== this.sessionId)
        return this.failPending();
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
      if (!this.sessionId || value.params.sessionId !== this.sessionId)
        return this.failPending();
      try {
        this.onUpdate(value.params);
      } catch {
        this.failPending();
      }
      return;
    }
    // Grok sends its own skills-reload receipts on the ACP pipe. Client RPC
    // IDs are numeric. This notification cannot resolve an outstanding call.
    if (
      this.runtime === "grok-build" &&
      value.id === "skills-reload" &&
      value.method === undefined &&
      record(value.result) &&
      !("error" in value)
    )
      return;
    if (value.id !== undefined) this.failPending();
  }

  private failPending() {
    this.invalid = true;
    for (const pending of this.pending.values()) pending.reject(failure());
    this.pending.clear();
  }
}
