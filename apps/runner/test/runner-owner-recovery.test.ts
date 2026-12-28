import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { record } from "@corax/protocol";
import {
  createDevInstance,
  registerAsset,
  updateAsset,
} from "../src/isolation/manifest.js";
import { SqliteStore } from "../src/persistence/sqlite-store.js";
import { isProcessAlive } from "../src/persistence/sqlite-values.js";
import { migrateWorkspaceHistory } from "../src/persistence/workspace-migration.js";

async function fixture(t: test.TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-native-owner-")));
  let assets = createDevInstance({
    projectRoot: root,
    workspace: root,
    coraxVersion: "0.9.0",
    instanceId: "dev-owner-test",
  });
  const plan = (name: string) => {
    const assetId = `dev-owner-test:${name}`;
    assets = registerAsset(assets, {
      assetId,
      assetType: "synthetic_test_process",
      locator: "test:orphan-native",
      scope: "app",
      owner: "corax_owned",
      createdBy: "corax/0.9.0",
      createdAt: new Date().toISOString(),
      creationIntentId: assetId,
      dependencies: ["dev-owner-test:instance-dir"],
      userData: false,
      secretBearing: false,
      status: "planned",
      cleanupPolicy: "verify_fixture_process_exit",
    });
    return assetId;
  };
  const start = (mode: "owner" | "native") => {
    const receipt = plan(mode);
    const child = fork(
      new URL("./fixtures/orphan-native.mjs", import.meta.url),
      [mode],
      {
        cwd: root,
        env: {},
        execArgv: [],
        silent: true,
        detached: process.platform !== "win32",
      },
    );
    assert(child.pid);
    assets = updateAsset(assets, receipt, {
      status: "created",
      expectedIdentity: { pid: child.pid, parentPid: process.pid },
    });
    return child;
  };
  const owner = start("owner");
  const deadPid = owner.pid!;
  await once(owner, "exit");
  assets = updateAsset(assets, "dev-owner-test:owner", { status: "removed" });
  const path = join(root, "history.sqlite");
  const store = new SqliteStore(path);
  const now = new Date().toISOString();
  store.saveSession({
    id: "original",
    threadId: "logical",
    workspace: root,
    status: "start_unknown",
    createdAt: now,
    updatedAt: now,
    contextSnapshot: {},
  });
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  const unchanged = () => {
    assert.equal(store.findSession(root, "original")?.status, "start_unknown");
    assert.equal(store.latestSequence(), 0);
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      assert.deepEqual(
        db
          .prepare("SELECT instance_id,status FROM runner_process")
          .all()
          .map((row) => ({ ...row })),
        [{ instance_id: "old", status: "running" }],
      );
    } finally {
      db.close();
    }
  };
  return {
    root,
    path,
    store,
    deadPid,
    start,
    plan,
    unchanged,
    member: (assetId: string, pid: number, parent: number) => {
      assets = updateAsset(assets, assetId, {
        status: "created",
        expectedIdentity: { pid, parentPid: parent },
      });
    },
  };
}

test(
  "dead Runner with a live native PID or process group cannot recover or migrate until the group exits",
  { skip: process.platform === "win32", timeout: 12000 },
  async (t) => {
    const f = await fixture(t);
    const member = f.plan("member");
    const native = f.start("native");
    const exited = once(native, "exit");
    const [ready] = await once(native, "message", {
      signal: AbortSignal.timeout(3000),
    });
    assert(record(ready) && typeof ready.memberPid === "number");
    f.member(member, ready.memberPid, native.pid!);
    const pgid = native.pid!;
    try {
      f.store.recordRunnerProcess(
        "old",
        f.deadPid,
        { pid: pgid, processGroupId: pgid, nativeStage: "spawned" },
        "running",
      );
      assert.throws(
        () => f.store.claimRunnerProcess("new", process.pid),
        /persistence_native_process_active/,
      );
      f.unchanged();
      assert.throws(
        () =>
          migrateWorkspaceHistory(
            f.path,
            join(f.root, "copy.sqlite"),
            () => {},
          ),
        /persistence_native_process_active/,
      );
      native.send("leave");
      await exited;
      assert.equal(isProcessAlive(pgid), false);
      assert.equal(isProcessAlive(-pgid), true);
      assert.throws(
        () => f.store.claimRunnerProcess("new", process.pid),
        /persistence_native_process_active/,
      );
      f.unchanged();
      const deadline = Date.now() + 5000;
      while (isProcessAlive(-pgid) && Date.now() < deadline) await delay(25);
      assert.equal(isProcessAlive(-pgid), false);
      assert.equal(f.store.claimRunnerProcess("new", process.pid), 1);
      assert.equal(
        f.store.findSession(f.root, "original")?.status,
        "interrupted",
      );
      assert.equal(f.store.recoverInterrupted(), 0);
      assert.equal(f.store.listEvents("original", 0).events.length, 1);
      f.store.recordRunnerProcess("new", process.pid, {}, "exited");
    } finally {
      if (native.connected) native.disconnect();
      await exited;
      const deadline = Date.now() + 6000;
      while (isProcessAlive(-pgid) && Date.now() < deadline) await delay(25);
      assert.equal(isProcessAlive(-pgid), false);
    }
  },
);

test("unfinished spawn and malformed persisted native identity roll back without recovery facts", async (t) => {
  const f = await fixture(t);
  const identities: Array<Record<string, string | number | null>> = [
    { nativeStage: "spawning" },
    { nativeStage: "spawned" },
    ...(process.platform === "win32"
      ? []
      : [{ nativeStage: "spawned", pid: f.deadPid, processGroupId: null }]),
    { pid: -1 },
    { pid: f.deadPid, processGroupId: -1 },
  ];
  for (const identity of identities) {
    f.store.recordRunnerProcess("old", f.deadPid, identity, "running");
    assert.throws(
      () => f.store.claimRunnerProcess("new", process.pid),
      /persistence_native_process_unknown/,
    );
    f.unchanged();
  }
  const db = new DatabaseSync(f.path);
  db.exec("UPDATE runner_process SET identity_json='[invalid'");
  db.close();
  assert.throws(
    () => f.store.claimRunnerProcess("new", process.pid),
    /persistence_runner_identity_unknown/,
  );
  f.unchanged();
});
