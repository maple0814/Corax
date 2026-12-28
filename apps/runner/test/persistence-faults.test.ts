import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { SqliteStore } from "../src/persistence/sqlite-store.js";

test(
  "linked user data roots and WAL companions are rejected before opening SQLite",
  { skip: process.platform === "win32" },
  () => {
    const root = mkdtempSync(join(tmpdir(), "corax-history-links-"));
    const other = join(root, "other");
    const path = join(root, ".corax", "data", "workspace-1", "history.sqlite");
    try {
      mkdirSync(other);
      symlinkSync(other, join(root, ".corax"));
      assert.throws(
        () => new SqliteStore(path),
        /persistence_directory_unavailable/,
      );
      assert.equal(existsSync(join(other, "data")), false);
      rmSync(join(root, ".corax"));
      const store = new SqliteStore(path);
      store.close();
      const protectedFile = join(other, "external");
      writeFileSync(protectedFile, "keep");
      symlinkSync(protectedFile, `${path}-wal`);
      assert.throws(
        () => new SqliteStore(path),
        /persistence_asset_not_regular/,
      );
      assert.equal(readFileSync(protectedFile, "utf8"), "keep");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);

test("database corruption fails closed before Runner startup", () => {
  const root = mkdtempSync(join(tmpdir(), "corax-corrupt-db-test-"));
  const path = join(root, "data", "history.sqlite");
  try {
    mkdirSync(join(root, "data"), { recursive: true });
    const store = new SqliteStore(path);
    store.close();
    writeFileSync(path, "not-a-sqlite-database");
    assert.throws(() => new SqliteStore(path), /persistence_migration_failed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("SQLite page exhaustion rejects an event without advancing the stream", () => {
  const root = mkdtempSync(join(tmpdir(), "corax-disk-full-test-"));
  const path = join(root, "history.sqlite");
  try {
    const initial = new SqliteStore(path);
    const now = new Date().toISOString();
    initial.saveSession({
      id: "session-limited",
      threadId: "thread-limited",
      workspace: root,
      status: "idle",
      createdAt: now,
      updatedAt: now,
      contextSnapshot: {},
    });
    initial.close();
    const db = new DatabaseSync(path);
    const currentPageCount = db.prepare("PRAGMA page_count").get()?.page_count;
    db.close();
    if (typeof currentPageCount !== "number")
      throw new Error("SQLite page count unavailable");

    const limited = new SqliteStore(path, {
      maxPageCount: currentPageCount + 1,
    });
    assert.throws(
      () =>
        limited.appendEvent({
          version: 1,
          eventId: "event-too-large-for-database",
          seq: 1,
          type: "session.status",
          sessionId: "session-limited",
          threadId: "thread-limited",
          occurredAt: now,
          payload: { status: "idle", detail: "x".repeat(100_000) },
        }),
      /disk is full|database or disk is full/i,
    );
    assert.equal(limited.latestSequence(), 0);
    assert.equal(limited.listEvents("session-limited", 0).events.length, 0);
    limited.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("WAL checkpoint contention is reported while the database still closes", () => {
  const root = mkdtempSync(join(tmpdir(), "corax-checkpoint-busy-test-"));
  const path = join(root, "history.sqlite");
  const store = new SqliteStore(path);
  const now = new Date().toISOString();
  store.saveSession({
    id: "session-checkpoint",
    threadId: "thread-checkpoint",
    workspace: root,
    status: "idle",
    createdAt: now,
    updatedAt: now,
    contextSnapshot: {},
  });
  const reader = new DatabaseSync(path);
  try {
    reader.exec("BEGIN;");
    reader.prepare("SELECT conversation_id FROM conversation").get();
    store.appendEvent({
      version: 1,
      eventId: "event-checkpoint",
      seq: 1,
      type: "session.status",
      sessionId: "session-checkpoint",
      threadId: "thread-checkpoint",
      occurredAt: now,
      payload: { status: "idle" },
    });
    assert.throws(() => store.close(), /persistence_checkpoint_busy/);
    assert.doesNotThrow(() => store.close());
  } finally {
    if (reader.isTransaction) reader.exec("ROLLBACK;");
    reader.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("a concurrent Runner cannot claim an active workspace database", async () => {
  const root = mkdtempSync(join(tmpdir(), "corax-runner-lock-test-"));
  const path = join(root, "history.sqlite");
  const initial = new SqliteStore(path);
  initial.close();
  const moduleUrl = new URL(
    "../src/persistence/sqlite-store.ts",
    import.meta.url,
  ).href;
  const source = `import { SqliteStore } from ${JSON.stringify(moduleUrl)}; const store = new SqliteStore(process.argv[1]); store.claimRunnerProcess("runner-child", process.pid); process.stdout.write("ready\\n"); setInterval(() => {}, 1000);`;
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", source, path],
    { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] },
  );
  let childExited = false;
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Runner lock fixture did not start")),
        5_000,
      );
      child.stdout.on("data", (data: Buffer) => {
        if (!data.toString().includes("ready")) return;
        clearTimeout(timeout);
        resolve();
      });
      child.once("error", (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      child.once("exit", (code) => {
        clearTimeout(timeout);
        reject(new Error(`Runner lock fixture exited early (${code})`));
      });
    });
    const competing = new SqliteStore(path);
    assert.throws(
      () => competing.claimRunnerProcess("runner-parent", process.pid),
      /persistence_runner_already_active/,
    );
    competing.close();
    child.kill();
    await once(child, "exit");
    childExited = true;

    const recovered = new SqliteStore(path);
    assert.equal(recovered.claimRunnerProcess("runner-parent", process.pid), 0);
    recovered.recordRunnerProcess("runner-parent", process.pid, {}, "exited");
    recovered.close();
  } finally {
    if (!childExited && child.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
    rmSync(root, { recursive: true, force: true });
  }
});

test("failed version two migration rolls back the schema change", () => {
  const root = mkdtempSync(join(tmpdir(), "corax-migration-rollback-test-"));
  const path = join(root, "history.sqlite");
  try {
    const created = new SqliteStore(path);
    created.close();
    const db = new DatabaseSync(path);
    db.exec("ALTER TABLE runner_process DROP COLUMN runner_pid;");
    db.exec(
      "DROP TABLE agent_binding; DROP TABLE turn_receipt; ALTER TABLE conversation DROP COLUMN title_origin; ALTER TABLE conversation DROP COLUMN title; DELETE FROM schema_migrations WHERE version >= 2;",
    );
    db.exec(`
      CREATE TRIGGER reject_runner_pid_migration
      BEFORE INSERT ON schema_migrations WHEN NEW.version = 2
      BEGIN SELECT RAISE(ABORT, 'injected migration failure'); END;
    `);
    db.close();

    assert.throws(() => new SqliteStore(path), /persistence_migration_failed/);
    const verified = new DatabaseSync(path);
    const versions = verified
      .prepare("SELECT MAX(version) AS version FROM schema_migrations")
      .get();
    const columns = verified.prepare("PRAGMA table_info(runner_process)").all();
    assert.equal(versions?.version, 1);
    assert.equal(
      columns.some((column) => column.name === "runner_pid"),
      false,
    );
    verified.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
