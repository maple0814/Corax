import type { DatabaseSync } from "node:sqlite";
import { integer } from "./sqlite-values.js";
const SCHEMA_VERSION = 2;
export class SchemaMigrations {
  constructor(private readonly db: DatabaseSync) {}
  apply(): void {
    this.migrate();
    this.verifySchema();
  }
  private migrate(): void {
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         version INTEGER PRIMARY KEY,
         applied_at TEXT NOT NULL
       );`,
    );
    const row = this.db
      .prepare(
        "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
      )
      .get();
    const current = row ? integer(row, "version") : 0;
    if (current > SCHEMA_VERSION)
      throw new Error("persistence_schema_newer_than_runner");
    if (current < 1) this.migrateVersionOne();
    if (current < 2) this.migrateVersionTwo();
  }

  private migrateVersionOne(): void {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS workspace (
          workspace_id TEXT PRIMARY KEY,
          canonical_path TEXT NOT NULL UNIQUE,
          identity TEXT NOT NULL,
          display_name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_opened_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS conversation (
          conversation_id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES workspace(workspace_id),
          status TEXT NOT NULL,
          context_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS thread (
          thread_id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL REFERENCES conversation(conversation_id),
          codex_thread_id TEXT NOT NULL UNIQUE,
          workspace_identity TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS turn (
          turn_id TEXT PRIMARY KEY,
          thread_id TEXT NOT NULL REFERENCES thread(thread_id),
          status TEXT NOT NULL,
          started_at TEXT NOT NULL,
          ended_at TEXT
        );
        CREATE TABLE IF NOT EXISTS event (
          event_id TEXT PRIMARY KEY,
          stream_key TEXT NOT NULL,
          seq INTEGER NOT NULL UNIQUE,
          session_id TEXT NOT NULL,
          thread_id TEXT,
          turn_id TEXT,
          item_id TEXT,
          type TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          occurred_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS event_session_seq ON event(session_id, seq);
        CREATE TABLE IF NOT EXISTS approval (
          approval_id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES conversation(conversation_id),
          thread_id TEXT NOT NULL REFERENCES thread(codex_thread_id),
          turn_id TEXT NOT NULL,
          item_id TEXT NOT NULL,
          status TEXT NOT NULL,
          decision TEXT,
          occurred_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS runner_process (
          instance_id TEXT PRIMARY KEY,
          identity_json TEXT NOT NULL,
          status TEXT NOT NULL,
          started_at TEXT NOT NULL,
          exited_at TEXT
        );
        CREATE TABLE IF NOT EXISTS snapshot (
          snapshot_id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL REFERENCES conversation(conversation_id),
          thread_id TEXT NOT NULL REFERENCES thread(thread_id),
          last_seq INTEGER NOT NULL,
          version INTEGER NOT NULL,
          state_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
      this.db
        .prepare(
          "INSERT INTO schema_migrations(version, applied_at) VALUES (1, ?)",
        )
        .run(new Date().toISOString());
      this.db.exec("COMMIT;");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  private migrateVersionTwo(): void {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.exec("ALTER TABLE runner_process ADD COLUMN runner_pid INTEGER;");
      this.db
        .prepare(
          "INSERT INTO schema_migrations(version, applied_at) VALUES (2, ?)",
        )
        .run(new Date().toISOString());
      this.db.exec("COMMIT;");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  private verifySchema(): void {
    const expected = [
      "workspace",
      "conversation",
      "thread",
      "turn",
      "event",
      "approval",
      "runner_process",
      "snapshot",
    ];
    const rows = this.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .all(...expected);
    const actual = new Set(rows.map((row) => row.name));
    if (expected.some((name) => !actual.has(name)))
      throw new Error("persistence_schema_incomplete");
    const processColumns = this.db
      .prepare("PRAGMA table_info(runner_process)")
      .all();
    if (!processColumns.some((column) => column.name === "runner_pid"))
      throw new Error("persistence_schema_incomplete");
  }
}
