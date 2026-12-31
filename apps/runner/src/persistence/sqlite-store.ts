import { createContextSnapshot } from "../context/context-snapshot.js";
import { DeskRecords } from "./desk-records.js";
import { steeringHistory } from "./steering-history.js";
import { projectWorkflow, exportReport } from "./workflows.js";
import { backupHistory, verifyBackup, type VerifiedBackup } from "./backup.js";
import { DatabaseSync } from "node:sqlite";
import { readExecutorReturn, readPlanBefore } from "./plan-history.js";
import { type CoraxEvent, isCoraxEvent } from "@corax/protocol";
import type {
  PersistenceStore,
  PersistedEventPage,
  EventProjection,
} from "./store-port.js";
import { boundedJson, integer, text, optionalText } from "./sqlite-values.js";
import { SchemaMigrations } from "./migrations.js";
import { AgentBindings } from "./agent-bindings.js";
import { recordPublicReceipt } from "./native-sequence.js";
import { DatabaseAssets } from "./database-assets.js";
import { EventProjectionWriter } from "./event-projection.js";
import { SessionRepository } from "./session-repository.js";
import { RunnerRecovery } from "./recovery.js";
import { readRecentHistory } from "./recent-history.js";
import { readPublicHistoryWindow } from "./public-history-window.js";
import { decodeEventRow } from "./event-row.js";
import { basename, dirname, join, resolve } from "node:path";
export {
  providerDatabasePath,
  workspaceDatabasePath,
} from "./session-repository.js";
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
  readonly bindings: AgentBindings;
  readonly desk: DeskRecords;

  constructor(path: string, options: { maxPageCount?: number } = {}) {
    this.path = path;
    const assets = new DatabaseAssets(path);
    this.receiptPath = assets.receiptPath;
    this.db = new DatabaseSync(path);
    try {
      const migrations = new SchemaMigrations(this.db, () =>
        backupHistory(this.db, path),
      );
      this.db.exec("PRAGMA foreign_keys = ON;");
      migrations.apply();
      this.db.exec("PRAGMA journal_mode = WAL;");
      const journal = this.db.prepare("PRAGMA journal_mode;").get();
      if (!journal || journal.journal_mode !== "wal")
        throw new Error("persistence_wal_unavailable");
      this.desk = new DeskRecords(this.db);
      this.bindings = new AgentBindings(this.db);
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
    return readPlanBefore(this.db, sessionId);
  }
  executorReturn(sessionId: string) {
    this.assertReplayCursor(sessionId, 0);
    return readExecutorReturn(this.db, sessionId);
  }
  steeringHistory(session: string, run: string) {
    return steeringHistory(this.db, session, run);
  }
  workflow(session: string, run: string) {
    return projectWorkflow(this.db, session, run);
  }
  exportReport(session: string, run: string) {
    return exportReport(this.db, this.path, session, run);
  }
  backup(): string {
    this.assertOpen();
    return backupHistory(this.db, this.path);
  }

  verifyBackup(name: string): VerifiedBackup {
    this.assertOpen();
    if (!name || name !== basename(name) || !name.endsWith(".sqlite"))
      throw new Error("backup_asset_invalid");
    const folder = resolve(dirname(this.path));
    return verifyBackup(join(folder, name), basename(folder));
  }

  latestSequence(sessionId?: string): number {
    this.assertOpen();
    const sql = "SELECT COALESCE(MAX(seq), 0) AS seq FROM event";
    const row =
      sessionId === undefined
        ? this.db.prepare(sql).get()
        : this.db.prepare(sql + " WHERE session_id = ?").get(sessionId);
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
      if (event.type === "history.forked") {
        const origin = this.desk.get(event.sessionId, "parent");
        if (
          !origin ||
          !event.threadId ||
          origin.thread !== event.threadId ||
          origin.workspace === undefined ||
          typeof origin.workspace !== "string" ||
          event.payload.head !== event.sessionId
        )
          throw Error("desk_invalid");
        this.sessions.saveInTransaction(
          {
            id: event.sessionId,
            threadId: event.threadId,
            workspace: origin.workspace,
            status: "idle",
            createdAt: event.occurredAt,
            updatedAt: event.occurredAt,
            contextSnapshot: createContextSnapshot({
              sessionId: event.sessionId,
              threadId: event.threadId,
              workspace: origin.workspace,
            }),
          },
          true,
        );
      }
      const initial = projection.initialImport;
      if (initial) {
        const { binding, contextSnapshot } = initial;
        if (
          event.type !== "history.imported" ||
          !event.threadId ||
          event.turnId ||
          event.itemId ||
          binding.generation !== 1 ||
          binding.state !== "detached" ||
          binding.persistence !== "persistent" ||
          binding.head !== undefined ||
          binding.conversationId !== event.sessionId
        )
          throw new Error("binding_invalid");
        this.sessions.saveInTransaction(
          {
            id: event.sessionId,
            threadId: event.threadId,
            workspace: initial.workspace,
            status: "idle",
            createdAt: event.occurredAt,
            updatedAt: event.occurredAt,
            contextSnapshot,
            binding,
          },
          true,
        );
      }
      this.projection.assertEventOwner(event);
      if (
        projection.resume ||
        (event.type === "session.status" &&
          event.payload.reason === "native_resumed")
      ) {
        const pending = projection.resume;
        if (
          !pending ||
          pending.state !== "resuming" ||
          pending.persistence !== "persistent" ||
          event.type !== "session.status" ||
          event.payload.reason !== "native_resumed" ||
          event.payload.status !== "idle" ||
          event.sessionId !== pending.conversationId ||
          event.payload.generation !== pending.generation ||
          event.turnId ||
          event.itemId
        )
          throw new Error("binding_changed");
        this.bindings.transition(pending, "active");
      }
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
      if (
        event.type === "message.created" &&
        event.threadId &&
        event.payload.role === "user"
      ) {
        // First question after upgrade is the baseline even if the window
        // switches projects before this conversation has a mounted viewport.
        this.desk.beginReading(event.sessionId, event.threadId, event.seq);
        this.sessions.setGeneratedTitleInTransaction(
          event.sessionId,
          event.threadId,
        );
      }
      if (projection.publicReceipt !== undefined)
        recordPublicReceipt(
          this.db,
          this.bindings.latest(event.sessionId),
          event,
          projection.publicReceipt,
        );
      if (projection.importDigest !== undefined) {
        if (event.type !== "history.imported")
          throw new Error("binding_invalid");
        this.bindings.recordImport(
          event.sessionId,
          event.payload.head,
          projection.importDigest,
        );
      }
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

  private assertReplayCursor(sessionId: string, lastSeq: number) {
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
      lastSeq > integer(stream, "count") ||
      (lastSeq !== 0 &&
        !this.db
          .prepare("SELECT 1 FROM event WHERE session_id = ? AND seq = ?")
          .get(sessionId, lastSeq))
    )
      throw new Error("event_replay_incomplete");
  }

  listEvents(sessionId: string, lastSeq: number): PersistedEventPage {
    this.assertReplayCursor(sessionId, lastSeq);
    const rows = this.db
      .prepare(
        `SELECT event_id, seq, type, session_id, thread_id, turn_id, item_id, payload_json, occurred_at
         FROM event WHERE session_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?`,
      )
      .all(sessionId, lastSeq, MAX_REPLAY_EVENTS + 1);
    const events: CoraxEvent[] = [];
    let totalBytes = 2;
    for (const row of rows.slice(0, MAX_REPLAY_EVENTS)) {
      const candidate = decodeEventRow(row, events.at(-1)?.seq ?? lastSeq);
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

  publicHistoryWindow(
    sessionId: string,
    threadId: string,
    includeWorkflows = false,
  ) {
    this.assertOpen();
    return readPublicHistoryWindow(
      this.db,
      sessionId,
      threadId,
      includeWorkflows,
    );
  }

  saveSession(...args: Parameters<PersistenceStore["saveSession"]>) {
    this.assertOpen();
    return this.sessions.saveSession(...args);
  }
  renameSession(...args: Parameters<SessionRepository["renameSession"]>) {
    this.assertOpen();
    return this.sessions.renameSession(...args);
  }
  searchMessages(...args: Parameters<SessionRepository["searchMessages"]>) {
    this.assertOpen();
    this.desk.ensure();
    return this.sessions.searchMessages(...args);
  }
  transcriptPage(...args: Parameters<SessionRepository["transcriptPage"]>) {
    this.assertOpen();
    return this.sessions.transcriptPage(...args);
  }
  listSessions(...args: Parameters<PersistenceStore["listSessions"]>) {
    this.assertOpen();
    if (args[2]) this.desk.ensure();
    return this.sessions.listSessions(...args);
  }
  findSession(workspace: string, id: string) {
    this.assertOpen();
    return this.sessions.findSession(workspace, id);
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
