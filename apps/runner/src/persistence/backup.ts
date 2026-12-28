import { randomUUID, createHash } from "node:crypto";
import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  renameSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CORAX_VERSION } from "@corax/protocol";
import { integer, isRecord } from "./sqlite-values.js";

// integrity_check also succeeds on an empty database. Check the history
// boundary independently of SQLite's page consistency checks.
function historyBoundary(db: DatabaseSync) {
  const row = db
    .prepare(
      `SELECT
    (SELECT MAX(version) FROM schema_migrations) AS version,
    (SELECT COUNT(*) FROM schema_migrations) AS versions,
    (SELECT COUNT(*) FROM event) AS events,
    (SELECT COALESCE(MAX(seq), 0) FROM event) AS last`,
    )
    .get();
  if (!row) throw new Error("backup_failed");
  const version = integer(row, "version");
  if (version < 1 || integer(row, "versions") !== version)
    throw new Error("backup_failed");
  return {
    version,
    events: integer(row, "events"),
    last: integer(row, "last"),
  };
}

function snapshotIdentity(path: string, owned: { dev: bigint; ino: bigint }) {
  const st = lstatSync(path, { bigint: true });
  if (
    !st.isFile() ||
    st.nlink !== 1n ||
    !st.size ||
    st.dev !== owned.dev ||
    st.ino !== owned.ino ||
    realpathSync(path) !== path
  )
    throw new Error("backup_failed");
  return st;
}

export type VerifiedBackup = {
  name: string;
  workspaceId: string;
  sha256: string;
  createdAt: string;
  schemaVersion: 1;
  events: number;
  lastSeq: number;
};

function backupFile(path: string): string {
  const absolute = resolve(path);
  let stat;
  try {
    stat = lstatSync(absolute, { bigint: true });
  } catch (error) {
    throw new Error("backup_not_found", { cause: error });
  }
  if (!stat.isFile() || stat.nlink !== 1n || stat.size === 0n)
    throw new Error("backup_asset_invalid");
  try {
    if (realpathSync(absolute) !== absolute)
      throw new Error("backup_asset_invalid");
  } catch (error) {
    if (error instanceof Error && error.message === "backup_asset_invalid")
      throw error;
    throw new Error("backup_asset_invalid", { cause: error });
  }
  return absolute;
}

function backupReceipt(backup: string) {
  const receipt = backupFile(backup + ".json");
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(receipt, "utf8"));
  } catch (error) {
    throw new Error("backup_receipt_invalid", { cause: error });
  }
  const workspaceId = basename(dirname(backup));
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    value.assetType !== "sqlite_backup" ||
    value.status !== "created" ||
    value.owner !== "user_data" ||
    value.userData !== true ||
    value.locator !== basename(backup) ||
    value.workspaceId !== workspaceId ||
    typeof value.createdAt !== "string" ||
    typeof value.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.sha256)
  )
    throw new Error("backup_receipt_invalid");
  return { value, workspaceId, receipt };
}

