import assert from "node:assert/strict";
import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { projectRoot } from "../../apps/runner/src/config/index.js";
import { DatabaseAssets } from "../../apps/runner/src/persistence/database-assets.js";
import { fileDigest } from "../../apps/runner/src/persistence/backup.js";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { verifyHistoryAssets } from "./payment-project.js";
import { exportsAt } from "./payment-results.js";

function regular(path: string) {
  const info = lstatSync(path);
  assert(
    info.isFile() &&
      info.nlink === 1 &&
      realpathSync(path) === path &&
      info.size > 0 &&
      info.size < 8 * 1024 * 1024,
  );
  return info;
}
export function verifiedBackup(workspace: string) {
  const original = workspaceDatabasePath(projectRoot(), workspace);
  regular(original);
  const dir = dirname(original);
  const names = readdirSync(dir).filter((n) =>
    /^backup-[a-f0-9-]{36}\.sqlite$/.test(n),
  );
  assert.equal(names.length, 1);
  const path = join(dir, names[0]);
  regular(path);
  assert(regular(path + ".json").size < 4096);
  const receipt = JSON.parse(readFileSync(path + ".json", "utf8"));
  assert(
    receipt.workspaceId === basename(dir) &&
      receipt.owner === "user_data" &&
      receipt.assetType === "sqlite_backup" &&
      receipt.status === "created" &&
      receipt.locator === names[0] &&
      receipt.sha256 === fileDigest(path),
  );
  return { original, path, hash: receipt.sha256 };
}
export function paymentRecoveryRoot(workspace: string) {
  assert(
    basename(workspace) === "workspace" &&
      /^dev-window-probe-[a-f0-9-]{36}$/.test(basename(dirname(workspace))) &&
      dirname(dirname(workspace)) === join(projectRoot(), ".corax/dev") &&
      realpathSync(workspace) === workspace &&
      readdirSync(workspace).length === 1 &&
      readdirSync(workspace)[0] === ".corax",
  );
  const root = join(
    dirname(workspaceDatabasePath(projectRoot(), workspace)),
    "payment-replay",
  );
  return root;
}

export function recoveryDatabasePath(root: string) {
  return join(root, "history.sqlite");
}

export function checkedRecoveryRoot(workspace: string) {
  const root = paymentRecoveryRoot(workspace);
  const target = recoveryDatabasePath(root);
  assert(
    realpathSync(root) === root &&
      regular(target).size > 0 &&
      fileDigest(target) === verifiedBackup(workspace).hash,
  );
  assert(
    readdirSync(dirname(target)).every(
      (name) =>
        name === "asset-manifest.json" ||
        name === "history.sqlite" ||
        name === "history.sqlite-wal" ||
        name === "history.sqlite-shm",
    ),
  );
  assert(readdirSync(dirname(target)).includes("asset-manifest.json"));
  return root;
}
function history(path: string) {
  regular(path);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    assert.equal(
      db.prepare("PRAGMA integrity_check").get()?.integrity_check,
      "ok",
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM conversation").get()?.n,
      1,
    );
    const events = db
      .prepare("SELECT * FROM event ORDER BY seq LIMIT 256")
      .all();
    assert(
      events.length < 256 &&
        events.filter((e) => e.type === "diagram.reviewed").length === 2 &&
        events.filter((e) => e.type === "turn.started").length === 2,
    );
    return events;
  } finally {
    db.close();
  }
}

// Bind the original leg to the freshly checked probe and its specific backup.
// Only an identity is passed to the child, never a selectable database path.
export function paymentRestart(workspace: string) {
  const root = paymentRecoveryRoot(workspace);
  assert(!existsSync(root));
  const original = workspaceDatabasePath(projectRoot(), workspace);
  verifyHistoryAssets(workspace, original);
  const { path, hash } = verifiedBackup(workspace);
  const file = regular(original);
  const identity = `${file.dev}:${file.ino}:${hash}`;
  const events = history(original);
  const saved = history(path);
  assert.deepEqual(events.slice(0, saved.length), saved);
  const outputs = () => {
    const names = exportsAt(original);
    assert.equal(names.length, 8);
    return names
      .flatMap((name) => [name, name + ".receipt"])
      .map((name) => {
        const item = join(dirname(original), name);
        regular(item);
        return [name, fileDigest(item)];
      });
  };
  const reports = outputs();
  return {
    identity,
    verify() {
      assert.equal(paymentRecoveryRoot(workspace), root);
      assert(!existsSync(root));
      verifyHistoryAssets(workspace, original);
      const current = regular(original);
      assert.equal(current.dev, file.dev);
      assert.equal(current.ino, file.ino);
      assert.deepEqual(verifiedBackup(workspace), { original, path, hash });
      assert.deepEqual(history(original), events);
      assert.deepEqual(outputs(), reports);
      console.log("payment original verified", {
        events: events.length,
        conversations: 1,
        turns: 2,
        added: 0,
        exportsAndReceipts: reports.length,
        sameDatabase: true,
      });
    },
  };
}
// Only a fresh per-probe directory is eligible. Never replace the live DB,
// copy a WAL, rebind conversation IDs or remove any retained data.
export function restorePayment(workspace: string) {
  const root = paymentRecoveryRoot(workspace);
  const { original, path, hash } = verifiedBackup(workspace);
  const expected = history(path);
  const source = history(original);
  assert.deepEqual(source.slice(0, expected.length), expected);
  const originalDigest = fileDigest(original);
  const target = restoreRegisteredCopy(root, path, hash);
  checkedRecoveryRoot(workspace);
  return () => {
    assert.equal(verifiedBackup(workspace).hash, hash);
    assert.equal(fileDigest(original), originalDigest);
    assert.deepEqual(history(target), expected);
    assert.deepEqual(readdirSync(workspace), [".corax"]);
    assert.equal(
      readdirSync(dirname(target)).filter((n) => n.startsWith("report-"))
        .length,
      0,
    );
    console.log("payment replay verified", {
      events: expected.length,
      conversations: 1,
      turns: 2,
      added: 0,
      originalUnchanged: true,
    });
  };
}

export function restoreRegisteredCopy(
  root: string,
  path: string,
  hash: string,
) {
  regular(path);
  assert.equal(fileDigest(path), hash);
  assert.equal(realpathSync(dirname(root)), dirname(root));
  assert(!existsSync(root));
  mkdirSync(root, { mode: 0o700 });
  const target = recoveryDatabasePath(root);
  const assets = new DatabaseAssets(target);
  const fd = openSync(target, "r+");
  try {
    const held = fstatSync(fd);
    assert(
      held.size === 0 &&
        held.isFile() &&
        held.nlink === 1 &&
        realpathSync(target) === target &&
        held.ino === lstatSync(target).ino,
    );
    writeFileSync(fd, readFileSync(path));
  } finally {
    closeSync(fd);
  }
  assert.equal(fileDigest(target), hash);
  assets.writeAssetReceipt("created");
  return target;
}
