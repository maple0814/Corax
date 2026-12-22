import type { DatabaseSync } from "node:sqlite";
import type { CoraxEvent, SessionStatus } from "@corax/protocol";
import { text, boundedJson } from "./sqlite-values.js";
export class EventProjectionWriter {
  constructor(private readonly db: DatabaseSync) {}
  assertEventOwner(event: CoraxEvent): void {
    const owner = this.db
      .prepare(
        `SELECT t.thread_id FROM conversation c
         JOIN thread t ON t.conversation_id = c.conversation_id
         WHERE c.conversation_id = ? AND t.codex_thread_id = ?`,
      )
      .get(event.sessionId, event.threadId ?? "");
    if (!owner) throw new Error("persistence_event_scope_mismatch");
    if (!event.turnId || event.type === "turn.started") return;
    const turn = this.db
      .prepare(
        `SELECT 1 AS present FROM turn
         WHERE turn_id = ? AND thread_id = ?`,
      )
      .get(event.turnId, text(owner, "thread_id"));
    if (!turn) throw new Error("persistence_event_turn_scope_mismatch");
  }

  applyEventProjection(event: CoraxEvent): void {
    const thread = this.db
      .prepare(
        `SELECT thread_id, codex_thread_id FROM thread
         WHERE conversation_id = ? AND codex_thread_id = ?`,
      )
      .get(event.sessionId, event.threadId ?? "");
    if (!thread) throw new Error("persistence_event_scope_mismatch");
    const threadId = text(thread, "thread_id");
    const codexThreadId = text(thread, "codex_thread_id");
    if (event.type === "turn.starting") {
      this.updateSessionStatus(event.sessionId, "starting", event.occurredAt);
      this.saveSnapshotInTransaction(
        event.sessionId,
        codexThreadId,
        event.seq,
        {
          status: "starting",
          activeTurnId: null,
        },
      );
      return;
    }
    if (event.type === "turn.started" && event.turnId) {
      const existing = this.db
        .prepare("SELECT thread_id FROM turn WHERE turn_id = ?")
        .get(event.turnId);
      if (existing && text(existing, "thread_id") !== threadId)
        throw new Error("persistence_event_turn_scope_mismatch");
      this.db
        .prepare(
          `INSERT INTO turn (turn_id, thread_id, status, started_at, ended_at)
           VALUES (?, ?, 'running', ?, NULL)
           ON CONFLICT(turn_id) DO UPDATE SET status = 'running', ended_at = NULL`,
        )
        .run(event.turnId, threadId, event.occurredAt);
      this.updateSessionStatus(event.sessionId, "running", event.occurredAt);
      this.saveSnapshotInTransaction(
        event.sessionId,
        codexThreadId,
        event.seq,
        {
          status: "running",
          activeTurnId: event.turnId,
        },
      );
      return;
    }
    if (event.type === "turn.interrupt_requested") {
      this.updateSessionStatus(
        event.sessionId,
        "interrupt_requested",
        event.occurredAt,
      );
      this.saveSnapshotInTransaction(
        event.sessionId,
        codexThreadId,
        event.seq,
        {
          status: "interrupt_requested",
          activeTurnId: event.turnId ?? null,
        },
      );
      return;
    }
    if (
      event.type === "turn.completed" ||
      event.type === "turn.failed" ||
      event.type === "turn.interrupted"
    ) {
      const status =
        event.type === "turn.completed"
          ? "completed"
          : event.type === "turn.interrupted"
            ? "interrupted"
            : "failed";
      if (event.turnId) {
        const updated = this.db
          .prepare(
            `UPDATE turn SET status = ?, ended_at = ?
             WHERE turn_id = ? AND thread_id = ?`,
          )
          .run(status, event.occurredAt, event.turnId, threadId);
        if (Number(updated.changes) !== 1)
          throw new Error("persistence_event_turn_scope_mismatch");
      }
      this.updateSessionStatus(
        event.sessionId,
        status === "completed" ? "idle" : status,
        event.occurredAt,
      );
      this.saveSnapshotInTransaction(
        event.sessionId,
        codexThreadId,
        event.seq,
        {
          status: status === "completed" ? "idle" : status,
          activeTurnId: null,
          lastTerminalTurnId: event.turnId ?? null,
        },
      );
      return;
    }
    if (event.type === "session.status") {
      const status = event.payload.status;
      if (
        status === "idle" ||
        status === "starting" ||
        status === "start_unknown" ||
        status === "running" ||
        status === "interrupt_requested" ||
        status === "interrupted" ||
        status === "failed" ||
        status === "closed"
      ) {
        this.updateSessionStatus(event.sessionId, status, event.occurredAt);
        this.saveSnapshotInTransaction(
          event.sessionId,
          codexThreadId,
          event.seq,
          {
            status,
            activeTurnId:
              status === "interrupted" ||
              status === "closed" ||
              status === "failed"
                ? null
                : (event.turnId ?? null),
          },
        );
      }
    }
  }

  private updateSessionStatus(
    sessionId: string,
    status: SessionStatus,
    updatedAt: string,
  ): void {
    const conversation = this.db
      .prepare(
        "UPDATE conversation SET status = ?, updated_at = ? WHERE conversation_id = ?",
      )
      .run(status, updatedAt, sessionId);
    const thread = this.db
      .prepare(
        "UPDATE thread SET status = ?, updated_at = ? WHERE conversation_id = ?",
      )
      .run(status, updatedAt, sessionId);
    if (Number(conversation.changes) !== 1 || Number(thread.changes) !== 1)
      throw new Error("persistence_event_scope_mismatch");
  }

  saveSnapshotInTransaction(
    sessionId: string,
    threadId: string,
    lastSeq: number,
    state: Record<string, unknown>,
  ): void {
    const owner = this.db
      .prepare(
        "SELECT thread_id FROM thread WHERE conversation_id = ? AND codex_thread_id = ?",
      )
      .get(sessionId, threadId);
    if (!owner) throw new Error("persistence_snapshot_scope_mismatch");
    this.db
      .prepare(
        `INSERT INTO snapshot (snapshot_id, conversation_id, thread_id, last_seq, version, state_json, created_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(snapshot_id) DO UPDATE SET last_seq = excluded.last_seq, state_json = excluded.state_json, created_at = excluded.created_at`,
      )
      .run(
        `${sessionId}:snapshot`,
        sessionId,
        text(owner, "thread_id"),
        lastSeq,
        boundedJson(state, "snapshot"),
        new Date().toISOString(),
      );
  }
}
