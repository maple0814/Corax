import { fixtureLink } from "./fixtures/filesystem-link.js";
import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  rmSync,
  readFileSync,
  writeFileSync,
  statSync,
  existsSync,
  linkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SqliteStore } from "../src/persistence/sqlite-store.js";
import {
  workspaceDatabasePath,
  legacyWorkspaceDatabasePath,
} from "../src/persistence/session-repository.js";
import { migrateWorkspaceHistory } from "../src/persistence/workspace-migration.js";

function fixture(t: test.TestContext) {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-local-migration-")),
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const source = legacyWorkspaceDatabasePath(root, workspace);
  const target = workspaceDatabasePath(root, workspace);
  const store = new SqliteStore(source);
  const now = new Date().toISOString();
  store.saveSession({
    id: "retained",
    threadId: "logical",
    workspace,
    status: "idle",
    createdAt: now,
    updatedAt: now,
    contextSnapshot: {},
  });
  store.appendEvent({
    version: 1,
    eventId: "retained-event",
    seq: 1,
    sessionId: "retained",
    threadId: "logical",
    occurredAt: now,
    type: "session.status",
    payload: { status: "idle" },
  });
  return { root, workspace, source, target, store };
}
test("workspace migration snapshots committed WAL, retains legacy data and never overwrites newer local conversations", (t) => {
  const f = fixture(t);
  const registered: string[] = [];
  migrateWorkspaceHistory(f.source, f.target, (path) => registered.push(path));
  assert.equal(registered[0], f.target + ".migration.json");
  assert.equal(registered.length, 3);
  assert.equal(f.store.listEvents("retained", 0).events.length, 1);
  f.store.close();
  const migrated = new SqliteStore(f.target);
  assert.equal(
    migrated.listEvents("retained", 0).events[0].eventId,
    "retained-event",
  );
  migrated.appendEvent({
    version: 1,
    eventId: "new-event",
    seq: 2,
    sessionId: "retained",
    threadId: "logical",
    occurredAt: new Date().toISOString(),
    type: "session.status",
    payload: { status: "idle" },
  });
  migrated.close();
  migrateWorkspaceHistory(f.source, f.target, () => {
    throw new Error("must not recopy");
  });
  const reopened = new SqliteStore(f.target);
  assert.equal(reopened.latestSequence(), 2);
  reopened.close();
  const receipt = JSON.parse(
    readFileSync(f.target + ".migration.json", "utf8"),
  );
  assert.equal(receipt.status, "created");
  assert.match(receipt.sha256, /^[a-f0-9]{64}$/);
});
test("a damaged completed migration receipt fails closed before reusing the target", (t) => {
  const f = fixture(t);
  try {
    migrateWorkspaceHistory(f.source, f.target, () => {});
    const receiptPath = f.target + ".migration.json";
    const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
    receipt.sha256 = "damaged";
    writeFileSync(receiptPath, JSON.stringify(receipt));
    assert.throws(
      () => migrateWorkspaceHistory(f.source, f.target, () => {}),
      /history_migration_identity/,
    );
  } finally {
    f.store.close();
  }
});
test("a live legacy Runner prevents migration", (t) => {
  const f = fixture(t);
  f.store.recordRunnerProcess("dev-live", process.pid, {}, "running");
  assert.throws(
    () => migrateWorkspaceHistory(f.source, f.target, () => {}),
    /persistence_runner_already_active/,
  );
  f.store.close();
});

function interrupted(f: ReturnType<typeof fixture>) {
  let stage = "";
  assert.throws(
    () =>
      migrateWorkspaceHistory(f.source, f.target, (path) => {
        if (path.endsWith(".sqlite.json")) {
          stage = path.slice(0, -5);
          writeFileSync(stage, "partial SQLite snapshot", {
            flag: "wx",
            mode: 0o600,
          });
          throw new Error("simulated_snapshot_interruption");
        }
      }),
    /simulated_snapshot_interruption/,
  );
  assert.equal(statSync(f.target).size, 0);
  assert(stage && existsSync(stage));
  return stage;
}

test("interrupted staging retains its asset while a retry publishes a complete snapshot", (t) => {
  const f = fixture(t);
  const stage = interrupted(f);
  migrateWorkspaceHistory(f.source, f.target, () => {});
  assert.equal(readFileSync(stage, "utf8"), "partial SQLite snapshot");
  const copy = new SqliteStore(f.target);
  assert.equal(
    copy.listEvents("retained", 0).events[0].eventId,
    "retained-event",
  );
  copy.close();
  f.store.close();
});

test("a planned copy detects row edits even when event counts and sequence stay unchanged", (t) => {
  const f = fixture(t);
  interrupted(f);
  const before = f.store.findSession(f.workspace, "retained")!;
  f.store.saveSession({
    ...before,
    status: "failed",
    contextSnapshot: {},
  });
  assert.equal(f.store.latestSequence(), 1);
  assert.throws(
    () => migrateWorkspaceHistory(f.source, f.target, () => {}),
    /history_migration_source_changed/,
  );
  assert.equal(statSync(f.target).size, 0);
  f.store.close();
});

test("a missing published target is reported instead of silently creating an empty conversation store", (t) => {
  const f = fixture(t);
  migrateWorkspaceHistory(f.source, f.target, () => {});
  rmSync(f.target);
  assert.throws(
    () => migrateWorkspaceHistory(f.source, f.target, () => {}),
    /history_migration_target_missing/,
  );
  assert.equal(existsSync(f.target), false);
  assert.equal(f.store.listEvents("retained", 0).events.length, 1);
  f.store.close();
});

