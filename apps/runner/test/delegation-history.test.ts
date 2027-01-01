import { fixtureLink } from "./fixtures/filesystem-link.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  createDevInstance,
  retainFailure,
  updateAsset,
} from "../src/isolation/manifest.js";
import {
  SqliteStore,
  workspaceDatabasePath,
} from "../src/persistence/sqlite-store.js";
import { fileDigest } from "../src/persistence/backup.js";
import {
  bindDelegationHistory,
  checkedDelegationHistory,
  delegationWorkspace,
  planDelegationAsset,
} from "../../../scripts/fixtures/delegation-history.js";

function project(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-test-probe-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const id = "dev-delegation-" + randomUUID();
  const workspace = delegationWorkspace(root, id);
  const planned = planDelegationAsset(
    createDevInstance({
      projectRoot: root,
      workspace,
      instanceId: id,
      coraxVersion: "test",
    }),
    "workspace",
  );
  mkdirSync(workspace, { mode: 0o700 });
  const info = lstatSync(workspace);
  const pending = planDelegationAsset(
    updateAsset(planned, id + ":workspace", {
      status: "created",
      expectedIdentity: { device: info.dev, inode: info.ino },
    }),
    "history",
  );
  const path = workspaceDatabasePath(workspace);
  const store = new SqliteStore(path);
  t.after(() => store.close());
  const instance = bindDelegationHistory(pending);
  const check = (name?: string) => checkedDelegationHistory(root, id, name);
  return { root, id, workspace, instance, path, store, check };
}

test("read-only delegation preserves one local history after shutdown and rejects a replacement", (t) => {
  const { path, store, check, root } = project(t);
  assert.equal(check().folder, dirname(path));
  store.close();
  assert.equal(check().folder, dirname(path));
  const saved = join(root, "saved.sqlite");
  renameSync(path, saved);
  copyFileSync(saved, path);
  assert.throws(() => check());
  assert.equal(fileDigest(saved), fileDigest(path));
});

test("delegation restore checks the selected workspace, backup receipt, digest and completed run", (t) => {
  const a = project(t),
    b = project(t);
  const name = a.store.backup();
  a.store.close();
  b.store.close();
  const backup = join(dirname(a.path), name);
  assert.equal(a.check(name).sha256, fileDigest(backup));
  assert.throws(() => a.check());
  assert.throws(() => a.check("../" + name));
  const other = join(dirname(b.path), name);
  copyFileSync(backup, other);
  copyFileSync(backup + ".json", other + ".json");
  assert.throws(() => b.check(name));
  writeFileSync(backup, "altered");
  assert.throws(() => a.check(name));
  copyFileSync(other, backup);
  retainFailure(a.instance, "smoke");
  assert.throws(() => a.check(name));
});

for (const fault of ["extra", "linked", "unregistered"]) {
  test("read-only delegation preserves and rejects " + fault + " data", (t) => {
    const { store, check, workspace, path, root } = project(t);
    store.close();
    const unexpected = join(
      fault === "extra" ? workspace : dirname(path),
      fault === "linked" ? "history.sqlite-wal" : "unexpected",
    );
    let retained = unexpected;
    if (fault === "linked") {
      const target = join(root, "foreign");
      writeFileSync(target, "keep");
      retained = fixtureLink(target, unexpected);
    } else writeFileSync(unexpected, "keep");
    assert.throws(() => check());
    assert.equal(readFileSync(retained, "utf8"), "keep");
  });
}
