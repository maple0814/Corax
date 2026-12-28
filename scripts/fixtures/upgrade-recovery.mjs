import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkTables, receipt, inventory } from "./upgrade-checks.mjs";

import { fileDigest } from "../../apps/runner/src/persistence/backup.ts";
import {
  SqliteStore,
  workspaceDatabasePath,
} from "../../apps/runner/src/persistence/sqlite-store.ts";

import { verifyFailures } from "./upgrade-failures.mjs";
import { oldRuntime } from "./upgrade-runtime.mjs";

export async function verifyLegacyRecovery({ root, legacy, seed, baseline }) {
  const { Old } = legacy;
  const runtime = oldRuntime(root);
  const markers = [randomUUID(), randomUUID()];
  const summaries = [];
  for (const idx of markers.keys()) {
    const {
      workspace,
      original,
      originalFiles,
      before,
      restore,
      restoreFailure,
      graph,
      sha256,
    } = prepareSample({ root, legacy, seed, baseline }, markers, idx);
    await verifyFailures({ restore: restoreFailure, baseline });
    const upgraded = restore("upgrade");
    for (let i = 0; i < 2; i++) {
      const current = new SqliteStore(upgraded.path);
      try {
        assert.deepEqual(current.workflow("c-idle", "run"), graph);
        assert.equal(current.listSessions(workspace).length, 3);
      } finally {
        current.close();
      }
      assert.deepEqual(baseline(upgraded.path, 3), before);
      checkTables(upgraded.path, true);
    }
    const frozen = inventory(upgraded.path);
    await runtime.boot(upgraded.projectRoot, workspace, true);
    assert.deepEqual(inventory(upgraded.path), frozen);
    const recovered = await rollbackTwice(
      { Old, runtime, workspace, baseline, before, graph },
      restore("rollback"),
    );
    assert.deepEqual(inventory(original.path), originalFiles);
    assert.deepEqual(inventory(upgraded.path), frozen);
    // A read-only WAL connection can itself create empty sidecars. Only open
    // it after both independent file inventories have been compared.
    assert.deepEqual(baseline(upgraded.path, 3), before);
    assert.deepEqual(readdirSync(workspace), []);
    summaries.push({
      sha256,
      oldEvents: before.event.length,
      recoveredEvents: recovered.event.length,
    });
  }
  assert.equal(runtime.launches(), 6);
  console.log(
    JSON.stringify({
      probe: "old-runtime",
      runner: runtime.sha256,
      summaries,
      refusals: 2,
      rollbackStarts: 4,
      startupFailures: 6,
      retryOpens: 6,
      nativeTurns: 0,
    }),
  );
}

async function rollbackTwice(
  { Old, runtime, workspace, baseline, before, graph },
  rollback,
) {
  let recovered;
  for (let i = 0; i < 2; i++) {
    await runtime.boot(rollback.projectRoot, workspace, false);
    const { runner_process: processes, ...data } = baseline(rollback.path, 2);
    assert.equal(processes.length, i + 1);
    assert(processes.every((p) => p.status === "exited"));
    assert.deepEqual(data.event.slice(0, before.event.length), before.event);
    assert.deepEqual(
      data.event.slice(before.event.length).map((e) => e.type),
      ["session.status", "approval.resolved"],
    );
    assert.equal(data.approval.length, 1);
    assert.equal(data.approval[0].status, "expired");
    assert.equal(data.approval[0].decision, null);
    assert.equal(data.turn.filter((t) => t.status === "interrupted").length, 2);
    if (recovered) assert.deepEqual(data, recovered);
    recovered = data;
  }
  const old = new Old(rollback.path);
  try {
    assert.deepEqual(old.workflow("c-idle", "run"), graph);
  } finally {
    old.close();
  }
  return recovered;
}

function prepareSample({ root, legacy, seed, baseline }, markers, idx) {
  const { Old } = legacy;
  const marker = markers[idx];
  const workspace = join(root, `workspace-${idx}`);
  mkdirSync(workspace);
  const directory = (name) => {
    const projectRoot = join(root, `sample-${idx}`, name, "ai.corax.desktop");
    mkdirSync(projectRoot, { recursive: true, mode: 0o700 });
    return {
      projectRoot,
      path: legacy.workspaceDatabasePath(projectRoot, workspace),
    };
  };
  const original = directory("original");
  const source = new Old(original.path);
  let graph, snapshot;
  try {
    graph = seed(source, workspace, legacy, marker);
    snapshot = join(dirname(original.path), source.backup());
  } finally {
    source.close();
  }
  const sha256 = receipt(snapshot, "created");
  const before = baseline(original.path, 2);
  assert.equal(before.event.length, 12);
  assert.equal(before.approval[0].status, "requested");
  assert(
    before.conversation.every(
      (c) => JSON.parse(c.context_json).marker === marker,
    ),
  );
  assert(!JSON.stringify(before).includes(markers[1 - idx]));
  assert.deepEqual(baseline(snapshot, 2), before);
  const originalFiles = inventory(original.path);
  function restore(name) {
    const copy = directory(name);
    new Old(copy.path).close();
    assert.equal(fileDigest(snapshot), sha256);
    copyFileSync(snapshot, copy.path);
    assert.equal(fileDigest(copy.path), sha256);
    assert.deepEqual(baseline(copy.path, 2), before);
    return copy;
  }
  function restoreFailure(name) {
    const isolatedWorkspace = join(root, `workspace-${idx}-${name}`);
    mkdirSync(isolatedWorkspace);
    const projectRoot = join(root, `sample-${idx}`, name, "ai.corax.desktop");
    mkdirSync(projectRoot, { recursive: true, mode: 0o700 });
    const path = workspaceDatabasePath(projectRoot, isolatedWorkspace);
    const seedPath = join(projectRoot, "seed", "history.sqlite");
    const source = new Old(seedPath);
    let snapshot;
    try {
      seed(source, isolatedWorkspace, legacy, marker);
      snapshot = join(dirname(seedPath), source.backup());
    } finally {
      source.close();
    }
    const digest = receipt(snapshot, "created");
    new Old(path).close();
    copyFileSync(snapshot, path);
    assert.equal(fileDigest(path), digest);
    const before = baseline(path, 2);
    assert.equal(before.event.length, 12);
    return { projectRoot, workspace: isolatedWorkspace, path, before };
  }
  return {
    workspace,
    original,
    originalFiles,
    before,
    restore,
    restoreFailure,
    graph,
    sha256,
  };
}
