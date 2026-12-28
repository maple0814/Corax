import type { DatabaseSync } from "node:sqlite";
import { integer } from "./sqlite-values.js";
import { migrateBindings } from "./agent-bindings.js";
import { assertRunnerStopped } from "./runner-owner.js";
export const SCHEMA_VERSION = 4;
export class SchemaMigrations {
  constructor(
    private readonly db: DatabaseSync,
    private readonly backup: () => void,
  ) {}
  apply(): void {
    // Detect other commits throughout inspection and backup, not just while
    // writing the snapshot. Metadata creation belongs to the transaction too.
    const checkpoint = this.db
      .prepare("PRAGMA data_version")
      .get()?.data_version;
    if (typeof checkpoint !== "number")
      throw new Error("persistence_migration_race");
    const current = this.preflight();
    if (current < SCHEMA_VERSION) {
      if (current > 0) this.backupInactiveHistory();
      this.migrate(current, checkpoint);
    }
    this.verifySchema();
  }
  private preflight(): number {
    const table = this.db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations' COLLATE NOCASE",
      )
      .get();
    const current = table ? this.readVersion() : 0;
    if (
      !current &&
      this.db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE name <> 'schema_migrations' COLLATE NOCASE LIMIT 1",
        )
        .get()
    )
      throw new Error("persistence_schema_incomplete");
    return current;
  }
  private readVersion(): number {
    const row = this.db
      .prepare(
        "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
      )
      .get();
    const current = row ? integer(row, "version") : 0;
    if (current > SCHEMA_VERSION)
      throw new Error("persistence_schema_newer_than_runner");
    const versions = this.db
      .prepare("SELECT version FROM schema_migrations ORDER BY version")
      .all();
    if (versions.some((v, i) => v.version !== i + 1))
      throw new Error("persistence_schema_incomplete");
    return current;
  }
  private backupInactiveHistory(): void {
    for (const row of this.db
      .prepare("SELECT * FROM runner_process WHERE status='running'")
      .all()) {
      assertRunnerStopped(row);
    }
    this.backup();
  }
  private migrate(current: number, checkpoint: number): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (
        this.db.prepare("PRAGMA data_version").get()?.data_version !==
        checkpoint
      )
        throw new Error("persistence_migration_race");
      if (current < 1) this.migrateVersionOne();
      if (current < 2) this.migrateVersionTwo();
      if (current < 3) {
        migrateBindings(this.db);
        this.db
          .prepare("INSERT INTO schema_migrations VALUES (3,?)")
          .run(new Date().toISOString());
      }
      if (current < 4) {
        this.migrateVersionFour();
        this.db
          .prepare("INSERT INTO schema_migrations VALUES (4,?)")
          .run(new Date().toISOString());
      }
      this.verifySchema();
      if (this.db.prepare("PRAGMA foreign_key_check").get())
        throw new Error("persistence_schema_incomplete");
      this.db.exec("COMMIT");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private migrateVersionOne(): void {
    this.db.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY,
          applied_at TEXT NOT NULL
        );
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
  }

  private migrateVersionTwo(): void {
    this.db.exec("ALTER TABLE runner_process ADD COLUMN runner_pid INTEGER;");
    this.db
      .prepare(
        "INSERT INTO schema_migrations(version, applied_at) VALUES (2, ?)",
      )
      .run(new Date().toISOString());
  }

  private migrateVersionFour(): void {
    this.db.exec(`
      ALTER TABLE conversation
        ADD COLUMN title TEXT CHECK(title IS NULL OR length(title) <= 160);
      ALTER TABLE conversation
        ADD COLUMN title_origin TEXT
        CHECK(title_origin IS NULL OR title_origin IN ('generated', 'user'));
    `);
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
      "agent_binding",
      "turn_receipt",
    ];
    const rows = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all();
    const actual = new Set(rows.map((row) => row.name));
    if (expected.some((name) => !actual.has(name)))
      throw new Error("persistence_schema_incomplete");
    const processColumns = this.db
      .prepare("PRAGMA table_info(runner_process)")
      .all();
    if (!processColumns.some((column) => column.name === "runner_pid"))
      throw new Error("persistence_schema_incomplete");
    this.db
      .prepare(
        "SELECT conversation_id,generation,workspace_id,instance_id,native_id,state,persistence,head FROM agent_binding LIMIT 0",
      )
      .all();
    this.db
      .prepare(
        "SELECT conversation_id,message_id,fingerprint,turn_id FROM turn_receipt LIMIT 0",
      )
      .all();
    this.db
      .prepare("SELECT title,title_origin FROM conversation LIMIT 0")
      .all();
  }
}
