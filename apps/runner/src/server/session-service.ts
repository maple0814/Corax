import { randomUUID } from "node:crypto";
import {
  CodexRpcError,
  extractRecord,
  extractString,
  type CodexAppServerPort,
  type CodexNotification,
} from "../codex/app-server.js";
import { redactSensitiveText } from "../security/redaction.js";
import type { CoraxCommand } from "../protocol/envelope.js";
import { TurnService } from "./turn-service.js";
import type { Session, SessionEventSink } from "./session-state.js";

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

  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly workspace: string,
    private readonly emit: SessionEventSink,
  ) {
    this.turns = new TurnService(codex, emit);
  }

  async execute(command: CoraxCommand): Promise<Record<string, unknown>> {
    if (command.type === "session.create") return await this.create();

    return await this.serialize(command.sessionId, async () => {
      const session = this.sessions.get(command.sessionId);
      if (!session)
        return resultError("session_not_found", "Corax session not found");
      if (command.type === "turn.send")
        return await this.turns.start(session, command.text);
      if (command.type === "turn.interrupt")
        return await this.turns.interrupt(session);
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
    if (session) this.turns.handleNotification(session, notification);
  }

  handleDiagnostic(diagnostic: Record<string, unknown>): void {
    for (const session of this.sessions.values())
      this.emit("runner.error", session, {
        code: "invalid_codex_event",
        diagnostic,
      });
  }

  handleExit(exit: Record<string, unknown>, stderrPresent: boolean): void {
    for (const session of this.sessions.values()) {
      if (session.status === "closed") continue;
      const failedTurnId = session.activeTurnId;
      session.status = "failed";
      session.activeTurnId = undefined;
      if (failedTurnId)
        this.emit(
          "turn.failed",
          session,
          { code: "codex_process_exited", ...exit },
          { turnId: failedTurnId },
        );
      this.emit("runner.exited", session, {
        ...exit,
        stderr: stderrPresent ? "present_redacted" : "empty",
      });
    }
  }

  private async create(): Promise<Record<string, unknown>> {
    try {
      const thread = await this.codex.startThread(this.workspace);
      const session: Session = {
        id: randomUUID(),
        threadId: thread.id,
        workspace: this.workspace,
        status: "idle",
      };
      this.sessions.set(session.id, session);
      this.emit("session.started", session, { workspace: session.workspace });
      return { ok: true, sessionId: session.id, threadId: session.threadId };
    } catch (error) {
      const code =
        error instanceof CodexRpcError
          ? "session_rejected"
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
