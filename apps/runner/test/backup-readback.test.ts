import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  truncateSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync, StatementSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { fileDigest } from "../src/persistence/backup.js";
import { SqliteStore } from "../src/persistence/sqlite-store.js";

function fixture(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-snapshot-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "history.sqlite");
  new SqliteStore(path).close();
  const before = new DatabaseSync(path);
  try {
    before.exec(`DROP TABLE agent_binding; DROP TABLE turn_receipt;
        ALTER TABLE conversation DROP COLUMN title_origin;
        ALTER TABLE conversation DROP COLUMN title;
        DELETE FROM schema_migrations WHERE version >= 3;
        INSERT INTO event(event_id,stream_key,seq,session_id,type,payload_json,occurred_at) VALUES('one','runner',1,'s','session.status','{}','now'),('two','runner',2,'s','session.status','{}','now');`);
  } finally {
    before.close();
  }
  return { root, path };
}

for (const fault of ["empty", "missing_event", "version"] as const) {
  test(`a structurally valid but ${fault} backup cannot authorize migration`, (t) => {
    const { root, path } = fixture(t);
    let checked = false;
    const run = StatementSync.prototype.run;
    const injection = t.mock.method(
      StatementSync.prototype,
      "run",
      function (this: StatementSync, ...args: Parameters<typeof run>) {
        const result = run.apply(this, args);
        if (this.sourceSQL !== "VACUUM INTO ?") return result;
        const snapshot = args[0];
        assert(
          typeof snapshot === "string" &&
            dirname(snapshot) === root &&
            snapshot !== path,
        );
        if (fault === "empty") truncateSync(snapshot, 0);
        const probe = new DatabaseSync(snapshot);
        try {
          if (fault === "missing_event")
            probe.exec("DELETE FROM event WHERE seq=1");
          if (fault === "version")
            probe.exec("DELETE FROM schema_migrations WHERE version=2");
          assert.equal(
            probe.prepare("PRAGMA integrity_check").get()?.integrity_check,
            "ok",
          );
          checked = true;
        } finally {
          probe.close();
        }
        return result;
      },
    );
    try {
      assert.throws(
        () => new SqliteStore(path).close(),
        (e) =>
          e instanceof Error &&
          e.message === "persistence_migration_failed" &&
          e.cause instanceof Error &&
          e.cause.message === "backup_failed",
      );
    } finally {
      injection.mock.restore();
    }
    assert(checked);
    const receipts = readdirSync(root).filter((s) =>
      s.endsWith(".sqlite.json"),
    );
    assert.equal(receipts.length, 1);
    const receipt = JSON.parse(readFileSync(join(root, receipts[0]), "utf8"));
    assert.equal(receipt.status, "failed");
    assert.equal(receipt.sha256, undefined);
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      assert.equal(
        db.prepare("SELECT max(version) AS v FROM schema_migrations").get()?.v,
        2,
      );
      assert.equal(db.prepare("SELECT count(*) AS n FROM event").get()?.n, 2);
    } finally {
      db.close();
    }
  });
}

for (const stage of ["before commit", "after commit"]) {
  test(`a restored DELETE-mode history retains a usable backup on failure ${stage}`, (t) => {
    const { path, root } = fixture(t);
    const late = stage === "before commit";
    const observer = new DatabaseSync(path);
    observer.exec("PRAGMA journal_mode=DELETE");
    if (late)
      observer.exec(
        `CREATE TRIGGER fail_v3 BEFORE INSERT ON schema_migrations WHEN NEW.version=3 BEGIN SELECT RAISE(ABORT,'write_failed'); END;`,
      );
    const original = fileDigest(path);
    const exec = DatabaseSync.prototype.exec;
    const hook = t.mock.method(
      DatabaseSync.prototype,
      "exec",
      function (this: DatabaseSync, sql: string) {
        exec.call(this, sql);
        // A second reader can prevent the exclusive journal-mode change only
        // after the v3 transaction has succeeded. Do not mock that SQLite error.
        if (!late && sql === "COMMIT")
          exec.call(observer, "BEGIN; SELECT * FROM event");
      },
    );
    try {
      assert.throws(
        () => new SqliteStore(path).close(),
        (e) =>
          e instanceof Error &&
          e.message === "persistence_migration_failed" &&
          e.cause instanceof Error &&
          (late
            ? e.cause.message === "write_failed"
            : "errcode" in e.cause && e.cause.errcode === 5),
      );
      if (late) assert.equal(fileDigest(path), original);
      else assert(observer.isTransaction);
      assert.equal(
        observer.prepare("PRAGMA journal_mode").get()?.journal_mode,
        "delete",
      );
      assert.equal(
        observer
          .prepare("SELECT max(version) AS v FROM schema_migrations")
          .get()?.v,
        late ? 2 : 4,
      );
    } finally {
      hook.mock.restore();
      observer.close();
    }
    const copies = () =>
      readdirSync(root).filter(
        (s) => s.startsWith("backup-") && s.endsWith(".sqlite"),
      );
    assert.equal(copies().length, 1);
    const copy = join(root, copies()[0]!);
    const receipt = JSON.parse(readFileSync(copy + ".json", "utf8"));
    assert.equal(receipt.status, "created");
    assert.equal(receipt.sha256, fileDigest(copy));
    const snapshot = new DatabaseSync(copy, { readOnly: true });
    try {
      assert.equal(
        snapshot
          .prepare("SELECT max(version) AS v FROM schema_migrations")
          .get()?.v,
        2,
      );
      assert.equal(
        snapshot.prepare("SELECT count(*) AS n FROM event").get()?.n,
        2,
      );
    } finally {
      snapshot.close();
    }
    if (!late) {
      const reopened = new SqliteStore(path);
      try {
        assert.equal(reopened.latestSequence(), 2);
      } finally {
        reopened.close();
      }
      assert.equal(copies().length, 1);
    }
  });
}
