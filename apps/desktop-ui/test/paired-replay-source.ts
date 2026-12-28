import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { decodeEventRow } from "../../runner/src/persistence/event-row.js";
import { workspaceDatabasePath } from "../../runner/src/persistence/session-repository.js";
import { isRecord } from "../../runner/src/persistence/sqlite-values.js";

const fixtureId = /^dev-local-cold-[a-f0-9-]{36}$/;
function identity(path: string, directory = false) {
  const stat = lstatSync(path);
  assert(realpathSync(path) === path);
  assert(
    directory
      ? stat.isDirectory()
      : stat.isFile() &&
          stat.nlink === 1 &&
          stat.size > 0 &&
          stat.size < 8 * 1024 * 1024,
  );
  return { device: stat.dev, inode: stat.ino };
}

// A cold review has a separate manifest. A single launch owns both legs.
function fixture(project: string, review: string) {
  assert(fixtureId.test(project) && fixtureId.test(review));
  const root = join(realpathSync(process.cwd()), ".corax", "dev");
  const workspace = join(root, project, "workspace");
  const history = workspaceDatabasePath(workspace);
  const path = join(root, review, "manifest.json");
  identity(path);
  const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
  assert(
    isRecord(manifest) &&
      manifest.workspace === workspace &&
      manifest.instanceId === review &&
      manifest.mode === "dev-isolated" &&
      !manifest.cleanupFailure,
  );
  assert(Array.isArray(manifest.assets) && manifest.assets.every(isRecord));
  const assets = manifest.assets;
  function check(type: string, file: string) {
    const matches = assets.filter(
      (a) =>
        a.assetType === type &&
        a.locator === file &&
        a.status === "created" &&
        a.owner === "user_data" &&
        a.userData === true,
    );
    assert(matches.length === 1);
    assert.deepEqual(
      identity(file, type === "test_project"),
      matches[0].expectedIdentity,
    );
  }
  check("test_project", workspace);
  const digest = (file: string) =>
    createHash("sha256").update(readFileSync(file)).digest("hex");
  function snapshot() {
    check("sqlite_database", history);
    const wal = lstatSync(history + "-wal", { throwIfNoEntry: false });
    assert(!wal || (wal.isFile() && wal.nlink === 1 && wal.size === 0));
    const files = new Map<string, string>();
    for (const name of ["guard.js", "notify.js"]) {
      const file = join(workspace, name);
      check("workspace_file", file);
      files.set(name, digest(file));
    }
    return { files, history: digest(history) };
  }
  return { workspace, history, snapshot };
}

// Never open a Runner or a writable store against the original evidence.
export function pairedHistory(project: string, review: string, hash: string) {
  assert(/^[a-f0-9]{64}$/.test(hash));
  const { workspace, history, snapshot } = fixture(project, review);
  const before = snapshot();
  assert.equal(before.history, hash);
  const db = new DatabaseSync(
    pathToFileURL(history).href + "?mode=ro&immutable=1",
    { readOnly: true },
  );
  try {
    assert.equal(
      db.prepare("PRAGMA integrity_check").get()?.integrity_check,
      "ok",
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM conversation").get()?.n,
      1,
    );
    const processes = db
      .prepare("SELECT status FROM runner_process LIMIT 3")
      .all();
    assert(
      processes.length === (project === review ? 1 : 2) &&
        processes.every((p) => p.status === "exited"),
    );
    const events = db
      .prepare("SELECT * FROM event ORDER BY seq LIMIT 23")
      .all()
      .map((row, i) => decodeEventRow(row, i));
    assert(
      events.length === 22 &&
        events.every(
          (e, i) =>
            e.seq === i + 1 &&
            e.sessionId === events[0].sessionId &&
            e.threadId === events[0].threadId,
        ),
    );
    return { workspace, events, files: before.files };
  } finally {
    db.close();
    assert.deepEqual(snapshot(), before);
  }
}
