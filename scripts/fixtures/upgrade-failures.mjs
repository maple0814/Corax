import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { checkTables, receipt, sql } from "./upgrade-checks.mjs";
import { StatementSync } from "node:sqlite";
import { fileDigest } from "../../apps/runner/src/persistence/backup.ts";
import { SqliteStore } from "../../apps/runner/src/persistence/sqlite-store.ts";
import { mock } from "node:test";
import { createDevInstance } from "../../apps/runner/src/isolation/manifest.ts";
import { startRunnerServer } from "../../apps/runner/src/server/index.ts";
import { FakeCodex } from "../../apps/runner/test/fixtures/runner-server.ts";
function injectFailure(path, fault) {
  let injected = false;
  const run = StatementSync.prototype.run;
  const injection = mock.method(
    StatementSync.prototype,
    "run",
    function (...args) {
      const result = run.apply(this, args);
      if (this.sourceSQL !== "VACUUM INTO ?") return result;
      const [file] = args;
      assert(
        !injected &&
          dirname(file) === dirname(path) &&
          /^backup-[a-f0-9-]+\.sqlite$/.test(basename(file)),
      );
      assert.equal(
        JSON.parse(readFileSync(file + ".json", "utf8")).status,
        "planned",
      );
      writeFileSync(file, fault === "empty" ? "" : "invalid SQLite snapshot", {
        flag: "w",
      });
      injected = true;
      return result;
    },
  );
  return { restore: () => injection.mock.restore(), injected: () => injected };
}

async function failStartup(projectRoot, workspace, path, fault) {
  const instance = createDevInstance({
    projectRoot,
    workspace,
    instanceId: `dev-upgrade-${randomUUID()}`,
    coraxVersion: "0.9.0",
  });
  const codex = new FakeCodex();
  let starts = 0;
  codex.start = async () => {
    starts++;
    throw new Error("unexpected_start");
  };
  const late = fault === "late";
  if (late)
    sql(path, (db) =>
      db.exec(
        `CREATE TRIGGER fail_v3 BEFORE INSERT ON schema_migrations WHEN NEW.version=3 BEGIN SELECT RAISE(ABORT,'write_failed'); END;`,
      ),
    );
  const digest = fileDigest(path);
  const journal = () =>
    sql(path, (db) => db.prepare("PRAGMA journal_mode").get().journal_mode);
  assert.equal(journal(), "delete");
  const injection = late ? undefined : injectFailure(path, fault);
  try {
    await assert.rejects(
      startRunnerServer({ instance, workspace, requestedPort: 0, codex }),
      (error) => {
        assert.equal(error.message, "Corax persistence startup failed");
        assert.equal(error.cause?.message, "persistence_migration_failed");
        const cause = error.cause.cause;
        if (fault === "corrupt") assert.equal(cause.errcode, 26);
        else
          assert.equal(cause.message, late ? "write_failed" : "backup_failed");
        return true;
      },
    );
  } finally {
    injection?.restore();
  }
  assert.equal(injection?.injected() ?? false, !late);
  assert.equal(starts, 0);
  assert(!existsSync(instance.manifest.instanceDir));
  assert.equal(journal(), "delete");
  assert.equal(fileDigest(path), digest);
  checkTables(path, false);
  const files = readdirSync(dirname(path)).filter((f) =>
    /^backup-.*\.sqlite$/.test(f),
  );
  assert.equal(files.length, 1);
  const copy = join(dirname(path), files[0]);
  receipt(copy, late ? "created" : "failed");
  if (late) sql(path, (db) => db.exec("DROP TRIGGER fail_v3"));
  return copy;
}

export async function verifyFailures({ restore, baseline }) {
  for (const fault of ["late", "corrupt", "empty"]) {
    const { projectRoot, workspace, path, before } = restore(fault);
    const backup = await failStartup(projectRoot, workspace, path, fault);
    assert.deepEqual(baseline(path, 2), before);
    if (fault === "late") assert.deepEqual(baseline(backup, 2), before);
    // Explicit retry of the isolated copy only, never reuse a failed backup.
    new SqliteStore(path).close();
    checkTables(path, true);
    assert.deepEqual(baseline(path, 3), before);
    receipt(backup, fault === "late" ? "created" : "failed");
  }
}
