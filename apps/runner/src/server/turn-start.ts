import { CodexRpcError, type CodexAppServerPort } from "../codex/app-server.js";
import { isNativeId } from "../codex/native-history.js";
import {
  commandUnavailable,
  type RunnerStateReader,
} from "./runner-availability.js";
import type { ModelSelection } from "../protocol/envelope.js";
import type { Session, SessionEventSink } from "./session-state.js";
import type { StartOutcome } from "@corax/protocol";
import { CompactStart } from "./compact-start.js";
import type { CodexNotification } from "../codex/rpc.js";
import type { ContextReferences } from "../context/turn-input.js";

export function uncertainStart(
  emit: SessionEventSink,
  session: Session,
  messageId: string,
  message: string,
) {
  const outcome = {
    status: "start_unknown",
    reason: "turn_start_uncertain",
    messageId,
  } satisfies StartOutcome;
  session.status = outcome.status;
  emit("session.status", session, outcome);
  return { ok: false, error: { code: outcome.reason, message } };
}

export function rejectedStart(
  emit: SessionEventSink,
  session: Session,
  messageId: string,
  code: "codex_auth_required" | "turn_rejected",
  message: string,
) {
  const outcome = {
    status: "idle",
    reason: "turn_rejected",
    messageId,
    code,
  } satisfies StartOutcome;
  emit("session.status", session, outcome);
  session.status = outcome.status;
  session.pendingMessageId = undefined;
  return { ok: false, error: { code, message } };
}

// Only an actual user send can reconcile a lost start reply from a notification.
export class NativeChatStarts {
  private readonly pending = new WeakSet<Session>();
  private readonly waiting = new WeakMap<Session, () => void>();
  private readonly compactStarts = new WeakMap<Session, CompactStart>();
  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly emit: SessionEventSink,
    private readonly state: RunnerStateReader,
    private readonly hasTurn: (id: string, session: Session) => boolean,
    private readonly forward?: (notification: CodexNotification) => void,
  ) {}
  release(session: Session) {
    this.pending.delete(session);
    this.compactStarts.delete(session);
    this.waiting.get(session)?.();
    this.waiting.delete(session);
  }
  bufferCompact(session: Session, notification: CodexNotification) {
    const start = this.compactStarts.get(session);
    if (!start) return false;
    start.accept(notification);
    return true;
  }
  accepts(session: Session, id: string) {
    if (
      !this.pending.has(session) ||
      !isNativeId(id) ||
      this.hasTurn(id, session)
    )
      return false;
    if (session.compaction) {
      if (!this.codex.acceptCompact) return false;
      try {
        this.codex.acceptCompact(session.nativeId ?? session.threadId, id);
      } catch {
        return false;
      }
    }
    return true;
  }
  private async compact(
    session: Session,
    confirm: (id: string) => void,
    previous?: string,
  ) {
    const forward = this.forward;
    if (!this.codex.startCompact || !forward)
      throw new Error("compact_unavailable");
    const start = new CompactStart(
      (id) => id !== previous && !this.hasTurn(id, session),
      (id, frames) => {
        if (
          this.compactStarts.get(session) !== start ||
          !this.accepts(session, id)
        )
          return;
        confirm(id);
        for (const frame of frames) forward(frame);
      },
    );
    this.compactStarts.set(session, start);
    try {
      await this.codex.startCompact(session.nativeId ?? session.threadId);
    } catch (error) {
      if (!(error instanceof CodexRpcError)) start.submittedOrUncertain();
      throw error;
    }
    start.submittedOrUncertain();
    // The empty RPC response does not carry a turn id. An entire turn may
    // already have arrived, or no notification may ever follow the ACK.
    if (this.pending.has(session)) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          this.waiting.delete(session);
          resolve();
        }, 3000);
        this.waiting.set(session, () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    const id = session.activeTurnId ?? session.lastTerminalTurnId;
    if (!id || id === previous) throw new Error("compact_start_unknown");
    return { id };
  }
  async start(
    session: Session,
    messageId: string,
    prompt: string,
    selection: ModelSelection | undefined,
    confirm: (turnId: string) => void,
    describe: (error: unknown) => string,
    references?: ContextReferences,
    images?: string[],
  ): Promise<Record<string, unknown>> {
    this.pending.add(session);
    const previousTerminalTurnId = session.lastTerminalTurnId;
    const mode = session.turnAgent?.nativeMode;
    let turn: { id: string };
    try {
      turn =
        mode === "compact"
          ? await this.compact(session, confirm, previousTerminalTurnId)
          : await this.codex.startTurn(
              session.nativeId ?? session.threadId,
              prompt,
              selection,
              mode,
              references,
              session.turnAgent?.chatPermission,
              images,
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
      const detail = describe(error);
      const rejected =
        error instanceof CodexRpcError &&
        error.method ===
          (mode === "compact" ? "thread/compact/start" : "turn/start");
      if (rejected) {
        this.release(session);
        session.compaction = undefined;
      }
      return rejected
        ? rejectedStart(
            this.emit,
            session,
            messageId,
            error.code === "codex_auth_required" ? error.code : "turn_rejected",
            detail,
          )
        : uncertainStart(this.emit, session, messageId, detail);
    }
    const unavailable = commandUnavailable(
      this.state("turn_result"),
      "turn.send",
    );
    if (unavailable) return unavailable;
    if (session.status === "starting") {
      if (
        !isNativeId(turn.id) ||
        turn.id === previousTerminalTurnId ||
        this.hasTurn(turn.id, session)
      ) {
        return uncertainStart(
          this.emit,
          session,
          messageId,
          "Invalid or reused native turn identifier",
        );
      }
      confirm(turn.id);
    } else if (
      (session.activeTurnId ?? session.lastTerminalTurnId) !== turn.id
    ) {
      return {
        ok: false,
        error: {
          code: "turn_state_conflict",
          message:
            "Codex reported a different active turn than the start response",
        },
      };
    }
    return {
      ok: true,
      sessionId: session.id,
      threadId: session.threadId,
      turnId: turn.id,
    };
  }
}
