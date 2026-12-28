import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  readdirSync,
  readFileSync,
  copyFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SqliteStore } from "../src/persistence/sqlite-store.js";
import { SchemaMigrations } from "../src/persistence/migrations.js";
import { backupHistory, fileDigest } from "../src/persistence/backup.js";

function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-f1-")));
  const path = join(root, "history.sqlite");
  const store = new SqliteStore(path);
  const now = new Date().toISOString();
  for (const status of ["idle", "interrupted", "running"] as const) {
    const sessionId = "conversation-" + status,
      threadId = "temporary-" + status,
      turnId = "turn-" + status;
    store.saveSession({
      id: sessionId,
      threadId,
      workspace: root,
      status,
      createdAt: now,
      updatedAt: now,
      contextSnapshot: {},
    });
    store.saveTurn({ sessionId, threadId, turnId, startedAt: now, status });
    store.appendEvent({
      version: 1,
      eventId: "event-" + status,
      seq: store.latestSequence() + 1,
      sessionId,
      threadId,
      occurredAt: now,
      type: "session.status",
      payload: { status },
    });
    if (status === "running")
      store.saveApproval({
        approvalId: "approval",
        sessionId,
        threadId,
        turnId,
        itemId: "item",
        status: "requested",
        occurredAt: now,
        expiresAt: now,
      });
  }
  store.close();
  const db = new DatabaseSync(path);
  db.exec(
    `DROP TABLE turn_receipt; DROP TABLE agent_binding;
     ALTER TABLE conversation DROP COLUMN title_origin;
     ALTER TABLE conversation DROP COLUMN title;
     DELETE FROM schema_migrations WHERE version >= 3;`,
  );
  db.close();
  return {
    path,
    root,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
function rows(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return [
      db
        .prepare(
          "SELECT conversation_id,workspace_id,status,context_json,created_at,updated_at FROM conversation ORDER BY rowid",
        )
        .all(),
      ...["event", "thread", "turn", "approval", "snapshot"].map((table) =>
        db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all(),
      ),
    ];
  } finally {
    db.close();
  }
}
test("v2 backup restores the old data, two cold opens preserve every row and never promote an ephemeral binding", () => {
  const { root, path, cleanup } = fixture();
  try {
    const before = rows(path);
    for (let i = 0; i < 2; i++) {
      const s = new SqliteStore(path);
      try {
        assert.equal(
          s.listSessions(root).every((session) => session.title === undefined),
          true,
        );
        const sessions = s.listSessions(root);
        assert.equal(sessions.length, 3);
        for (const session of sessions) {
          const b = s.bindings.latest(session.id);
          assert.equal(b?.nativeId, session.threadId);
          assert.equal(b?.state, "invalid");
          assert.equal(b?.generation, 1);
          assert.equal(b?.persistence, "legacy");
        }
      } finally {
        s.close();
      }
      assert.deepEqual(rows(path), before);
    }
    const backups = readdirSync(root).filter(
      (v) => v.startsWith("backup-") && v.endsWith(".sqlite"),
    );
    assert.equal(backups.length, 1);
    const backup = join(root, backups[0]!);
    const receipt = JSON.parse(readFileSync(backup + ".json", "utf8"));
    assert.equal(receipt.sha256, fileDigest(backup));
    assert.equal(receipt.owner, "user_data");
    const restored = join(root, "old-copy.sqlite");
    copyFileSync(backup, restored);
    assert.deepEqual(rows(restored), before);
    const old = new DatabaseSync(restored, { readOnly: true });
    assert.equal(
      old.prepare("SELECT MAX(version) AS v FROM schema_migrations").get()?.v,
      2,
    );
    old.close();
  } finally {
    cleanup();
  }
});
test("migration aborts on an unreadable backup, a live owner, or a late write failure; a newer schema fails closed", () => {
  const { path, cleanup } = fixture();
  try {
    const before = rows(path);
    const db = new DatabaseSync(path);
    try {
      assert.throws(
        () =>
          new SchemaMigrations(db, () => {
            throw new Error("backup_failed");
          }).apply(),
        /backup_failed/,
      );
      db.prepare(
        `INSERT INTO runner_process(instance_id,identity_json,status,started_at,runner_pid) VALUES('test','{}','running','now',?)`,
      ).run(process.pid);
      assert.throws(
        () => new SchemaMigrations(db, () => assert.fail()).apply(),
        /already_active/,
      );
      db.exec(
        `DELETE FROM runner_process; CREATE TRIGGER fail_v3 BEFORE INSERT ON schema_migrations WHEN NEW.version=3 BEGIN SELECT RAISE(ABORT,'write_failed'); END;`,
      );
      assert.throws(
        () => new SchemaMigrations(db, () => {}).apply(),
        /write_failed/,
      );
      assert.equal(
        db
          .prepare("SELECT name FROM sqlite_master WHERE name='agent_binding'")
          .get(),
        undefined,
      );
      db.exec("INSERT INTO schema_migrations VALUES(99,'now')");
      assert.throws(
        () => new SchemaMigrations(db, () => assert.fail()).apply(),
        /newer_than_runner/,
      );
    } finally {
      db.close();
    }
    assert.deepEqual(rows(path), before);
  } finally {
    cleanup();
  }
});

