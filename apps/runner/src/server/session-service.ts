import { Assessments } from "../orchestration/assessment.js";
import { Extensions } from "../extensions/service.js";
import { Memories } from "../memory/service.js";
import { isMemoryCommand } from "@corax/protocol";
import { Execution } from "../orchestration/execution.js";
import { registry } from "../harness/registry.js";
import { Planner } from "../orchestration/planner.js";
import { randomUUID } from "node:crypto";
import { loadTurnContext } from "../context/workspace-context.js";
import { createContextSnapshot } from "../context/context-snapshot.js";
import {
  CodexRpcError,
  extractRecord,
  extractString,
  type CodexAppServerPort,
  type CodexNotification,
  type CodexServerRequest,
} from "../codex/app-server.js";
import { redactSensitiveText } from "../security/redaction.js";
import type { CoraxCommand, ModelOption } from "../protocol/envelope.js";
import { readGitBranch } from "../workspace/git-branch.js";
import { HistoryService } from "./history-service.js";
import {
  commandUnavailable,
  type RunnerStateReader,
} from "./runner-availability.js";
import { TurnService } from "./turn-service.js";
import type { Session, SessionEventSink } from "./session-state.js";
import { ApprovalService } from "./approval-service.js";
import type { PersistenceStore } from "../persistence/store-port.js";

function resultError(
  code: string,
  message: string,
): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message } };
}

export class SessionService {
  private readonly sessions = new Map<string, Session>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly history: HistoryService;
  private readonly extensions: Extensions;
  private readonly memories: Memories;
  private readonly planner: Planner;
  private readonly execution: Execution;
  private readonly assessments: Assessments;
  private readonly turns: TurnService;
  private readonly approvals: ApprovalService;
  private creating = false;
  private draining = false;
  private catalog?: Promise<ModelOption[]>;
  private models: ModelOption[] = [];
  private defaultModel() {
    return (
      this.codex.threadModel ??
      (this.models.find((m) => m.isDefault) ?? this.models[0])?.id ??
      ""
    );
  }
  private knownExecutor(selected?: string) {
    if (!selected) return true;
    return selected === "api:deepseek"
      ? !!process.env.DEEPSEEK_API_KEY?.trim()
      : selected === this.codex.threadModel ||
          this.models.some((m) => m.id === selected);
  }
  private memoryModel(executor?: string) {
    return executor === "api:deepseek"
      ? "api:deepseek-v4-pro"
      : `codex:${executor ?? this.defaultModel()}`;
  }

  private async listModels() {
    try {
      this.catalog ??= this.codex.listModels();
      this.models = await this.catalog;
      if (this.models.length)
        return {
          ok: true,
          models: this.models,
          apiEnabled: !!process.env.DEEPSEEK_API_KEY?.trim(),
        };
    } catch {
      // The catalog is optional. Do not expose provider diagnostics to the UI.
    }
    this.catalog = undefined;
    return resultError("models_unavailable", "Model catalog unavailable");
  }

