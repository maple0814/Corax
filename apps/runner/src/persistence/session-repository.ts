import { boardRunReader } from "./board-run.js";
import { workspacePathKey } from "../workspace/path-key.js";
import { readMarks, organizationQuery } from "./session-marks.js";
import { questionTitle } from "./question-title.js";
import { decodeEventRow } from "./event-row.js";
import type { DatabaseSync } from "node:sqlite";
import { searchMessages } from "./message-search.js";
import { readTranscriptPage } from "./transcript-history.js";
import { AgentBindings } from "./agent-bindings.js";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  isSessionTitle,
  type SessionSummary,
  type SessionStatus,
} from "@corax/protocol";
import { text, optionalText, boundedJson } from "./sqlite-values.js";
import type {
  PersistedApproval,
  PersistedTurn,
  PersistedSession,
} from "./store-port.js";
import type { EventProjectionWriter } from "./event-projection.js";
// Persist the same key across restarts, but keep the filesystem spelling for
// session summaries, search results and the running CLI.
function workspaceIdentity(workspace: string) {
  let path: string;
  try {
    path = realpathSync(resolve(workspace));
  } catch (error) {
    throw new Error("persistence_workspace_unresolvable", { cause: error });
  }
  const canonical = workspacePathKey(path);
  const id =
    "workspace-" +
    createHash("sha256").update(canonical).digest("hex").slice(0, 32);
  return { path, canonical, id };
}

export function makeWorkspaceId(workspace: string): string {
  return workspaceIdentity(workspace).id;
}

function coraxDataRoot(projectRoot: string): string {
  const root = resolve(projectRoot);
  return basename(root) === ".corax"
    ? join(root, "data")
    : join(root, ".corax", "data");
}

/**
 * Application-owned settings live below the Corax root. They must not be
 * derived from a workspace history path because Provider identity is shared
 * when the user changes workspaces.
 */
export function providerDatabasePath(projectRoot: string): string {
  return join(coraxDataRoot(projectRoot), "providers", "settings.sqlite");
}

export function workspaceDatabasePath(
  projectRoot: string,
  workspace = projectRoot,
): string {
  const root = resolve(projectRoot);
  const dataRoot =
    basename(root) === ".corax" ? root : join(workspace, ".corax");
  return join(dataRoot, "data", makeWorkspaceId(workspace), "history.sqlite");
}

export function legacyWorkspaceDatabasePath(
  projectRoot: string,
  workspace: string,
): string {
  const workspaceId = makeWorkspaceId(workspace);
  const root = resolve(projectRoot);
  const dataRoot = basename(root) === ".corax" ? root : join(root, ".corax");
  return join(dataRoot, "data", workspaceId, "history.sqlite");
}

