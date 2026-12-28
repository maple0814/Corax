import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
  chmodSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { DatabaseAssets } from "./database-assets.js";
import { fileDigest } from "./backup.js";
import { isRecord } from "./sqlite-values.js";
import { assertRunnerStopped } from "./runner-owner.js";
import { createHash, randomUUID } from "node:crypto";

function boundary(db: DatabaseSync) {
  if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok")
    throw new Error("history_migration_integrity");
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all();
  const counts = tables.map((row) => {
    if (typeof row.name !== "string")
      throw new Error("history_migration_schema");
    return [
      row.name,
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM "${row.name.replaceAll('"', '""')}"`,
        )
        .get()?.n,
    ];
  });
  const hash = createHash("sha256");
  hash.update(
    JSON.stringify(
      db
        .prepare(
          "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name",
        )
        .all(),
    ),
  );
  for (const row of tables) {
    hash.update(JSON.stringify(row.name));
    for (const value of db
      .prepare(
        `SELECT * FROM "${String(row.name).replaceAll('"', '""')}" ORDER BY rowid`,
      )
      .iterate())
      hash.update(JSON.stringify(value));
  }
  const last = db
    .prepare("SELECT COALESCE(MAX(seq),0) AS n FROM event")
    .get()?.n;
  const version = db
    .prepare("SELECT MAX(version) AS n FROM schema_migrations")
    .get()?.n;
  return { counts, last, version, contentDigest: hash.digest("hex") };
}
function regular(path: string) {
  const st = lstatSync(path);
  if (!st.isFile() || st.nlink !== 1 || realpathSync(path) !== path)
    throw new Error("history_migration_asset");
  return st;
}

function migrationReceipt(path: string, source: string, target: string) {
  if (regular(path).size > 65536) throw new Error("history_migration_identity");
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    value.assetType !== "sqlite_migration" ||
    value.source !== source ||
    value.locator !== target ||
    value.owner !== "user_data" ||
    value.userData !== true ||
    !isRecord(value.expected) ||
    typeof value.createdAt !== "string" ||
    !["planned", "created"].includes(String(value.status))
  )
    throw new Error("history_migration_identity");
  if (
    value.status === "created" &&
    (typeof value.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.sha256))
  )
    throw new Error("history_migration_identity");
  return value;
}

// Retain the legacy source. A consistent SQLite snapshot includes committed WAL.
// A planned receipt can be completed after a crash only at the recorded boundary.
export function migrateWorkspaceHistory(
  source: string,
  target: string,
  register: (path: string) => void,
) {
  if (source === target) return;
  const receipt = target + ".migration.json";
  if (existsSync(receipt)) {
    const prior = migrationReceipt(receipt, source, target);
    if (prior.status === "created") {
      if (!existsSync(target) || regular(target).size === 0)
        throw new Error("history_migration_target_missing");
      return;
    }
    if (prior.status !== "planned")
      throw new Error("history_migration_unknown");
  }
  if (!existsSync(source)) {
    if (existsSync(receipt))
      throw new Error("history_migration_source_missing");
    if (existsSync(target)) regular(target);
    return;
  }
  // A non-empty target without a migration receipt may be a user-owned
  // database or an incomplete copy. Once a legacy source exists, accepting it
  // silently would bypass the asset identity and migration boundary checks.
  if (!existsSync(receipt) && existsSync(target) && regular(target).size > 0)
    throw new Error("history_migration_target_unregistered");
  regular(source);
  register(receipt);
  new DatabaseAssets(source);
  const original = new DatabaseSync(source, { readOnly: true });
  try {
    for (const runner of original
      .prepare("SELECT * FROM runner_process WHERE status='running'")
      .all())
      assertRunnerStopped(runner);
    const expected = boundary(original);
    new DatabaseAssets(target);
    let intent: Record<string, unknown> = {
      schemaVersion: 1,
      assetType: "sqlite_migration",
      owner: "user_data",
      userData: true,
      source,
      locator: target,
      status: "planned",
      expected,
      cleanupPolicy: "retain_until_user_data_delete",
      createdAt: new Date().toISOString(),
    };
    if (existsSync(receipt)) {
      intent = migrationReceipt(receipt, source, target);
      if (JSON.stringify(intent.expected) !== JSON.stringify(expected))
        throw new Error("history_migration_source_changed");
    } else
      writeFileSync(receipt, JSON.stringify(intent), {
        flag: "wx",
        mode: 0o600,
      });
    if (!regular(target).size) {
      const staging = target + `.migration-${randomUUID()}.sqlite`;
      register(staging);
      register(staging + ".json");
      const staged = {
        ...intent,
        locator: staging,
        assetType: "sqlite_migration_snapshot",
      };
      writeFileSync(staging + ".json", JSON.stringify(staged), {
        flag: "wx",
        mode: 0o600,
      });
      original.prepare("VACUUM INTO ?").run(staging);
      regular(staging);
      chmodSync(staging, 0o600);
      const copy = new DatabaseSync(staging, { readOnly: true });
      try {
        if (JSON.stringify(boundary(copy)) !== JSON.stringify(expected))
          throw new Error("history_migration_boundary");
      } finally {
        copy.close();
      }
      if (regular(target).size !== 0)
        throw new Error("history_migration_target_changed");
      renameSync(staging, target);
      writeFileSync(
        staging + ".json",
        JSON.stringify({ ...staged, status: "published", publishedAs: target }),
        { mode: 0o600 },
      );
    }
    const snapshot = new DatabaseSync(target, { readOnly: true });
    try {
      if (JSON.stringify(boundary(snapshot)) !== JSON.stringify(expected))
        throw new Error("history_migration_boundary");
    } finally {
      snapshot.close();
    }
    const temporary = receipt + ".complete";
    const completed = {
      ...intent,
      status: "created",
      sha256: fileDigest(target),
    };
    if (existsSync(temporary)) {
      regular(temporary);
      if (
        JSON.stringify(JSON.parse(readFileSync(temporary, "utf8"))) !==
        JSON.stringify(completed)
      )
        throw new Error("history_migration_unknown");
    } else
      writeFileSync(temporary, JSON.stringify(completed), {
        flag: "wx",
        mode: 0o600,
      });
    renameSync(temporary, receipt);
  } finally {
    original.close();
  }
}
