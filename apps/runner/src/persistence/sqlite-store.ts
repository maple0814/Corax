import { backupHistory } from "./backup.js";
import { DatabaseSync } from "node:sqlite";
import { type CoraxEvent, isCoraxEvent, isPlanView } from "@corax/protocol";
import type {
  PersistenceStore,
  PersistedEventPage,
  EventProjection,
} from "./store-port.js";
import { boundedJson, integer, text, optionalText } from "./sqlite-values.js";
import { SchemaMigrations } from "./migrations.js";
import { DatabaseAssets } from "./database-assets.js";
import { EventProjectionWriter } from "./event-projection.js";
import { SessionRepository } from "./session-repository.js";
import { RunnerRecovery } from "./recovery.js";
import { readRecentHistory } from "./recent-history.js";
export { workspaceDatabasePath } from "./session-repository.js";
const MAX_REPLAY_EVENTS = 256;
const MAX_REPLAY_BYTES = 512 * 1024;

export class SqliteStore implements PersistenceStore {
  readonly path: string;
  readonly receiptPath: string;
  private readonly db: DatabaseSync;
  private closed = false;
  private readonly projection: EventProjectionWriter;
  private readonly sessions: SessionRepository;
  private readonly recovery: RunnerRecovery;

  constructor(path: string, options: { maxPageCount?: number } = {}) {
    this.path = path;
    const assets = new DatabaseAssets(path);
    this.receiptPath = assets.receiptPath;
    this.db = new DatabaseSync(path);
    try {
      this.db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
      const journal = this.db.prepare("PRAGMA journal_mode;").get();
      if (!journal || journal.journal_mode !== "wal")
        throw new Error("persistence_wal_unavailable");
      new SchemaMigrations(this.db).apply();
      this.projection = new EventProjectionWriter(this.db);
      this.sessions = new SessionRepository(this.db, this.projection, () =>
        this.latestSequence(),
      );
      this.recovery = new RunnerRecovery(this.db, this.projection, () =>
        this.latestSequence(),
      );
      if (options.maxPageCount !== undefined)
        this.setMaxPageCount(options.maxPageCount);
      const integrity = this.db.prepare("PRAGMA integrity_check;").get();
      if (!integrity || integrity.integrity_check !== "ok")
        throw new Error("persistence_integrity_check_failed");
      assets.writeAssetReceipt("created");
    } catch (error) {
      this.db.close();
      throw new Error("persistence_migration_failed", { cause: error });
    }
  }

  private setMaxPageCount(maxPageCount: number): void {
    if (!Number.isSafeInteger(maxPageCount) || maxPageCount < 1)
      throw new Error("persistence_database_limit_invalid");
    const limit = this.db
      .prepare(`PRAGMA max_page_count = ${maxPageCount}`)
      .get();
    if (!limit || limit.max_page_count !== maxPageCount)
      throw new Error("persistence_database_limit_invalid");
  }

  recentRunEvents(sessionId: string) {
    return this.db
      .prepare(
        `SELECT event_id,payload_json FROM event WHERE session_id=? AND type='run.fact' AND json_extract(payload_json,'$.state') IN ('started','verified','completed') ORDER BY seq DESC LIMIT 3`,
      )
      .all(sessionId)
      .reverse()
      .map((row) => ({
        eventId: text(row, "event_id"),
        payload: JSON.parse(text(row, "payload_json")) as Record<
          string,
          unknown
        >,
      }));
  }
  hasRun(sessionId: string, revisionId: string) {
    return !!this.db
      .prepare(
        "SELECT 1 FROM event WHERE session_id=? AND type='run.fact' AND json_extract(payload_json,'$.revisionId')=? LIMIT 1",
      )
      .get(sessionId, revisionId);
  }
  latestPlan(sessionId: string) {
    const row = this.db
      .prepare(
        "SELECT type,payload_json FROM event WHERE session_id=? AND type IN ('plan.revised','plan.reviewed','plan.invalid') ORDER BY seq DESC LIMIT 1",
      )
      .get(sessionId);
    if (!row || row.type === "plan.invalid") return;
    const value: unknown = JSON.parse(text(row, "payload_json"));
    if (
      !isPlanView(value) ||
      value.revision.sessionId !== sessionId ||
      (row.type === "plan.reviewed") !== !!value.review
    )
      throw new Error("invalid_persisted_plan");
    if (value.review) {
      const proposed = this.db
        .prepare(
          "SELECT payload_json FROM event WHERE session_id=? AND type='plan.revised' ORDER BY seq DESC LIMIT 1",
        )
        .get(sessionId);
      if (
        !proposed ||
        text(proposed, "payload_json") !==
          JSON.stringify({ revision: value.revision })
      )
        throw new Error("invalid_persisted_plan");
    }
    return value;
  }
  backup(): string {
    this.assertOpen();
    return backupHistory(this.db, this.path);
  }