export class SessionRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly projection: EventProjectionWriter,
    private readonly latestSequence: () => number,
  ) {}
  saveSession(session: PersistedSession): void {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.saveInTransaction(session);
      this.db.exec("COMMIT;");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  saveInTransaction(session: PersistedSession, initial = false): void {
    if (!this.db.isTransaction)
      throw new Error("persistence_transaction_required");
    const { canonical: canonicalWorkspace, id: workspaceId } =
      workspaceIdentity(session.workspace);
    const now = session.updatedAt;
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
    if (initial && existing) throw new Error("binding_changed");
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
    if (session.binding) {
      if (session.binding.conversationId !== session.id)
        throw new Error("binding_invalid");
      new AgentBindings(this.db).add(session.binding);
    }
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
  }

  renameSession(
    workspace: string,
    sessionId: string,
    threadId: string,
    title: string,
  ): boolean {
    if (!isSessionTitle(title))
      throw new Error("persistence_invalid_session_title");
    const { canonical: canonicalWorkspace, id: workspaceId } =
      workspaceIdentity(workspace);
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const owner = this.db
        .prepare(
          `SELECT 1 AS present FROM conversation c
           JOIN thread t ON t.conversation_id = c.conversation_id
           JOIN workspace w ON w.workspace_id = c.workspace_id
           WHERE c.conversation_id = ? AND c.workspace_id = ?
             AND t.codex_thread_id = ? AND w.canonical_path = ?
             AND w.identity = c.workspace_id AND t.workspace_identity = w.identity`,
        )
        .get(sessionId, workspaceId, threadId, canonicalWorkspace);
      if (!owner) {
        this.db.exec("COMMIT;");
        return false;
      }
      const result = this.db
        .prepare(
          "UPDATE conversation SET title = ?, title_origin = 'user' WHERE conversation_id = ? AND workspace_id = ?",
        )
        .run(title, sessionId, workspaceId);
      this.db.exec("COMMIT;");
      return result.changes === 1;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  // The indexed lookup is also used for pre-title histories. Never use a
  // later question just because the original turn was stopped or failed.
  private firstTitle(sessionId: string, threadId: string) {
    const row = this.db
      .prepare(
        `SELECT event_id,seq,type,session_id,thread_id,turn_id,item_id,payload_json,occurred_at FROM event
      WHERE session_id=? AND thread_id=? AND type='message.created' ORDER BY seq LIMIT 1`,
      )
      .get(sessionId, threadId);
    if (!row) return;
    try {
      const event = decodeEventRow(row);
      if (event.payload.role !== "user") return;
      return questionTitle(event.payload.text);
    } catch {
      return;
    }
  }
  setGeneratedTitleInTransaction(sessionId: string, threadId: string): void {
    if (!this.db.isTransaction)
      throw new Error("persistence_transaction_required");
    if (
      !this.db
        .prepare(
          "SELECT 1 FROM conversation WHERE conversation_id=? AND title IS NULL",
        )
        .get(sessionId)
    )
      return;
    const title = this.firstTitle(sessionId, threadId);
    if (!title || !isSessionTitle(title)) return;
    this.db
      .prepare(
        `UPDATE conversation SET title = ?, title_origin = 'generated'
         WHERE conversation_id = ? AND title IS NULL
           AND EXISTS (
             SELECT 1 FROM thread t
             WHERE t.conversation_id = conversation.conversation_id
               AND t.codex_thread_id = ?
           )`,
      )
      .run(title, sessionId, threadId);
  }

  findSession(workspace: string, id: string): SessionSummary | undefined {
    return this.querySessions(
      workspace,
      " AND c.conversation_id = ?",
      [id],
      "LIMIT 1",
    )[0];
  }
  searchMessages(
    workspace: string,
    command: import("@corax/protocol").MessageSearchCommand,
  ) {
    const { path, canonical, id } = workspaceIdentity(workspace);
    const page = searchMessages(this.db, canonical, id, command);
    return { ...page, workspace: path };
  }
  transcriptPage(
    workspace: string,
    sessionId: string,
    threadId: string,
    beforeSeq?: number,
  ) {
    const { canonical, id: workspaceId } = workspaceIdentity(workspace);
    const owner = this.db
      .prepare(
        `SELECT 1 AS present FROM conversation c
         JOIN thread t ON t.conversation_id=c.conversation_id
         JOIN workspace w ON w.workspace_id=c.workspace_id
         WHERE c.conversation_id=? AND c.workspace_id=? AND c.status IS NOT NULL
           AND t.codex_thread_id=? AND w.canonical_path=?
           AND w.identity=c.workspace_id AND t.workspace_identity=w.identity`,
      )
      .get(sessionId, workspaceId, threadId, canonical);
    if (!owner) throw new Error("transcript_scope_mismatch");
    return readTranscriptPage(this.db, sessionId, threadId, beforeSeq);
  }
  listSessions(
    workspace: string,
    page?: import("@corax/protocol").SessionPage,
    shelf?: import("@corax/protocol").SessionShelf | "pinned",
    includeRuns = false,
  ): SessionSummary[] {
    return this.querySessions(
      workspace,
      page?.before
        ? " AND (c.updated_at < ? OR (c.updated_at = ? AND c.conversation_id < ?))"
        : "",
      page?.before
        ? [page.before.updatedAt, page.before.updatedAt, page.before.id]
        : [],
      `LIMIT ${page ? page.limit + 1 : 128}`,
      shelf,
      includeRuns,
    );
  }
  private querySessions(
    workspace: string,
    where: string,
    args: string[],
    limit: string,
    shelf?: import("@corax/protocol").SessionShelf | "pinned",
    includeRuns = false,
  ): SessionSummary[] {
    const { columns, join, filter } = organizationQuery(shelf);
    const {
      canonical: canonicalWorkspace,
      id: workspaceId,
      path,
    } = workspaceIdentity(workspace);
    const rows = this.db
      .prepare(
        `SELECT c.conversation_id, t.codex_thread_id, c.status, c.created_at, c.updated_at, c.title, c.title_origin${columns}
         FROM conversation c JOIN thread t ON t.conversation_id = c.conversation_id
         JOIN workspace w ON w.workspace_id = c.workspace_id ${join}
         WHERE c.workspace_id = ? AND w.canonical_path = ? AND w.identity = t.workspace_identity AND w.identity = c.workspace_id${filter}${where}
         ORDER BY c.updated_at DESC, c.conversation_id DESC ${limit}`,
      )
      .all(workspaceId, canonicalWorkspace, ...args);
    const recent =
      includeRuns && (shelf === "recent" || shelf === "pinned")
        ? boardRunReader(this.db)
        : undefined;
    return rows.map((row) => {
      const boardRun = recent?.(
        text(row, "conversation_id"),
        text(row, "codex_thread_id"),
      );
      const stored = optionalText(row, "title");
      if (stored !== undefined && !isSessionTitle(stored))
        throw new Error("persistence_invalid_session_title");
      const title =
        stored === undefined
          ? this.firstTitle(
              text(row, "conversation_id"),
              text(row, "codex_thread_id"),
            )
          : row.title_origin === "generated"
            ? questionTitle(stored)
            : stored;
      return {
        ...(boardRun ? { boardRun } : {}),
        id: text(row, "conversation_id"),
        threadId: text(row, "codex_thread_id"),
        workspace: path,
        status: text(row, "status") as SessionStatus,
        createdAt: text(row, "created_at"),
        updatedAt: text(row, "updated_at"),
        ...(title === undefined ? {} : { title }),
        ...(shelf
          ? {
              ...(shelf === "outcomes" || shelf === "reviews"
                ? {
                    inbox: {
                      kind: row.review_id
                        ? ("review" as const)
                        : row.failed_run
                          ? ("run" as const)
                          : row.status === "failed"
                            ? ("failure" as const)
                            : ("unread" as const),
                      ref: String(
                        row.review_id ??
                          row.failed_run ??
                          row.failed_turn ??
                          (row.status === "failed"
                            ? row.conversation_id
                            : row.unread_seq),
                      ),
                      total: Number(row.inbox_total),
                    },
                  }
                : {}),
              hasDraft: row.has_draft === 1,
              ...(row.unread_seq == null
                ? {}
                : { unreadSeq: Number(row.unread_seq) }),
              marks: readMarks(
                row.organization == null
                  ? undefined
                  : JSON.parse(text(row, "organization")),
                text(row, "codex_thread_id"),
              ),
            }
          : {}),
      };
    });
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
