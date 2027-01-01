import { fixtureLink } from "./fixtures/filesystem-link.js";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { fileDigest, verifyBackup } from "../src/persistence/backup.js";
import { SqliteStore } from "../src/persistence/sqlite-store.js";

function fixture(t: test.TestContext) {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-backup-verify-")),
  );
  const path = join(root, "history.sqlite");
  const store = new SqliteStore(path);
  const now = new Date().toISOString();
  store.saveSession({
    id: "session",
    threadId: "thread",
    workspace: root,
    status: "idle",
    createdAt: now,
    updatedAt: now,
    contextSnapshot: {},
  });
  store.appendEvent({
    version: 1,
    eventId: "backup-event",
    seq: 1,
    sessionId: "session",
    threadId: "thread",
    occurredAt: now,
    type: "session.status",
    payload: { status: "idle" },
  });
  t.after(() => store.close());
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, path, store };
}

test("verifies a created backup without changing the live history or directory", (t) => {
  const f = fixture(t);
  const name = f.store.backup();
  const beforeFiles = readdirSync(f.root).sort();
  const beforeSequence = f.store.latestSequence();
  const verified = f.store.verifyBackup(name);
  assert.deepEqual(verified, {
    name,
    workspaceId: basename(f.root),
    sha256: fileDigest(join(f.root, name)),
    createdAt: verified.createdAt,
    schemaVersion: 1,
    events: 1,
    lastSeq: 1,
  });
  assert.equal(f.store.latestSequence(), beforeSequence);
  assert.deepEqual(readdirSync(f.root).sort(), beforeFiles);
  assert.equal(
    JSON.parse(readFileSync(join(f.root, `${name}.json`), "utf8")).status,
    "created",
  );
});

test("rejects a backup whose bytes no longer match its receipt", (t) => {
  const f = fixture(t);
  const name = f.store.backup();
  appendFileSync(join(f.root, name), Buffer.from("tampered"));
  assert.throws(() => f.store.verifyBackup(name), /backup_digest_mismatch/);
});

test("rejects a structurally valid backup whose recorded history boundary changed", (t) => {
  const f = fixture(t);
  const name = f.store.backup();
  const backup = join(f.root, name);
  const db = new DatabaseSync(backup);
  try {
    db.exec("DELETE FROM event");
  } finally {
    db.close();
  }
  const receiptPath = `${backup}.json`;
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
  receipt.sha256 = fileDigest(backup);
  writeFileSync(receiptPath, JSON.stringify(receipt));
  assert.throws(() => f.store.verifyBackup(name), /backup_boundary_mismatch/);
});

test("maps a damaged SQLite file to a stable integrity error", (t) => {
  const f = fixture(t);
  const name = f.store.backup();
  const backup = join(f.root, name);
  writeFileSync(backup, Buffer.from("not a sqlite database"));
  const receiptPath = `${backup}.json`;
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
  receipt.sha256 = fileDigest(backup);
  writeFileSync(receiptPath, JSON.stringify(receipt));
  assert.throws(() => f.store.verifyBackup(name), /backup_integrity_failed/);
});

test("rejects workspace mismatch and linked backup assets", (t) => {
  const f = fixture(t);
  const name = f.store.backup();
  assert.throws(
    () => verifyBackup(join(f.root, name), "another-workspace"),
    /backup_workspace_mismatch/,
  );
  const symlink = join(f.root, "linked.sqlite");
  const hardlink = join(f.root, "hardlinked.sqlite");
  fixtureLink(name, symlink);
  linkSync(join(f.root, name), hardlink);
  assert.throws(
    () => f.store.verifyBackup("linked.sqlite"),
    /backup_asset_invalid/,
  );
  assert.throws(
    () => f.store.verifyBackup("hardlinked.sqlite"),
    /backup_asset_invalid/,
  );
});

test("rejects a linked receipt without changing the backup", (t) => {
  const f = fixture(t);
  const name = f.store.backup();
  const receipt = join(f.root, `${name}.json`);
  const linkedReceipt = join(f.root, "receipt-link.json");
  renameSync(receipt, linkedReceipt);
  fixtureLink(linkedReceipt, receipt);
  assert.throws(() => f.store.verifyBackup(name), /backup_asset_invalid/);
});

test("rejects a hard-linked receipt without changing the backup", (t) => {
  const f = fixture(t);
  const name = f.store.backup();
  const receipt = join(f.root, `${name}.json`);
  const linkedReceipt = join(f.root, "receipt-hardlink.json");
  linkSync(receipt, linkedReceipt);
  unlinkSync(receipt);
  linkSync(linkedReceipt, receipt);
  assert.throws(() => f.store.verifyBackup(name), /backup_asset_invalid/);
});

test("rejects missing, planned and path-shaped backup references without writing", (t) => {
  const f = fixture(t);
  const name = f.store.backup();
  const backup = join(f.root, name);
  const receiptPath = `${backup}.json`;
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
  receipt.status = "planned";
  writeFileSync(receiptPath, JSON.stringify(receipt));
  assert.throws(() => f.store.verifyBackup(name), /backup_receipt_invalid/);
  writeFileSync(receiptPath, JSON.stringify({ ...receipt, status: "created" }));
  unlinkSync(receiptPath);
  assert.throws(() => f.store.verifyBackup(name), /backup_not_found/);
  assert.throws(
    () => f.store.verifyBackup(`../${name}`),
    /backup_asset_invalid/,
  );
  assert.equal(existsSync(backup), true);
  assert.equal(dirname(backup), f.root);
});
