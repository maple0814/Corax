import { projectWorkflow, workflowEvent } from "./workflows.js";
import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  isRunFact,
  isObservation,
  runEnded,
  type CoraxEvent,
  isCoraxEvent,
} from "@corax/protocol";
import { boundedJson, isRecord, text } from "./sqlite-values.js";
import type { EventProjectionWriter } from "./event-projection.js";
import { assertRunnerStopped } from "./runner-owner.js";
export class RunnerRecovery {
  constructor(
    private readonly db: DatabaseSync,
    private readonly projection: EventProjectionWriter,
    private readonly latestSequence: () => number,
  ) {}
  recordRunnerProcess(
    instanceId: string,
    runnerPid: number,
    identity: Record<string, string | number | null>,
    status: "running" | "exited",
  ): void {
    this.db
      .prepare(
        `INSERT INTO runner_process
           (instance_id, identity_json, runner_pid, status, started_at, exited_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(instance_id) DO UPDATE SET identity_json = excluded.identity_json,
           runner_pid = excluded.runner_pid, status = excluded.status,
           exited_at = excluded.exited_at`,
      )
      .run(
        instanceId,
        boundedJson(identity, "process_identity"),
        runnerPid,
        status,
        new Date().toISOString(),
        status === "exited" ? new Date().toISOString() : null,
      );
  }