  latestSequence(): number {
    const row = this.db
      .prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM event")
      .get();
    return row ? integer(row, "seq") : 0;
  }

  appendEvent(event: CoraxEvent, projection: EventProjection = {}): void {
    this.assertOpen();
    if (!isCoraxEvent(event)) throw new Error("persistence_invalid_event");
    const payload = boundedJson(event.payload, "event_payload");
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const existing = this.db
        .prepare(
          "SELECT seq, type, session_id, thread_id, turn_id, item_id, payload_json FROM event WHERE event_id = ?",
        )
        .get(event.eventId);
      if (existing) {
        if (
          integer(existing, "seq") !== event.seq ||
          text(existing, "type") !== event.type ||
          text(existing, "session_id") !== event.sessionId ||
          optionalText(existing, "thread_id") !== event.threadId ||
          optionalText(existing, "turn_id") !== event.turnId ||
          optionalText(existing, "item_id") !== event.itemId ||
          text(existing, "payload_json") !== payload
        )
          throw new Error("persistence_event_id_conflict");
        this.db.exec("COMMIT;");
        return;
      }
      if (event.seq !== this.latestSequence() + 1)
        throw new Error("persistence_event_sequence_gap");
      this.projection.assertEventOwner(event);
      const result = this.db
        .prepare(
          `INSERT INTO event
            (event_id, stream_key, seq, session_id, thread_id, turn_id, item_id, type, payload_json, occurred_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(event_id) DO NOTHING`,
        )
        .run(
          event.eventId,
          "runner",
          event.seq,
          event.sessionId,
          event.threadId ?? null,
          event.turnId ?? null,
          event.itemId ?? null,
          event.type,
          payload,
          event.occurredAt,
        );
      if (Number(result.changes) !== 1)
        throw new Error("persistence_event_append_rejected");
      this.projection.applyEventProjection(event);
      if (projection.approval) this.sessions.saveApproval(projection.approval);
      if (projection.snapshot)
        this.projection.saveSnapshotInTransaction(
          event.sessionId,
          projection.snapshot.threadId,
          event.seq,
          projection.snapshot.state,
        );
      this.db.exec("COMMIT;");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  recentHistory(sessionId: string, threadId: string) {
    this.assertOpen();
    return readRecentHistory(this.db, sessionId, threadId);
  }

  listEvents(sessionId: string, lastSeq: number): PersistedEventPage {
    this.assertOpen();
    if (!Number.isSafeInteger(lastSeq) || lastSeq < 0)
      throw new Error("persistence_invalid_last_seq");
    const stream = this.db
      .prepare(
        `SELECT COUNT(*) AS count, MIN(seq) AS first, MAX(seq) AS last FROM event WHERE stream_key = 'runner'`,
      )
      .get();
    if (
      !stream ||
      (stream.count !== 0 && stream.first !== 1) ||
      stream.count !== (stream.last ?? 0) ||
      lastSeq > integer(stream, "count")
    )
      throw new Error("event_replay_incomplete");
    const rows = this.db
      .prepare(
        `SELECT event_id, seq, type, session_id, thread_id, turn_id, item_id, payload_json, occurred_at
         FROM event WHERE session_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?`,
      )
      .all(sessionId, lastSeq, MAX_REPLAY_EVENTS + 1);
    const events: CoraxEvent[] = [];
    let totalBytes = 2;
    for (const row of rows.slice(0, MAX_REPLAY_EVENTS)) {
      const payload = JSON.parse(text(row, "payload_json")) as unknown;
      if (!payload || typeof payload !== "object" || Array.isArray(payload))
        throw new Error("persistence_invalid_event_payload");
      const candidate = {
        version: 1,
        eventId: text(row, "event_id"),
        seq: integer(row, "seq"),
        type: text(row, "type") as CoraxEvent["type"],
        sessionId: text(row, "session_id"),
        threadId: optionalText(row, "thread_id"),
        turnId: optionalText(row, "turn_id"),
        itemId: optionalText(row, "item_id"),
        occurredAt: text(row, "occurred_at"),
        payload: payload as Record<string, unknown>,
      } satisfies CoraxEvent;
      if (!isCoraxEvent(candidate))
        throw new Error("persistence_invalid_event");
      const eventBytes =
        Buffer.byteLength(JSON.stringify(candidate)) + (events.length ? 1 : 0);
      if (events.length > 0 && totalBytes + eventBytes > MAX_REPLAY_BYTES)
        break;
      if (totalBytes + eventBytes > MAX_REPLAY_BYTES)
        throw new Error("persistence_event_exceeds_replay_limit");
      events.push(candidate);
      totalBytes += eventBytes;
    }
    return { events, hasMore: rows.length > events.length };
  }

  saveSession(...args: Parameters<PersistenceStore["saveSession"]>) {
    this.assertOpen();
    return this.sessions.saveSession(...args);
  }
  listSessions(...args: Parameters<PersistenceStore["listSessions"]>) {
    this.assertOpen();
    return this.sessions.listSessions(...args);
  }
  saveTurn(...args: Parameters<PersistenceStore["saveTurn"]>) {
    this.assertOpen();
    return this.sessions.saveTurn(...args);
  }
  beginApprovalResponse(
    binding: Parameters<PersistenceStore["beginApprovalResponse"]>[0],
  ) {
    this.assertOpen();
    const { approvalId, sessionId, threadId, turnId, itemId } = binding;
    const result = this.db
      .prepare(
        `UPDATE approval SET status = 'sending' WHERE approval_id = ? AND session_id = ? AND thread_id = ? AND turn_id = ? AND item_id = ? AND status = 'requested'`,
      )
      .run(approvalId, sessionId, threadId, turnId, itemId);
    if (result.changes !== 1) throw new Error("approval_intent_rejected");
  }
  saveApproval(...args: Parameters<PersistenceStore["saveApproval"]>) {
    this.assertOpen();
    return this.sessions.saveApproval(...args);
  }
  saveSnapshot(...args: Parameters<PersistenceStore["saveSnapshot"]>) {
    this.assertOpen();
    return this.sessions.saveSnapshot(...args);
  }
  recordRunnerProcess(
    ...args: Parameters<PersistenceStore["recordRunnerProcess"]>
  ) {
    this.assertOpen();
    return this.recovery.recordRunnerProcess(...args);
  }
  claimRunnerProcess(
    ...args: Parameters<PersistenceStore["claimRunnerProcess"]>
  ) {
    this.assertOpen();
    return this.recovery.claimRunnerProcess(...args);
  }
  recoverInterrupted(
    ...args: Parameters<PersistenceStore["recoverInterrupted"]>
  ) {
    this.assertOpen();
    return this.recovery.recoverInterrupted(...args);
  }
  close(): void {
    if (this.closed) return;
    let checkpointError: unknown;
    try {
      const checkpoint = this.db
        .prepare("PRAGMA wal_checkpoint(TRUNCATE);")
        .get();
      if (!checkpoint || checkpoint.busy !== 0)
        checkpointError = new Error("persistence_checkpoint_busy");
    } catch (error) {
      checkpointError = error;
    } finally {
      try {
        this.db.close();
      } finally {
        this.closed = true;
      }
    }
    if (checkpointError) throw checkpointError;
  }

  private assertOpen(): void {
    if (this.closed) throw new Error("persistence_store_closed");
  }
}
