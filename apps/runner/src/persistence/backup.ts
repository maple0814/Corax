import { randomUUID, createHash } from "node:crypto";
import {
  closeSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CORAX_VERSION } from "@corax/protocol";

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
    const fd = openSync(path, "wx", 0o600);
    closeSync(fd);
    db.prepare("VACUUM INTO ?").run(path);
    const snapshot = new DatabaseSync(path, { readOnly: true });
    try {
      if (
        snapshot.prepare("PRAGMA integrity_check").get()?.integrity_check !==
        "ok"
      )
        throw new Error("backup_failed");
    } finally {
      snapshot.close();
    }
    const sha256 = fileDigest(path);
    writeFileSync(
      receipt + ".tmp",
      JSON.stringify({ ...intent, status: "created", sha256 }),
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