  claimRunnerProcess(instanceId: string, runnerPid: number): number {
    if (!Number.isSafeInteger(runnerPid) || runnerPid < 1)
      throw new Error("persistence_runner_identity_invalid");
    const now = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const existingRunners = this.db
        .prepare(
          `SELECT instance_id, runner_pid, identity_json FROM runner_process
           WHERE status = 'running'`,
        )
        .all();
      for (const runner of existingRunners) {
        assertRunnerStopped(runner);
        this.db
          .prepare(
            `UPDATE runner_process SET status = 'exited', exited_at = ?
             WHERE instance_id = ? AND status = 'running'`,
          )
          .run(now, text(runner, "instance_id"));
      }

      const recovered = this.recoverInterruptedInTransaction(now);
      this.db
        .prepare(
          `INSERT INTO runner_process
             (instance_id, identity_json, runner_pid, status, started_at, exited_at)
           VALUES (?, ?, ?, 'running', ?, NULL)
           ON CONFLICT(instance_id) DO UPDATE SET identity_json = excluded.identity_json,
             runner_pid = excluded.runner_pid, status = 'running',
             started_at = excluded.started_at, exited_at = NULL`,
        )
        .run(instanceId, JSON.stringify({ runnerPid }), runnerPid, now);
      this.db.exec("COMMIT;");
      return recovered;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  recoverInterrupted(): number {
    const now = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const recovered = this.recoverInterruptedInTransaction(now);
      this.db.exec("COMMIT;");
      return recovered;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  private recoverInterruptedInTransaction(now: string): number {
    this.db.exec(
      `UPDATE agent_binding SET state=CASE WHEN state='resuming' THEN 'unknown' ELSE 'detached' END WHERE state IN ('active','resuming');`,
    );
    const sessions = this.db
      .prepare(
        `SELECT c.conversation_id, t.codex_thread_id
         FROM conversation c JOIN thread t ON t.conversation_id = c.conversation_id
         WHERE c.status IN ('starting', 'start_unknown', 'running', 'interrupt_requested')`,
      )
      .all();
    const sessionsById = new Map(
      sessions.map((row) => [
        text(row, "conversation_id"),
        text(row, "codex_thread_id"),
      ]),
    );
    const conversations = this.db
      .prepare(
        `UPDATE conversation SET status = 'interrupted', updated_at = ?
         WHERE status IN ('starting', 'start_unknown', 'running', 'interrupt_requested')`,
      )
      .run(now);
    const threads = this.db
      .prepare(
        `UPDATE thread SET status = 'interrupted', updated_at = ?
         WHERE status IN ('starting', 'start_unknown', 'running', 'interrupt_requested')`,
      )
      .run(now);
    if (
      Number(conversations.changes) !== sessions.length ||
      Number(threads.changes) !== sessions.length
    )
      throw new Error("persistence_recovery_relation_mismatch");

    this.db
      .prepare(
        `UPDATE turn SET status = 'interrupted', ended_at = ?
         WHERE status IN ('starting', 'start_unknown', 'running', 'interrupt_requested')`,
      )
      .run(now);

    const lastSeqBySession = new Map<string, number>();
    for (const [sessionId, threadId] of sessionsById) {
      const event = this.makeRecoveryEvent({
        sessionId,
        threadId,
        occurredAt: now,
        type: "session.status",
        payload: { status: "interrupted", reason: "runner_restart" },
      });
      this.insertRecoveryEvent(event);
      lastSeqBySession.set(sessionId, event.seq);
    }

    const unfinished = this.db
      .prepare(
        `SELECT session_id,thread_id,payload_json FROM event WHERE type='run.fact' AND seq IN (SELECT MAX(seq) FROM event WHERE type='run.fact' GROUP BY session_id,json_extract(payload_json,'$.runId'))`,
      )
      .all();
    for (const row of unfinished) {
      const fact: unknown = JSON.parse(text(row, "payload_json"));
      if (!isRunFact(fact)) throw new Error("invalid_run_fact");
      if (runEnded(fact)) continue;
      const { runId, revisionId, hash, index } = fact;
      const event = this.makeRecoveryEvent({
        sessionId: text(row, "session_id"),
        threadId: text(row, "thread_id"),
        occurredAt: now,
        type: "run.fact",
        payload: {
          runId,
          revisionId,
          hash,
          index: index + 1,
          state: "interrupted",
          detail: "runner_restart",
        },
      });
      this.insertRecoveryEvent(event);
    }
    const missing = this.db
      .prepare(
        `SELECT e.session_id,e.thread_id,e.payload_json FROM event e WHERE e.type='run.fact' AND json_extract(e.payload_json,'$.stepId') IS NULL AND json_extract(e.payload_json,'$.state') IN ('completed','failed','cancelled','interrupted') AND NOT EXISTS (SELECT 1 FROM event g WHERE g.type IN ('workflow.graph','workflow.unavailable') AND g.session_id=e.session_id AND json_extract(g.payload_json,'$.runId')=json_extract(e.payload_json,'$.runId'))`,
      )
      .all();
    for (const row of missing) {
      const sessionId = text(row, "session_id");
      const fact: unknown = JSON.parse(text(row, "payload_json"));
      if (!isRunFact(fact)) throw new Error("invalid_run_fact");
      const result = workflowEvent(fact, () =>
        projectWorkflow(this.db, sessionId, fact.runId),
      );
      this.insertRecoveryEvent(
        this.makeRecoveryEvent({
          sessionId,
          threadId: text(row, "thread_id"),
          occurredAt: now,
          ...result,
        }),
      );
    }
    // A workflow is already terminal when its background reporter starts.
    // Recover that observation independently, even for an idle conversation.
    const lostReporters = this.db
      .prepare(
        `
      SELECT b.session_id, b.thread_id, b.payload_json FROM event b
      WHERE b.type='agent.observed' AND json_extract(b.payload_json,'$.kind')='reporter'
        AND json_extract(b.payload_json,'$.phase')='bound'
        AND NOT EXISTS (SELECT 1 FROM event e
          WHERE e.session_id=b.session_id AND e.thread_id=b.thread_id AND e.seq>b.seq
            AND (e.type='workflow.assessed' OR (e.type='agent.observed'
              AND json_extract(e.payload_json,'$.kind')='reporter'
              AND json_extract(e.payload_json,'$.phase')='detached'
              AND json_extract(e.payload_json,'$.nativeThread')=json_extract(b.payload_json,'$.nativeThread')
              AND json_extract(e.payload_json,'$.nativeTurn')=json_extract(b.payload_json,'$.nativeTurn')))
            AND json_extract(e.payload_json,'$.runId')=json_extract(b.payload_json,'$.runId')
            AND json_extract(e.payload_json,'$.revisionId')=json_extract(b.payload_json,'$.revisionId')
            AND json_extract(e.payload_json,'$.hash')=json_extract(b.payload_json,'$.hash')
            AND json_extract(e.payload_json,'$.model')=json_extract(b.payload_json,'$.model'))`,
      )
      .all();
    for (const row of lostReporters) {
      const binding: unknown = JSON.parse(text(row, "payload_json"));
      if (
        !isObservation(binding) ||
        binding.kind !== "reporter" ||
        binding.phase !== "bound"
      )
        throw new Error("invalid_reporter_binding");
      this.insertRecoveryEvent(
        this.makeRecoveryEvent({
          sessionId: text(row, "session_id"),
          threadId: text(row, "thread_id"),
          occurredAt: now,
          type: "agent.observed",
          payload: { ...binding, phase: "detached" },
        }),
      );
    }
    const pendingApprovals = this.db
      .prepare(
        `SELECT approval_id, session_id, thread_id, turn_id, item_id, expires_at, status
         FROM approval WHERE status IN ('requested','sending')`,
      )
      .all();
    for (const approval of pendingApprovals) {
      const approvalId = text(approval, "approval_id");
      const status = approval.status === "sending" ? "unknown" : "expired";
      const sessionId = text(approval, "session_id");
      const threadId = text(approval, "thread_id");
      const request = this.db
        .prepare(
          `SELECT payload_json FROM event
           WHERE session_id = ? AND type = 'approval.requested'
             AND json_extract(payload_json, '$.approvalId') = ?
           ORDER BY seq DESC LIMIT 1`,
        )
        .get(sessionId, approvalId);
      if (!request) throw new Error("persistence_approval_event_missing");
      const requestedPayload = JSON.parse(
        text(request, "payload_json"),
      ) as unknown;
      if (!isRecord(requestedPayload))
        throw new Error("persistence_approval_event_invalid");
      const event = this.makeRecoveryEvent({
        sessionId,
        threadId,
        turnId: text(approval, "turn_id"),
        itemId: text(approval, "item_id"),
        occurredAt: now,
        type: "approval.resolved",
        payload: { ...requestedPayload, status, occurredAt: now },
      });
      this.insertRecoveryEvent(event);
      lastSeqBySession.set(sessionId, event.seq);
      this.db
        .prepare(
          `UPDATE approval SET status = ?, occurred_at = ?
           WHERE approval_id = ? AND status IN ('requested', 'sending')`,
        )
        .run(status, now, approvalId);
    }

    for (const [sessionId, threadId] of sessionsById) {
      const latestEventSeq = lastSeqBySession.get(sessionId);
      if (latestEventSeq === undefined)
        throw new Error("persistence_recovery_snapshot_missing_event");
      this.projection.saveSnapshotInTransaction(
        sessionId,
        threadId,
        latestEventSeq,
        {
          status: "interrupted",
          activeTurnId: null,
        },
      );
    }
    return sessions.length;
  }

  private makeRecoveryEvent(input: {
    sessionId: string;
    threadId: string;
    turnId?: string;
    itemId?: string;
    occurredAt: string;
    type: CoraxEvent["type"];
    payload: Record<string, unknown>;
  }): CoraxEvent {
    return {
      version: 1,
      eventId: randomUUID(),
      seq: this.latestSequence() + 1,
      type: input.type,
      sessionId: input.sessionId,
      threadId: input.threadId,
      turnId: input.turnId,
      itemId: input.itemId,
      occurredAt: input.occurredAt,
      payload: input.payload,
    };
  }

  private insertRecoveryEvent(event: CoraxEvent): void {
    if (!isCoraxEvent(event))
      throw new Error("persistence_invalid_recovery_event");
    if (!event.threadId) throw new Error("persistence_recovery_thread_missing");
    this.db
      .prepare(
        `INSERT INTO event
           (event_id, stream_key, seq, session_id, thread_id, turn_id, item_id, type, payload_json, occurred_at)
         VALUES (?, 'runner', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.eventId,
        event.seq,
        event.sessionId,
        event.threadId,
        event.turnId ?? null,
        event.itemId ?? null,
        event.type,
        boundedJson(event.payload, "event_payload"),
        event.occurredAt,
      );
  }
}