  async drain(timeoutMs: number): Promise<void> {
    this.draining = true;
    await this.assessments.stop();
    await this.extensions.drain();
    await this.execution.stop();
    const deadline = Date.now() + timeoutMs;
    const attempted = new Set<string>();
    let interruptFailed = false;
    while (Date.now() < deadline) {
      const active = [...this.sessions.values()].filter(
        (session) =>
          session.activeTurnId ||
          session.status === "starting" ||
          session.status === "start_unknown",
      );
      if (!active.length && !this.creating) return;
      for (const session of active) {
        if (
          session.activeTurnId &&
          (session.status === "running" ||
            session.status === "interrupt_requested") &&
          !attempted.has(session.activeTurnId)
        ) {
          attempted.add(session.activeTurnId);
          const approvalCancelled = this.approvals.cancelPendingForTurn(
            session,
            session.activeTurnId,
          );
          if (approvalCancelled !== "cancelled") {
            void this.turns.interrupt(session).catch(() => {
              interruptFailed = true;
            });
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
      if (interruptFailed) throw new Error("runner_drain_failed");
    }
  }

  dispose(): void {
    this.draining = true;
    for (const session of this.sessions.values()) this.turns.release(session);
    void this.assessments.stop();
    this.extensions.close();
    this.memories.close();
    this.approvals.dispose();
  }

  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly workspace: string,
    private readonly emit: SessionEventSink,
    private readonly state: RunnerStateReader,
    private readonly store?: PersistenceStore,
  ) {
    this.extensions = new Extensions(store?.path);
    this.memories = new Memories(store, workspace);
    this.history = new HistoryService(workspace, this.sessions, codex, store);
    const bindings = (selected?: string) =>
      registry(workspace, codex, selected ?? this.defaultModel()).filter(
        (b) =>
          b.profile.id === "checksum" ||
          (b.profile.id ===
            (selected === "api:deepseek" ? "deepseek" : "codex") &&
            this.knownExecutor(selected)),
      );
    this.assessments = new Assessments(codex, emit);
    this.execution = new Execution(
      store,
      emit,
      bindings,
      (session, view, graph) => this.assessments.review(session, view, graph),
    );
    this.planner = new Planner(workspace, store, emit, (id) =>
      bindings(id).map((b) => b.profile),
    );
    this.turns = new TurnService(codex, this.planner.publish, state);
    this.approvals = new ApprovalService(codex, emit, { store });
  }

  async execute(command: CoraxCommand): Promise<Record<string, unknown>> {
    const unavailable = commandUnavailable(this.state(), command.type);
    if (unavailable) return unavailable;
    if (command.type === "report.export") {
      try {
        if (this.store?.exportReport)
          return {
            ok: true,
            reportName: this.store.exportReport(
              command.sessionId,
              command.runId,
            ),
          };
      } catch {
        /* no raw file paths */
      }
      return resultError("report_failed", "Report unavailable");
    }
    if (command.type === "extension.manage")
      return { ok: true, extension: await this.extensions.manage(command) };
    if (isMemoryCommand(command)) {
      if (!this.knownExecutor(command.executor))
        return resultError("model_not_available", "Unknown executor");
      return this.memories.command(
        command,
        this.memoryModel(command.executor),
        command.sessionId,
      );
    }
    if (command.type === "history.backup") {
      try {
        if (this.store?.backup)
          return { ok: true, backupName: this.store.backup() };
      } catch {
        /* Only a stable error crosses the local bridge. */
      }
      return resultError("backup_failed", "History backup failed");
    }
    if (command.type === "workspace.status")
      return { ok: true, gitBranch: await readGitBranch(this.workspace) };
    if (command.type === "models.list") return this.listModels();
    if (
      command.type === "session.list" ||
      command.type === "session.open" ||
      command.type === "session.replay"
    )
      return this.history.execute(command);
    if (command.type === "session.create") {
      if (this.sessions.size >= 32)
        return resultError(
          "session_limit",
          "Close a session before creating another",
        );
      if (this.creating)
        return resultError("session_creating", "A session is being created");
      this.creating = true;
      try {
        return await this.create();
      } finally {
        this.creating = false;
      }
    }

    return await this.serialize(command.sessionId, async () => {
      const blocked = commandUnavailable(this.state(), command.type);
      if (blocked) return blocked;
      const session = this.sessions.get(command.sessionId);
      if (!session)
        return resultError("session_not_found", "Corax session not found");
      if (command.type === "run.start" || command.type === "run.cancel")
        return this.execution.command(session, command);
      if (this.execution.busy(session.id) && command.type !== "session.status")
        return resultError("run_active", "Run is active");
      if (command.type === "plan.review")
        return this.planner.review(session, command);
      if (command.type === "turn.send") {
        if (/^\/plan\s/.test(command.text.trim()) && !this.models.length)
          await this.listModels();
        const { selection, executor } = command;
        if (!this.knownExecutor(executor))
          return resultError("model_not_available", "Unknown executor");
        if (selection) {
          const model = this.models.find((item) => item.id === selection.id);
          if (
            !model ||
            (selection.effort === undefined
              ? model.efforts.length > 0
              : !model.efforts.includes(selection.effort))
          )
            return resultError(
              "model_not_available",
              "Unsupported model or reasoning level",
            );
        }
        let skill;
        try {
          skill = await this.extensions.context(session.id, command.text);
        } catch {
          return resultError("skill_unavailable", "Skill unavailable");
        }
        const context = await loadTurnContext(
          session,
          command.text,
          this.store,
          this.memories.context(
            session.id,
            this.memoryModel(
              /^\/plan\s/.test(command.text.trim()) ? executor : selection?.id,
            ),
          ),
          skill,
        );
        const stopped = commandUnavailable(this.state(), command.type);
        if (stopped) return stopped;
        if (
          session.activeTurnId ||
          session.status === "starting" ||
          session.status === "start_unknown"
        )
          return this.turns.start(
            session,
            command.messageId ?? randomUUID(),
            context,
            selection,
          );
        this.planner.release(session.id);
        const prepared = this.planner.prepare(
          session,
          context,
          selection?.id ?? this.codex.threadModel,
          executor,
        );
        const result = await this.turns.start(
          session,
          command.messageId ?? randomUUID(),
          prepared,
          selection,
        );
        if (
          !result.ok &&
          !session.activeTurnId &&
          String(session.status) !== "start_unknown"
        )
          this.planner.release(session.id);
        return result;
      }
      if (command.type === "approval.respond")
        return this.approvals.respond(
          session,
          command.approvalId,
          command.decision,
        );
      if (command.type === "turn.interrupt") {
        const cancellation =
          session.activeTurnId &&
          this.approvals.cancelPendingForTurn(session, session.activeTurnId);
        if (cancellation === "failed")
          return resultError(
            "interrupt_failed",
            "Approval cancellation failed",
          );
        if (cancellation === "cancelled")
          return {
            ok: true,
            sessionId: session.id,
            turnId: session.activeTurnId,
          };
        return this.turns.interrupt(session);
      }
      if (command.type === "session.status") {
        return {
          ok: true,
          sessionId: session.id,
          threadId: session.threadId,
          status: session.status,
          workspace: session.workspace,
        };
      }
      if (session.status === "start_unknown" || session.status === "starting") {
        return resultError(
          "turn_state_unknown",
          "Codex turn state is not confirmed; the session cannot be closed safely",
        );
      }
      if (session.activeTurnId) {
        return resultError(
          "turn_active",
          "A running turn must reach a terminal state before the session can close",
        );
      }
      await this.assessments.stop(session.id);
      await this.extensions.disconnect(session.id);
      session.status = "closed";
      this.turns.release(session);
      this.approvals.clearForSession(session.id);
      this.emit("session.status", session, { status: "closed" });
      this.sessions.delete(session.id);
      return { ok: true, sessionId: session.id };
    });
  }

  handleNotification(notification: CodexNotification): void {
    const { params } = notification;
    // Reject conflicting aliases before settling approvals or changing the active turn.
    for (const key of ["thread", "turn", "item"]) {
      const flat = params[`${key}Id`];
      const nested = extractRecord(params, key)?.id;
      if (flat !== undefined && nested !== undefined && flat !== nested) return;
    }
    const threadId =
      extractString(notification.params, ["threadId"]) ??
      extractString(extractRecord(notification.params, "thread"), ["id"]);
    const session = [...this.sessions.values()].find(
      (candidate) => candidate.threadId === threadId,
    );
    if (session) {
      let notificationTurnId: string | undefined;
      if (notification.method === "turn/completed") {
        const turn = extractRecord(notification.params, "turn");
        notificationTurnId =
          extractString(notification.params, ["turnId"]) ??
          extractString(turn, ["id"]);
        if (notificationTurnId)
          this.approvals.settleTurn(session.id, notificationTurnId);
      }
      this.turns.handleNotification(session, notification);
    }
  }

  handleServerRequest(request: CodexServerRequest): void {
    const threadId = extractString(request.params, ["threadId"]);
    const session = [...this.sessions.values()].find(
      (candidate) => candidate.threadId === threadId,
    );
    if (session && this.planner.active(session.id)) {
      this.codex.rejectServerRequest(request.id);
      return;
    }
    this.approvals.handleRequest(session, request);
  }

  handleDiagnostic(diagnostic: Record<string, unknown>): void {
    for (const session of this.sessions.values())
      this.emit("runner.error", session, {
        code: "codex_protocol_error",
        diagnostic,
      });
  }

  handleExit(exit: Record<string, unknown>, stderrPresent: boolean): void {
    void this.execution.stop();
    for (const session of this.sessions.values()) this.turns.release(session);
    this.approvals.clearAll();
    if (this.draining) return;
    const exitDetails = {
      exitCode: typeof exit.code === "number" ? exit.code : null,
      signal: typeof exit.signal === "string" ? exit.signal : null,
    };
    for (const session of this.sessions.values()) {
      if (session.status === "closed") continue;
      const failedTurnId = session.activeTurnId;
      session.status = "failed";
      session.activeTurnId = undefined;
      if (failedTurnId)
        this.emit(
          "turn.failed",
          session,
          { code: "codex_process_exited", ...exitDetails },
          { turnId: failedTurnId },
        );
      else this.emit("session.status", session, { status: "failed" });
      this.emit("runner.exited", session, {
        code: "codex_process_exited",
        ...exitDetails,
        stderr: stderrPresent ? "present_redacted" : "empty",
      });
    }
  }

  private async create(): Promise<Record<string, unknown>> {
    try {
      const thread = await this.codex.startThread(this.workspace);
      const unavailable = commandUnavailable(this.state(), "session.create");
      if (unavailable) return unavailable;
      const sessionId = randomUUID();
      const session: Session = {
        id: sessionId,
        threadId: thread.id,
        workspace: this.workspace,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        contextSnapshot: createContextSnapshot({
          workspace: this.workspace,
          sessionId,
          threadId: thread.id,
        }),
        status: "idle",
      };
      this.persistSession(session);
      this.emit("session.started", session, {
        workspace: session.workspace,
        contextSnapshot: session.contextSnapshot,
      });
      this.sessions.set(session.id, session);
      return { ok: true, sessionId: session.id, threadId: session.threadId };
    } catch (error) {
      const unavailable = commandUnavailable(this.state(), "session.create");
      if (unavailable) return unavailable;
      const code =
        error instanceof CodexRpcError
          ? error.code === "codex_auth_required"
            ? error.code
            : "session_rejected"
          : "session_create_uncertain";
      const message = redactSensitiveText(
        error instanceof Error ? error.message : "Codex thread creation failed",
        2_000,
      );
      return resultError(code, message);
    }
  }

  private persistSession(session: Session): void {
    if (!this.store) return;
    const now = new Date().toISOString();
    session.updatedAt = now;
    this.store.saveSession({
      id: session.id,
      threadId: session.threadId,
      workspace: session.workspace,
      status: session.status,
      createdAt: session.createdAt ?? now,
      updatedAt: now,
      contextSnapshot: session.contextSnapshot,
      activeTurnId: session.activeTurnId,
      lastTerminalTurnId: session.lastTerminalTurnId,
    });
  }

  private async serialize<T>(
    sessionId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const previous = this.queues.get(sessionId) ?? Promise.resolve();
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => gate);
    this.queues.set(sessionId, tail);
    await previous.catch(() => undefined);
    try {
      return await operation();
    } finally {
      release();
      if (this.queues.get(sessionId) === tail) this.queues.delete(sessionId);
    }
  }
}