test("a non-empty target without a migration receipt fails closed when a legacy source exists", (t) => {
  const f = fixture(t);
  const targetBytes = Buffer.from("unregistered target");
  mkdirSync(dirname(f.target), { recursive: true });
  writeFileSync(f.target, targetBytes, { mode: 0o600 });
  const registered: string[] = [];
  assert.throws(
    () =>
      migrateWorkspaceHistory(f.source, f.target, (path) =>
        registered.push(path),
      ),
    /history_migration_target_unregistered/,
  );
  assert.deepEqual(readFileSync(f.target), targetBytes);
  assert.deepEqual(registered, []);
  assert.equal(f.store.listEvents("retained", 0).events.length, 1);
  f.store.close();
});

test("a planned receipt completes after the published target survived a crash", (t) => {
  const f = fixture(t);
  try {
    migrateWorkspaceHistory(f.source, f.target, () => {});
    const targetBytes = readFileSync(f.target);
    const receiptPath = f.target + ".migration.json";
    const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
    receipt.status = "planned";
    delete receipt.sha256;
    writeFileSync(receiptPath, JSON.stringify(receipt));

    migrateWorkspaceHistory(f.source, f.target, () => {});

    assert.deepEqual(readFileSync(f.target), targetBytes);
    const completed = JSON.parse(readFileSync(receiptPath, "utf8"));
    assert.equal(completed.status, "created");
    assert.match(completed.sha256, /^[a-f0-9]{64}$/);
  } finally {
    f.store.close();
  }
});

test("a planned receipt rejects a published target outside the recorded boundary", (t) => {
  const f = fixture(t);
  try {
    migrateWorkspaceHistory(f.source, f.target, () => {});
    const receiptPath = f.target + ".migration.json";
    const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
    receipt.status = "planned";
    delete receipt.sha256;
    writeFileSync(receiptPath, JSON.stringify(receipt));

    const target = new SqliteStore(f.target);
    target.appendEvent({
      version: 1,
      eventId: "outside-recorded-boundary",
      seq: 2,
      sessionId: "retained",
      threadId: "logical",
      occurredAt: new Date().toISOString(),
      type: "session.status",
      payload: { status: "idle" },
    });
    target.close();
    const targetBytes = readFileSync(f.target);

    assert.throws(
      () => migrateWorkspaceHistory(f.source, f.target, () => {}),
      /history_migration_boundary/,
    );
    assert.deepEqual(readFileSync(f.target), targetBytes);
    assert.equal(
      JSON.parse(readFileSync(receiptPath, "utf8")).status,
      "planned",
    );
  } finally {
    f.store.close();
  }
});

test("an existing current target remains usable when no legacy source exists", (t) => {
  const f = fixture(t);
  f.store.close();
  rmSync(f.source);
  const targetBytes = Buffer.from("current target");
  mkdirSync(dirname(f.target), { recursive: true });
  writeFileSync(f.target, targetBytes, { mode: 0o600 });
  assert.doesNotThrow(() =>
    migrateWorkspaceHistory(f.source, f.target, () => {
      throw new Error("must not register an absent-source migration");
    }),
  );
  assert.deepEqual(readFileSync(f.target), targetBytes);
});

test("a symlink target is rejected even when no legacy source exists", (t) => {
  const f = fixture(t);
  f.store.close();
  rmSync(f.source);
  const actual = join(f.root, "actual.sqlite");
  writeFileSync(actual, "current target");
  mkdirSync(dirname(f.target), { recursive: true });
  fixtureLink(actual, f.target);
  assert.throws(
    () => migrateWorkspaceHistory(f.source, f.target, () => {}),
    /history_migration_asset/,
  );
  assert.equal(readFileSync(actual, "utf8"), "current target");
});

test("a hard-linked target is rejected when no legacy source exists", (t) => {
  const f = fixture(t);
  f.store.close();
  rmSync(f.source, { force: true });
  const actual = join(f.root, "actual.sqlite");
  const targetBytes = Buffer.from("current target");
  writeFileSync(actual, targetBytes, { mode: 0o600 });
  mkdirSync(dirname(f.target), { recursive: true });
  linkSync(actual, f.target);
  const registered: string[] = [];

  assert.throws(
    () =>
      migrateWorkspaceHistory(f.source, f.target, (path) =>
        registered.push(path),
      ),
    /history_migration_asset/,
  );
  assert.deepEqual(readFileSync(actual), targetBytes);
  assert.deepEqual(readFileSync(f.target), targetBytes);
  assert.deepEqual(registered, []);
});

for (const linkType of ["symbolic", "hard"] as const)
  test(`a ${linkType}-linked completed receipt fails closed before target reuse`, (t) => {
    const f = fixture(t);
    try {
      migrateWorkspaceHistory(f.source, f.target, () => {});
      const receiptPath = f.target + ".migration.json";
      const receiptBytes = readFileSync(receiptPath);
      const receiptCopy = join(f.root, "receipt-copy.json");
      const sourceBytes = readFileSync(f.source);
      const targetBytes = readFileSync(f.target);
      writeFileSync(receiptCopy, receiptBytes, { mode: 0o600 });
      rmSync(receiptPath);
      let retained = receiptPath;
      if (linkType === "symbolic")
        retained = fixtureLink(receiptCopy, receiptPath);
      else linkSync(receiptCopy, receiptPath);
      const registered: string[] = [];

      assert.throws(
        () =>
          migrateWorkspaceHistory(f.source, f.target, (path) =>
            registered.push(path),
          ),
        /history_migration_asset/,
      );
      assert.deepEqual(readFileSync(f.source), sourceBytes);
      assert.deepEqual(readFileSync(f.target), targetBytes);
      assert.deepEqual(readFileSync(retained), receiptBytes);
      assert.deepEqual(readFileSync(receiptCopy), receiptBytes);
      assert.deepEqual(registered, []);
    } finally {
      f.store.close();
    }
  });
