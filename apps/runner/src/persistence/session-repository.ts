import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import type { SessionSummary, SessionStatus } from "@corax/protocol";
import { text, boundedJson } from "./sqlite-values.js";
import type {
  PersistedApproval,
  PersistedTurn,
  PersistedSession,
} from "./store-port.js";
import type { EventProjectionWriter } from "./event-projection.js";
function makeWorkspaceId(workspace: string): string {
  return `workspace-${createHash("sha256")
    .update(canonicalWorkspacePath(workspace))
    .digest("hex")
    .slice(0, 32)}`;
}

function canonicalWorkspacePath(workspace: string): string {
  let canonical: string;
  try {
    canonical = realpathSync(resolve(workspace));
  } catch (error) {
    throw new Error("persistence_workspace_unresolvable", { cause: error });
  }
  return process.platform === "win32" ? canonical.toLowerCase() : canonical;
}

export function workspaceDatabasePath(
  projectRoot: string,
  workspace: string,
): string {
  const workspaceId = makeWorkspaceId(workspace);
  return join(projectRoot, ".corax", "data", workspaceId, "history.sqlite");
}

export class SessionRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly projection: EventProjectionWriter,
    private readonly latestSequence: () => number,
  ) {}
  saveSession(session: PersistedSession): void {
    const canonicalWorkspace = canonicalWorkspacePath(session.workspace);
    const workspaceId = makeWorkspaceId(canonicalWorkspace);
    const now = session.updatedAt;
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db
        .prepare(
          `INSERT INTO workspace (workspace_id, canonical_path, identity, display_name, created_at, last_opened_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(workspace_id) DO UPDATE SET last_opened_at = excluded.last_opened_at`,
        )
        .run(
          workspaceId,
          canonicalWorkspace,
          workspaceId,
          canonicalWorkspace,
          session.createdAt,
          now,
        );
      const existing = this.db
        .prepare(
          "SELECT c.workspace_id, t.codex_thread_id FROM conversation c JOIN thread t ON t.conversation_id = c.conversation_id WHERE c.conversation_id = ?",
        )
        .get(session.id);
      if (
        existing &&
        (existing.workspace_id !== workspaceId ||
          existing.codex_thread_id !== session.threadId)
      )
        throw new Error("persistence_session_scope_mismatch");
      this.db
        .prepare(
          `INSERT INTO conversation
             (conversation_id, workspace_id, status, context_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(conversation_id) DO UPDATE SET
             status = excluded.status,
             context_json = excluded.context_json,
             updated_at = excluded.updated_at`,
        )
        .run(
          session.id,
          workspaceId,
          session.status,
          boundedJson(session.contextSnapshot, "context"),
          session.createdAt,
          now,
        );
      this.db
        .prepare(
          `INSERT INTO thread (thread_id, conversation_id, codex_thread_id, workspace_identity, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(thread_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
        )
        .run(
          `${session.id}:thread`,
          session.id,
          session.threadId,
          workspaceId,
          session.status,
          session.createdAt,
          now,
        );
      this.projection.saveSnapshotInTransaction(
        session.id,
        session.threadId,
        this.latestSequence(),
        {
          status: session.status,
          activeTurnId: session.activeTurnId ?? null,
          lastTerminalTurnId: session.lastTerminalTurnId ?? null,
        },
      );
      this.db.exec("COMMIT;");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  listSessions(workspace: string): SessionSummary[] {
    const canonicalWorkspace = canonicalWorkspacePath(workspace);
    const workspaceId = makeWorkspaceId(canonicalWorkspace);
    const rows = this.db
      .prepare(
        `SELECT c.conversation_id, t.codex_thread_id, c.status, c.created_at, c.updated_at
         FROM conversation c JOIN thread t ON t.conversation_id = c.conversation_id
         JOIN workspace w ON w.workspace_id = c.workspace_id
         WHERE c.workspace_id = ? AND w.canonical_path = ? AND w.identity = t.workspace_identity AND w.identity = c.workspace_id
         ORDER BY c.updated_at DESC, c.rowid DESC LIMIT 128`,
      )
      .all(workspaceId, canonicalWorkspace);
    return rows.map((row) => ({
      id: text(row, "conversation_id"),
      threadId: text(row, "codex_thread_id"),
      workspace: canonicalWorkspace,
      status: text(row, "status") as SessionStatus,
      createdAt: text(row, "created_at"),
      updatedAt: text(row, "updated_at"),
    }));
  }

  saveTurn(turn: PersistedTurn): void {
    this.db
      .prepare(
        `INSERT INTO turn (turn_id, thread_id, status, started_at, ended_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(turn_id) DO UPDATE SET status = excluded.status,
           ended_at = COALESCE(excluded.ended_at, turn.ended_at)`,
      )
      .run(
        turn.turnId,
        `${turn.sessionId}:thread`,
        turn.status,
        turn.startedAt,
        turn.endedAt ?? null,
      );
  }

  saveApproval(approval: PersistedApproval): void {
    this.insertApproval(approval);
  }

  private insertApproval(approval: PersistedApproval): void {
    const owner = this.db
      .prepare(
        `SELECT 1 AS present FROM conversation c
         JOIN thread t ON t.conversation_id = c.conversation_id
         WHERE c.conversation_id = ? AND t.codex_thread_id = ?`,
      )
      .get(approval.sessionId, approval.threadId);
    if (!owner) throw new Error("persistence_approval_scope_mismatch");
    this.db
      .prepare(
        `INSERT INTO approval
          (approval_id, session_id, thread_id, turn_id, item_id, status, decision, occurred_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(approval_id) DO UPDATE SET status = excluded.status, decision = excluded.decision, occurred_at = excluded.occurred_at`,
      )
      .run(
        approval.approvalId,
        approval.sessionId,
        approval.threadId,
        approval.turnId,
        approval.itemId,
        approval.status,
        approval.decision ?? null,
        approval.occurredAt,
        approval.expiresAt,
      );
  }

  saveSnapshot(
    sessionId: string,
    threadId: string,
    lastSeq: number,
    state: Record<string, unknown>,
  ): void {
    this.projection.saveSnapshotInTransaction(
      sessionId,
      threadId,
      lastSeq,
      state,
    );
  }
}
