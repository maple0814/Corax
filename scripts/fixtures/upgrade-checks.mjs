import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileDigest } from "../../apps/runner/src/persistence/backup.ts";
export function receipt(path, status) {
  const record = JSON.parse(readFileSync(path + ".json", "utf8"));
  assert.equal(record.status, status);
  assert.equal(record.locator, basename(path));
  assert.equal(record.owner, "user_data");
  assert.equal(record.userData, true);
  assert.equal(record.cleanupPolicy, "retain_until_user_data_delete");
  assert.equal(
    record.sha256,
    status === "created" ? fileDigest(path) : undefined,
  );
  return record.sha256;
}
export function inventory(path) {
  return readdirSync(dirname(path))
    .sort()
    .map((name) => [name, fileDigest(join(dirname(path), name))]);
}
export function sql(path, action) {
  const db = new DatabaseSync(path);
  try {
    return action(db);
  } finally {
    db.close();
  }
}
export function checkTables(path, upgraded) {
  sql(path, (db) => {
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE name IN ('agent_binding', 'turn_receipt') ORDER BY name",
      )
      .all();
    assert.equal(tables.length, upgraded ? 2 : 0);
    assert.deepEqual(
      db
        .prepare("SELECT version FROM schema_migrations ORDER BY version")
        .all()
        .map((r) => r.version),
      upgraded ? [1, 2, 3] : [1, 2],
    );
    if (upgraded) {
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM turn_receipt").get().n,
        0,
      );
      const rows = db
        .prepare("SELECT generation,persistence,state FROM agent_binding")
        .all();
      assert(
        rows.length === 3 &&
          rows.every(
            (r) =>
              r.generation === 1 &&
              r.persistence === "legacy" &&
              r.state === "invalid",
          ),
      );
    }
  });
}
