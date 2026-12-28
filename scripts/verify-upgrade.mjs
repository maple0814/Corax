// Opt-in check against the actual 0.9 store and protocol, never a user's history.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  lstatSync,
  realpathSync,
  rmSync,
  copyFileSync,
  readdirSync,
  readFileSync,
  mkdirSync,
  renameSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { SqliteStore } from "../apps/runner/src/persistence/sqlite-store.ts";
import { fileDigest } from "../apps/runner/src/persistence/backup.ts";
import { checkHistoryAlone, checkSupplement } from "./upgrade-settings.mjs";
import { seed } from "./fixtures/upgrade-seed.mjs";
import { verifyLegacyRecovery } from "./fixtures/upgrade-recovery.mjs";
const revision = "a505f55b9eb64ecc4c50b447eab878bd9af22c4d";
const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-old-store-")));
const created = lstatSync(root, { bigint: true });
let safeToClean = true;
const beforeTables = [
  "workspace",
  "conversation",
  "thread",
  "turn",
  "approval",
  "snapshot",
  "event",
  "runner_process",
];
function baseline(path, version) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    assert.equal(
      db.prepare("SELECT MAX(version) AS v FROM schema_migrations").get().v,
      version,
    );
    assert.equal(
      db.prepare("PRAGMA integrity_check").get().integrity_check,
      "ok",
    );
    return Object.fromEntries(
      beforeTables.map((table) => [
        table,
        db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all(),
      ]),
    );
  } finally {
    db.close();
  }
}
async function oldModules() {
  const archive = execFileSync(
    "git",
    [
      "archive",
      revision,
      "package.json",
      "package-lock.json",
      "scripts/build-runtime.ts",
      "apps/runner/src",
      "packages/protocol",
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  execFileSync("tar", ["-xf", "-", "-C", root], { input: archive });
  const scope = join(root, "node_modules", "@corax");
  mkdirSync(scope, { recursive: true });
  renameSync(join(root, "packages", "protocol"), join(scope, "protocol"));
  const load = (src) =>
    import(pathToFileURL(join(root, "apps", "runner", "src", src)).href);
  const { SqliteStore: Old, workspaceDatabasePath } = await load(
    "persistence/sqlite-store.ts",
  );
  const { revise, reviewPlan } = await load("domain/plan/admission.ts");
  return { Old, workspaceDatabasePath, revise, reviewPlan };
}
try {
  const legacy = await oldModules();
  const probe = process.argv.slice(2);
  assert(
    probe.length === 0 || (probe.length === 1 && probe[0] === "--recovery"),
  );
  if (probe.length) {
    // If process cleanup could not be verified, leave the isolated sample
    // and its manifests intact for inspection.
    safeToClean = false;
    await verifyLegacyRecovery({ root, legacy, seed, baseline });
    safeToClean = true;
  }
  const { Old } = legacy;
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const path = join(root, "upgrade", "history.sqlite");
  const original = new Old(path);
  let graph;
  try {
    graph = seed(original, workspace, legacy);
  } finally {
    original.close();
  }
  const before = baseline(path, 2);
  for (let i = 0; i < 2; i++) {
    const store = new SqliteStore(path);
    try {
      assert.deepEqual(store.workflow("c-idle", "run"), graph);
      const sessions = store.listSessions(workspace);
      assert.equal(sessions.length, 3);
      for (const s of sessions) {
        const b = store.bindings.latest(s.id);
        assert.equal(b.state, "invalid");
        assert.equal(b.generation, 1);
        assert.equal(b.persistence, "legacy");
      }
    } finally {
      store.close();
    }
    assert.deepEqual(baseline(path, 3), before);
    checkHistoryAlone(path);
  }
  const after = fileDigest(path);
  assert.throws(
    () => new Old(path),
    (e) =>
      e.message === "persistence_migration_failed" &&
      e.cause?.message === "persistence_schema_newer_than_runner",
  );
  assert.equal(fileDigest(path), after);
  assert.deepEqual(baseline(path, 3), before);
  const files = readdirSync(join(root, "upgrade")).filter((p) =>
    /^backup-.*\.sqlite$/.test(p),
  );
  assert.equal(files.length, 1);
  const copy = join(root, "upgrade", files[0]);
  const receipt = JSON.parse(readFileSync(copy + ".json", "utf8"));
  assert.equal(receipt.status, "created");
  assert.equal(receipt.sha256, fileDigest(copy));
  const restored = join(root, "rollback", "history.sqlite");
  new Old(restored).close();
  copyFileSync(copy, restored);
  for (let i = 0; i < 2; i++) {
    const old = new Old(restored);
    try {
      assert.deepEqual(old.workflow("c-idle", "run"), graph);
      assert.equal(old.listSessions(workspace).length, 3);
    } finally {
      old.close();
    }
    assert.deepEqual(baseline(restored, 2), before);
    checkHistoryAlone(restored);
  }
  const withRoles = join(root, "supplement", "history.sqlite");
  new Old(withRoles).close();
  copyFileSync(copy, withRoles);
  checkSupplement(path, withRoles, () => {
    new SqliteStore(withRoles).close();
    assert.deepEqual(baseline(withRoles, 3), before);
  });
  assert.equal(fileDigest(path), after);
  assert.equal(fileDigest(copy), receipt.sha256);
  console.log(
    JSON.stringify({
      revision,
      originalCounts: Object.fromEntries(
        beforeTables.map((t) => [t, before[t].length]),
      ),
      backup: receipt.sha256,
      oldRefused: true,
      unchanged: true,
      oldGraphMatches: true,
      upgradeOpens: 2,
      rollbackOpens: 2,
      historyCreatedSettings: false,
      syntheticSettingsOpens: 2,
      automaticVaultOrNetworkCalls: 0,
      syntheticAccountsIsolated: true,
      preferenceReadWrites: 0,
    }),
  );
} finally {
  const current = lstatSync(root, { bigint: true });
  assert(
    current.isDirectory() &&
      current.ino === created.ino &&
      current.dev === created.dev &&
      realpathSync(root) === root,
  );
  if (safeToClean) rmSync(root, { recursive: true });
  else
    console.error(
      "upgrade_recovery_incomplete: retained private probe directory",
    );
}
