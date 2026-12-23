import type { AssembledContext } from "../context/assembler.js";
import { decodeActivity, isToolNotification } from "../codex/activity.js";
import { TurnActivity } from "../domain/activity/turn-activity.js";
import {
  CodexRpcError,
  extractRecord,
  extractString,
  type CodexAppServerPort,
  type CodexNotification,
} from "../codex/app-server.js";
import { isAuthenticationError } from "../codex/rpc.js";
import type { ModelSelection } from "../protocol/envelope.js";
import { redactSensitiveText } from "../security/redaction.js";
import { StreamRedaction } from "../security/stream-redaction.js";
import {
  commandUnavailable,
  type RunnerStateReader,
} from "./runner-availability.js";
import type { Session, SessionEventSink } from "./session-state.js";

function resultError(
  code: string,
  message: string,
): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message } };
}

function commandMessage(error: unknown): string {
  return redactSensitiveText(
    error instanceof Error ? error.message : "Corax command failed",
    2_000,
  );
}

export class TurnService {
  private readonly streams = new WeakMap<Session, StreamRedaction>();
  private readonly activity = new WeakMap<Session, TurnActivity>();

  release(session: Session): void {
    this.streams.delete(session);
    this.activity.delete(session);
  }
  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly emit: SessionEventSink,
    private readonly state: RunnerStateReader,
  ) {}

  private confirmStarted(session: Session, turnId: string): void {
    this.emit("turn.started", session, { status: "running" }, { turnId });
    session.activeTurnId = turnId;
    session.status = "running";
    this.activity.set(
      session,
      new TurnActivity((itemId, payload) =>
        this.emit("activity.updated", session, payload, { turnId, itemId }),
      ),
    );
  }

  async start(
    session: Session,
    messageId: string,
    context: AssembledContext,
    selection?: ModelSelection,
  ): Promise<Record<string, unknown>> {
    if (session.status === "start_unknown") {
      return resultError(
        "turn_state_unknown",
        "Codex may still be running this turn; close the Runner before starting another turn",
      );
    }
    if (
      session.activeTurnId ||
      session.status === "starting" ||
      session.status === "running" ||
      session.status === "interrupt_requested"
    ) {
      return resultError(
        "turn_active",
        "This session already has an active turn",
      );
    }

    this.emit("message.created", session, {
      messageId,
      role: "user",
      text: context.request,
    });
    const previousTerminalTurnId = session.lastTerminalTurnId;
    session.status = "starting";
    this.emit("turn.starting", session, {
      status: "starting",
      context: context.audit,
    });
    let turn: { id: string };
    try {
      turn = await this.codex.startTurn(
        session.threadId,
        context.prompt,
        selection,
      );
    } catch (error) {
      const unavailable = commandUnavailable(
        this.state("turn_result"),
        "turn.send",
      );
      if (unavailable) return unavailable;
      if (session.activeTurnId) {
        return {
          ok: true,
          sessionId: session.id,
          threadId: session.threadId,
          turnId: session.activeTurnId,
        };
      }
      if (
        session.lastTerminalTurnId &&
        session.lastTerminalTurnId !== previousTerminalTurnId
      ) {
        return {
          ok: true,
          sessionId: session.id,
          threadId: session.threadId,
          turnId: session.lastTerminalTurnId,
        };
      }
      if (error instanceof CodexRpcError) {
        session.status = "idle";
        this.emit("session.status", session, { status: "idle" });
        return resultError(
          error.code === "codex_auth_required" ? error.code : "turn_rejected",
          commandMessage(error),
        );
      }
      session.status = "start_unknown";
      this.emit("session.status", session, { status: "start_unknown" });
      return resultError("turn_start_uncertain", commandMessage(error));
    }
    const unavailable = commandUnavailable(
      this.state("turn_result"),
      "turn.send",
    );
    if (unavailable) return unavailable;
    if (session.status === "starting") {
      this.confirmStarted(session, turn.id);
    } else if (
      (session.activeTurnId ?? session.lastTerminalTurnId) !== turn.id
    ) {
      return resultError(
        "turn_state_conflict",
        "Codex reported a different active turn than the start response",
      );
    }
    return {
      ok: true,
      sessionId: session.id,
      threadId: session.threadId,
      turnId: turn.id,
    };
  }

  async interrupt(session: Session): Promise<Record<string, unknown>> {
    if (session.status === "start_unknown" || session.status === "starting") {
      return resultError(
        "turn_state_unknown",
        "Codex turn state is not confirmed yet",
      );
    }
    if (!session.activeTurnId)
      return resultError("no_active_turn", "This session has no active turn");

    const activeTurnId = session.activeTurnId;
    if (session.status === "interrupt_requested")
      return { ok: true, sessionId: session.id, turnId: activeTurnId };
    session.status = "interrupt_requested";
    this.emit(
      "turn.interrupt_requested",
      session,
      { requested: true },
      { turnId: activeTurnId },
    );
    try {
      await this.codex.interruptTurn(session.threadId, activeTurnId);
    } catch (error) {
      if (
        session.activeTurnId === activeTurnId &&
        session.status === "interrupt_requested"
      ) {
        session.status = "running";
        this.emit("session.status", session, { status: "running" });
      }
      if (
        !session.activeTurnId &&
        session.lastTerminalTurnId === activeTurnId
      ) {
        return {
          ok: true,
          sessionId: session.id,
          turnId: activeTurnId,
          alreadyTerminal: true,
        };
      }
      return resultError("interrupt_failed", commandMessage(error));
    }
    return { ok: true, sessionId: session.id, turnId: activeTurnId };
  }

  handleNotification(session: Session, notification: CodexNotification): void {
    const params = notification.params;
    const turn = extractRecord(params, "turn");
    const explicitTurnId =
      extractString(params, ["turnId"]) ?? extractString(turn, ["id"]);
    const turnId = explicitTurnId ?? session.activeTurnId;
    const item = extractRecord(params, "item");
    const itemId =
      extractString(params, ["itemId"]) ?? extractString(item, ["id"]);

    if (explicitTurnId && session.settledTurnIds?.has(explicitTurnId)) return;
    if (isToolNotification(notification)) {
      if (
        params.threadId !== session.threadId ||
        !session.activeTurnId ||
        params.turnId !== session.activeTurnId
      )
        return;
      const input = decodeActivity(notification, session.workspace);
      if (input) this.activity.get(session)?.accept(input);
      return;
    }
    if (notification.method === "turn/started") {
      if (!explicitTurnId) {
        this.emit("codex.notification", session, {
          method: notification.method,
          ignored: "missing_turn_id",
        });
        return;
      }
      if (session.activeTurnId === explicitTurnId) return;
      if (
        session.activeTurnId ||
        (session.status !== "starting" && session.status !== "start_unknown")
      ) {
        this.emit("codex.notification", session, {
          method: notification.method,
          ignored: "turn_start_mismatch",
          incomingTurnId: explicitTurnId,
        });
        return;
      }
      this.confirmStarted(session, explicitTurnId);
      return;
    }

    if (notification.method === "item/agentMessage/delta") {
      if (
        explicitTurnId &&
        session.activeTurnId &&
        explicitTurnId !== session.activeTurnId
      ) {
        this.emit("codex.notification", session, {
          method: notification.method,
          ignored: "turn_id_mismatch",
          incomingTurnId: explicitTurnId,
          itemId,
        });
        return;
      }
      if (!session.activeTurnId || !explicitTurnId) return;
      const delta =
        extractString(params, ["delta", "text"]) ??
        extractString(item, ["delta", "text"]) ??
        "";
      let stream = this.streams.get(session);
      if (!stream) {
        stream = new StreamRedaction((text, id) =>
          this.emit(
            "message.delta",
            session,
            { delta: text },
            { turnId, itemId: id },
          ),
        );
        this.streams.set(session, stream);
      }
      stream.push(delta, itemId);
      return;
    }

    if (
      notification.method === "item/started" ||
      notification.method === "item/completed"
    ) {
      if (!session.activeTurnId || explicitTurnId !== session.activeTurnId)
        return;
      if (notification.method === "item/completed")
        this.streams.get(session)?.finish(itemId);
      this.emit(
        notification.method === "item/started"
          ? "item.started"
          : "item.completed",
        session,
        { method: notification.method },
        { turnId, itemId },
      );
      return;
    }

    if (notification.method === "thread/status/changed") {
      this.emit("session.status", session, { status: "changed" });
      return;
    }

    if (notification.method === "turn/completed") {
      this.handleCompleted(session, params, turn, explicitTurnId);
      return;
    }

    this.emit("codex.notification", session, { method: notification.method });
  }

  private handleCompleted(
    session: Session,
    params: Record<string, unknown>,
    turn: Record<string, unknown> | undefined,
    turnId: string | undefined,
  ): void {
    if (!turnId || !session.activeTurnId || turnId !== session.activeTurnId) {
      this.emit("codex.notification", session, {
        method: "turn/completed",
        ignored: "terminal_turn_mismatch",
        incomingTurnId: turnId,
        activeTurnId: session.activeTurnId,
      });
      return;
    }

    this.streams.get(session)?.finishAll();
    this.activity.get(session)?.finish();
    this.release(session);
    const status =
      extractString(turn, ["status"]) ?? extractString(params, ["status"]);
    const outcome =
      status === "failed"
        ? "failed"
        : status === "interrupted" ||
            status === "cancelled" ||
            status === "canceled"
          ? "interrupted"
          : status === "completed"
            ? "completed"
            : "unknown";
    session.status =
      outcome === "completed"
        ? "idle"
        : outcome === "interrupted"
          ? "interrupted"
          : "failed";
    this.emit(
      outcome === "completed"
        ? "turn.completed"
        : outcome === "interrupted"
          ? "turn.interrupted"
          : "turn.failed",
      session,
      {
        code:
          outcome === "unknown"
            ? "unknown_turn_terminal_status"
            : outcome === "failed"
              ? isAuthenticationError(extractRecord(turn, "error")?.message)
                ? "codex_auth_required"
                : "codex_turn_failed"
              : undefined,
        status: status ?? "missing",
      },
      { turnId },
    );
    session.settledTurnIds ??= new Set();
    session.settledTurnIds.add(turnId);
    if (session.settledTurnIds.size > 128)
      session.settledTurnIds.delete(
        session.settledTurnIds.values().next().value!,
      );
    session.lastTerminalTurnId = turnId;
    session.activeTurnId = undefined;
  }
}