// Verify an already-created backup without writing receipts, opening the live
// history, or attaching a WAL. This is deliberately separate from migration:
// verification has no recovery or overwrite side effect.
export function verifyBackup(
  path: string,
  expectedWorkspaceId?: string,
): VerifiedBackup {
  const backup = backupFile(path);
  const { value, workspaceId } = backupReceipt(backup);
  const createdAt = value.createdAt;
  if (typeof createdAt !== "string") throw new Error("backup_receipt_invalid");
  if (expectedWorkspaceId !== undefined && workspaceId !== expectedWorkspaceId)
    throw new Error("backup_workspace_mismatch");
  const digest = fileDigest(backup);
  if (digest !== value.sha256) throw new Error("backup_digest_mismatch");
  let snapshot: DatabaseSync;
  try {
    snapshot = new DatabaseSync(backup, { readOnly: true });
  } catch (error) {
    throw new Error("backup_integrity_failed", { cause: error });
  }
  let boundary;
  try {
    let integrity: unknown;
    try {
      integrity = snapshot
        .prepare("PRAGMA integrity_check")
        .get()?.integrity_check;
    } catch (error) {
      throw new Error("backup_integrity_failed", { cause: error });
    }
    if (integrity !== "ok") throw new Error("backup_integrity_failed");
    try {
      boundary = historyBoundary(snapshot);
    } catch (error) {
      throw new Error("backup_boundary_mismatch", { cause: error });
    }
  } finally {
    snapshot.close();
  }
  const recorded = value.history;
  if (
    recorded !== undefined &&
    (!isRecord(recorded) ||
      recorded.version !== boundary.version ||
      recorded.events !== boundary.events ||
      recorded.last !== boundary.last)
  )
    throw new Error("backup_boundary_mismatch");
  return {
    name: basename(backup),
    workspaceId,
    sha256: digest,
    createdAt,
    schemaVersion: 1,
    events: boundary.events,
    lastSeq: boundary.last,
  };
}

// VACUUM INTO sees a consistent transaction including committed WAL pages.
export function backupHistory(db: DatabaseSync, source: string): string {
  const folder = dirname(source);
  if (realpathSync(folder) !== folder || !lstatSync(folder).isDirectory())
    throw new Error("backup_failed");
  const name = `backup-${randomUUID()}.sqlite`;
  const path = join(folder, name);
  const receipt = path + ".json";
  const intent = {
    schemaVersion: 1,
    assetType: "sqlite_backup",
    workspaceId: basename(folder),
    owner: "user_data",
    userData: true,
    createdBy: `corax/${CORAX_VERSION}`,
    createdAt: new Date().toISOString(),
    locator: name,
    cleanupPolicy: "retain_until_user_data_delete",
  };
  writeFileSync(receipt, JSON.stringify({ ...intent, status: "planned" }), {
    flag: "wx",
    mode: 0o600,
  });
  try {
    const expected = historyBoundary(db);
    const fd = openSync(path, "wx", 0o600);
    let owned;
    try {
      owned = fstatSync(fd, { bigint: true });
    } finally {
      closeSync(fd);
    }
    db.prepare("VACUUM INTO ?").run(path);
    const before = snapshotIdentity(path, owned);
    const snapshot = new DatabaseSync(path, { readOnly: true });
    try {
      if (
        snapshot.prepare("PRAGMA integrity_check").get()?.integrity_check !==
        "ok"
      )
        throw new Error("backup_failed");
      const actual = historyBoundary(snapshot);
      if (
        actual.version !== expected.version ||
        actual.events !== expected.events ||
        actual.last !== expected.last
      )
        throw new Error("backup_failed");
    } finally {
      snapshot.close();
    }
    const sha256 = fileDigest(path);
    const after = snapshotIdentity(path, owned);
    if (after.size !== before.size || after.ctimeNs !== before.ctimeNs)
      throw new Error("backup_failed");
    writeFileSync(
      receipt + ".tmp",
      JSON.stringify({
        ...intent,
        status: "created",
        sha256,
        history: expected,
      }),
      { flag: "wx", mode: 0o600 },
    );
    renameSync(receipt + ".tmp", receipt);
    return name;
  } catch (error) {
    try {
      writeFileSync(
        receipt + ".failed",
        JSON.stringify({ ...intent, status: "failed" }),
        { flag: "wx", mode: 0o600 },
      );
      renameSync(receipt + ".failed", receipt);
    } catch {
      /* Preserve the original intent on storage failure. */
    }
    throw error;
  }
}
export function fileDigest(path: string): string {
  const fd = openSync(path, "r");
  const hash = createHash("sha256");
  const buffer = Buffer.alloc(64 * 1024);
  try {
    for (;;) {
      const n = readSync(fd, buffer);
      if (!n) break;
      hash.update(buffer.subarray(0, n));
    }
    return hash.digest("hex");
  } finally {
    closeSync(fd);
  }
}
