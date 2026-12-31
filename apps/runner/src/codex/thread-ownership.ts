import { isNativeId, verifyPolicy } from "./native-history.js";
import { standaloneThread } from "./thread-scope.js";
import { isReasoningLevel, type ReasoningLevel } from "@corax/protocol";
import {
  CodexFailure,
  CodexRpcError,
  extractRecord,
  type RpcResponse,
} from "./rpc.js";
import { candidate } from "./candidate.js";
import { isNativeModel } from "./models.js";
import type { CodexAppServer } from "./app-server.js";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";

type Request = (
  method: string,
  params: Record<string, unknown>,
  timeout?: number,
) => Promise<RpcResponse>;

// A thread/start reply is not proof that this request owns a particular ID.
// Retain completed IDs for the life of the process to reject stale start replies.
export class ThreadOwnership {
  private readonly roles = new Map<string, "main" | "worker">();
  private readonly models = new Map<string, string>();
  private readonly efforts = new Map<string, ReasoningLevel>();
  threadEffort(id: string) {
    return this.efforts.get(id);
  }
  threadModel(id: string) {
    return this.models.get(id);
  }
  private setModel(id: string, model: unknown) {
    if (isNativeModel(model)) this.models.set(id, model);
    else this.models.delete(id);
  }
  private readonly turns = new Map<string, "restored" | "started">();
  private readonly unsent = new Set<string>();
  private key(thread: string, turn: string) {
    return thread + "\0" + turn;
  }
  beforeTurn(id: string) {
    if (this.roles.get(id) !== "main" && !this.unsent.delete(id))
      throw new CodexFailure("codex_protocol_error");
    if (this.turns.size >= 65536) throw new CodexFailure("codex_backpressure");
  }
  acceptTurn(
    thread: string,
    turn: string,
    selection?: string,
    effort?: ReasoningLevel,
  ) {
    const key = this.key(thread, turn);
    if (!isNativeId(turn) || this.turns.has(key))
      throw new CodexFailure("codex_protocol_error");
    if (this.turns.size >= 65536) throw new CodexFailure("codex_backpressure");
    this.turns.set(key, "started");
    if (selection !== undefined && this.roles.get(thread) === "main") {
      if (effort) this.efforts.set(thread, effort);
      else if (selection !== this.threadModel(thread))
        this.efforts.delete(thread);
      this.setModel(thread, selection);
    }
  }
  private checkCapacity() {
    if (this.roles.size >= 8192) throw new CodexFailure("codex_backpressure");
  }
  resume(
    id: string,
    previous: readonly string[] = [],
    model?: unknown,
    effort?: unknown,
  ) {
    if (!isNativeId(id) || this.roles.get(id) === "worker")
      throw new CodexFailure("codex_protocol_error");
    if (!this.roles.has(id)) this.checkCapacity();
    for (const turn of previous) {
      if (!this.turns.has(this.key(id, turn))) this.acceptTurn(id, turn);
      this.turns.set(this.key(id, turn), "restored");
    }
    this.roles.set(id, "main");
    this.setModel(id, model);
    if (isReasoningLevel(effort)) this.efforts.set(id, effort);
    else this.efforts.delete(id);
  }
  restoredStart({ method, params }: import("./rpc.js").CodexNotification) {
    if (method !== "turn/started") return false;
    const thread = params.threadId ?? extractRecord(params, "thread")?.id;
    const turn = params.turnId ?? extractRecord(params, "turn")?.id;
    return (
      isNativeId(thread) &&
      isNativeId(turn) &&
      this.turns.get(this.key(thread, turn)) === "restored"
    );
  }
  activeMain(thread: string, turn: string) {
    return (
      this.roles.get(thread) === "main" &&
      this.turns.get(this.key(thread, turn)) === "started"
    );
  }
  assertMain(id: string) {
    if (this.roles.get(id) !== "main") throw new Error("executor_thread");
  }
  private fresh(
    result: RpcResponse["result"],
    cwd: string,
    ephemeral: boolean,
  ) {
    const t = extractRecord(result, "thread");
    if (
      !t ||
      !isNativeId(t.id) ||
      (result?.threadId !== undefined && result.threadId !== t.id) ||
      this.roles.has(t.id) ||
      t.cwd !== cwd ||
      t.ephemeral !== ephemeral ||
      !standaloneThread(t) ||
      !Array.isArray(t.turns) ||
      t.turns.length !== 0
    )
      return;
    return t.id;
  }
  async start(request: Request, params: Record<string, unknown>, cwd: string) {
    this.checkCapacity();
    const response = await request("thread/start", params);
    verifyPolicy(response.result, cwd);
    const id = this.fresh(response.result, cwd, params.ephemeral === true);
    if (!id) throw new CodexFailure("codex_protocol_error");
    this.checkCapacity();
    this.roles.set(id, "main");
    this.setModel(id, response.result?.model);
    if (isReasoningLevel(response.result?.reasoningEffort))
      this.efforts.set(id, response.result.reasoningEffort);
    return response;
  }
  async generate(
    server: CodexAppServer,
    request: Request,
    workspace: string,
    prompt: string,
    model: string,
    signal: AbortSignal,
    bound?: Parameters<typeof candidate>[5],
  ) {
    signal.throwIfAborted();
    if (server.identity?.version !== "0.177.4")
      throw new Error("executor_policy");
    this.checkCapacity();
    const cwd = realpathSync(tmpdir());
    if (cwd === workspace) throw new Error("executor_cwd");
    const { result } = await request("thread/start", {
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
    const id = this.fresh(result, cwd, true);
    if (!id) throw new Error("executor_thread");
    if (
      result?.model !== model ||
      result.approvalPolicy !== "never" ||
      extractRecord(result, "sandbox")?.type !== "readOnly" ||
      result.cwd !== cwd
    )
      throw new Error("executor_policy");
    this.checkCapacity();
    this.roles.set(id, "worker");
    try {
      signal.throwIfAborted();
      this.unsent.add(id);
      const domain = server.providerInstanceId;
      const steer =
        process.platform === "darwin" && /^codex:[a-f0-9]{32}$/.test(domain)
          ? async (turn: string, text: string) => {
              if (
                signal.aborted ||
                server.providerInstanceId !== domain ||
                server.identity?.version !== "0.177.4" ||
                this.roles.get(id) !== "worker" ||
                this.turns.get(this.key(id, turn)) !== "started"
              )
                return "refused" as const;
              try {
                const { result } = await request(
                  "turn/steer",
                  {
                    threadId: id,
                    expectedTurnId: turn,
                    input: [{ type: "text", text }],
                  },
                  5000,
                );
                return result?.turnId === turn &&
                  Object.keys(result).length === 1
                  ? ("accepted" as const)
                  : ("unknown" as const);
              } catch (error) {
                return error instanceof CodexRpcError
                  ? ("refused" as const)
                  : ("unknown" as const);
              }
            }
          : undefined;
      return await candidate(server, id, model, prompt, signal, bound, steer);
    } finally {
      this.unsent.delete(id);
      await request("thread/unsubscribe", { threadId: id }).catch(() => {});
    }
  }
}
