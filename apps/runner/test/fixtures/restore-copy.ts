import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileDigest } from "../../src/persistence/backup.js";
import { SqliteStore } from "../../src/persistence/sqlite-store.js";

// Only inside a test-owned temporary directory. Register the empty target
// before populating it, and never attach a WAL from the source database.
export function verifyRestoredTwice(
  source: SqliteStore,
  verify: (restored: SqliteStore) => void,
  existingBackup?: string,
) {
  const backup = existingBackup ?? join(dirname(source.path), source.backup());
  const folder = dirname(backup);
  const receipt = JSON.parse(readFileSync(backup + ".json", "utf8"));
  assert.equal(receipt.status, "created");
  assert.equal(receipt.sha256, fileDigest(backup));
  const target = join(folder, `isolated-${randomUUID()}`, "history.sqlite");
  new SqliteStore(target).close();
  copyFileSync(backup, target);
  assert.equal(fileDigest(target), receipt.sha256);
  for (let i = 0; i < 2; i++) {
    const restored = new SqliteStore(target);
    try {
      restored.recoverInterrupted();
      assert.equal(restored.latestSequence(), source.latestSequence());
      verify(restored);
    } finally {
      restored.close();
    }
  }
}
