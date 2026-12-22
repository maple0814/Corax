import { randomUUID } from "node:crypto";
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
import { TurnService } from "./turn-service.js";
import type { Session, SessionEventSink } from "./session-state.js";
import { ApprovalService } from "./approval-service.js";

function resultError(
  code: string,
  message: string,
): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message } };
}

export class SessionService {
  private readonly sessions = new Map<string, Session>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly turns: TurnService;
  private readonly approvals: ApprovalService;
  private creating = false;
  private draining = false;
  private catalog?: Promise<ModelOption[]>;
  private models: ModelOption[] = [];

  private async listModels() {
    try {
      this.catalog ??= this.codex.listModels();
      this.models = await this.catalog;
      if (this.models.length) return { ok: true, models: this.models };
    } catch {
      // The catalog is optional. Do not expose provider diagnostics to the UI.
    }
    this.catalog = undefined;
    return resultError("models_unavailable", "Model catalog unavailable");
  }

  async drain(timeoutMs: number): Promise<void> {
    this.draining = true;
    const deadline = Date.now() + timeoutMs;
    const attempted = new Set<string>();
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
          if (!approvalCancelled) void this.turns.interrupt(session);
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly workspace: string,
    private readonly emit: SessionEventSink,
  ) {
    this.turns = new TurnService(codex, emit);
    this.approvals = new ApprovalService(codex, emit);
  }

  async execute(command: CoraxCommand): Promise<Record<string, unknown>> {
    if (this.draining)
      return resultError("runner_draining", "Runner is closing");
    if (command.type === "workspace.status")
      return { ok: true, gitBranch: await readGitBranch(this.workspace) };
    if (command.type === "models.list") return this.listModels();
    if (command.type === "session.create") {
      if (this.creating || this.sessions.size)
        return resultError("session_active", "A session already exists");
      this.creating = true;
      try {
        return await this.create();
      } finally {
        this.creating = false;
      }
    }

    return await this.serialize(command.sessionId, async () => {
      if (this.draining)
        return resultError("runner_draining", "Runner is closing");
      const session = this.sessions.get(command.sessionId);
      if (!session)
        return resultError("session_not_found", "Corax session not found");
      if (command.type === "turn.send") {
        const { selection } = command;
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
        return await this.turns.start(session, command.text, selection);
      }
      if (command.type === "approval.respond")
        return this.approvals.respond(
          session,
          command.approvalId,
          command.decision,
        );
      if (command.type === "turn.interrupt") {
        if (
          session.activeTurnId &&
          this.approvals.cancelPendingForTurn(session, session.activeTurnId)
        )
          return {
            ok: true,
            sessionId: session.id,
            turnId: session.activeTurnId,
          };
        return await this.turns.interrupt(session);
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
      session.status = "closed";
      this.approvals.clearForSession(session.id);
      this.sessions.delete(session.id);
      return { ok: true, sessionId: session.id };
    });
  }

  handleNotification(notification: CodexNotification): void {
    const threadId =
      extractString(notification.params, ["threadId"]) ??
      extractString(extractRecord(notification.params, "thread"), ["id"]);
    const session = [...this.sessions.values()].find(
      (candidate) => candidate.threadId === threadId,
    );
    if (session) {
      if (notification.method === "turn/completed") {
        const turn = extractRecord(notification.params, "turn");
        const turnId =
          extractString(notification.params, ["turnId"]) ??
          extractString(turn, ["id"]);
        if (turnId) this.approvals.settleTurn(session.id, turnId);
      }
      this.turns.handleNotification(session, notification);
    }
  }

  handleServerRequest(request: CodexServerRequest): void {
    const threadId = extractString(request.params, ["threadId"]);
    const session = [...this.sessions.values()].find(
      (candidate) => candidate.threadId === threadId,
    );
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
    this.approvals.clearAll();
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
      const sessionId = randomUUID();
      const session: Session = {
        id: sessionId,
        threadId: thread.id,
        workspace: this.workspace,
        contextSnapshot: createContextSnapshot({
          workspace: this.workspace,
          sessionId,
          threadId: thread.id,
        }),
        status: "idle",
      };
      this.sessions.set(session.id, session);
      this.emit("session.started", session, {
        workspace: session.workspace,
        contextSnapshot: session.contextSnapshot,
      });
      return { ok: true, sessionId: session.id, threadId: session.threadId };
    } catch (error) {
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