for (const [label, version, message] of [
  ["newer", 5, "persistence_schema_newer_than_runner"],
  ["incomplete", 3, "persistence_schema_incomplete"],
  ["unversioned", 0, "persistence_schema_incomplete"],
  ["empty version chain", 0, "persistence_schema_incomplete"],
] as const) {
  test(`${label} history is rejected before switching its journal or rewriting its receipt`, (t) => {
    const { path, root, cleanup } = fixture();
    t.after(cleanup);
    const db = new DatabaseSync(path);
    try {
      db.exec("PRAGMA journal_mode=DELETE;");
      if (label === "incomplete")
        db.exec("DELETE FROM schema_migrations WHERE version=2");
      if (label === "unversioned") db.exec("DROP TABLE schema_migrations");
      else if (label === "empty version chain")
        db.exec("DELETE FROM schema_migrations");
      else
        db.prepare("INSERT INTO schema_migrations VALUES (?, 'future')").run(
          version,
        );
    } finally {
      db.close();
    }
    const snapshot = () =>
      readdirSync(root)
        .sort()
        .map((file) => [file, fileDigest(join(root, file))]);
    const before = snapshot();
    assert.throws(
      () => new SqliteStore(path),
      (error) =>
        error instanceof Error &&
        error.message === "persistence_migration_failed" &&
        error.cause instanceof Error &&
        error.cause.message === message,
    );
    assert.deepEqual(snapshot(), before);
    const check = new DatabaseSync(path, { readOnly: true });
    try {
      assert.equal(
        check.prepare("PRAGMA journal_mode").get()?.journal_mode,
        "delete",
      );
    } finally {
      check.close();
    }
  });
}

test("a concurrent v2 commit during backup stops migration; retry snapshots the later WAL before upgrading", (t) => {
  const { path, root, cleanup } = fixture();
  t.after(cleanup);
  const owner = new DatabaseSync(path);
  const other = new DatabaseSync(path);
  try {
    other.exec(
      "PRAGMA wal_autocheckpoint=0; UPDATE turn SET ended_at='before_backup' WHERE status='idle'",
    );
    const before = rows(path);
    let first = "";
    assert.throws(
      () =>
        new SchemaMigrations(owner, () => {
          first = backupHistory(owner, path);
          other.exec(
            "UPDATE turn SET ended_at='after_backup' WHERE status='idle'",
          );
        }).apply(),
      /persistence_migration_race/,
    );
    assert.equal(owner.isTransaction, false);
    assert.equal(
      owner.prepare("SELECT MAX(version) AS v FROM schema_migrations").get()?.v,
      2,
    );
    assert.equal(
      owner
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE name IN ('agent_binding','turn_receipt')",
        )
        .get(),
      undefined,
    );
    const after = rows(path);
    assert.notDeepEqual(before, after);
    assert.deepEqual(rows(join(root, first)), before);
    let second = "";
    new SchemaMigrations(owner, () => {
      second = backupHistory(owner, path);
    }).apply();
    assert.notEqual(first, second);
    assert.deepEqual(rows(join(root, second)), after);
    assert.deepEqual(rows(path), after);
    assert.equal(
      owner.prepare("SELECT COUNT(*) AS n FROM agent_binding").get()?.n,
      3,
    );
    for (const name of [first, second]) {
      const receipt = JSON.parse(
        readFileSync(join(root, name + ".json"), "utf8"),
      );
      assert.equal(receipt.status, "created");
      assert.equal(receipt.sha256, fileDigest(join(root, name)));
    }
  } finally {
    other.close();
    owner.close();
  }
});
