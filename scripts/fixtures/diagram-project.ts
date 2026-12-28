import assert from "node:assert/strict";
import {
  closeSync,
  fstatSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  rmdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import {
  registerAsset,
  updateAsset,
  type DevInstance,
} from "../../apps/runner/src/isolation/manifest.js";

// Only the outer test supplies source. The simulated agent has no file tools.
const original = `export async function callback(id, valid, ledger, notify) {
  if (!valid) throw new Error('signature');
  ledger.credit(id);
  try { await notify(id); } catch (error) { queue.retry(id); }
  return true;
}
function audit(ok) {
  ok && observe();
  try { record(); save(); } catch (fault) { recover(); }
  if (ok) {} finish();
}
function caller() {
  return true;
}`;
const fixed = original
  .replace(
    "  ledger.credit(id);",
    "  if (ledger.has(id)) return false;\n  ledger.credit(id);",
  )
  .replace("try { record(); save(); }", "record(); try { save(); }");
export function diagramProject(initial: DevInstance) {
  const { workspace, instanceId, instanceDir, coraxVersion } = initial.manifest;
  const directory = join(workspace, "payments");
  const directoryId = instanceId + ":diagram-directory";
  const file = join(directory, "callback.js");
  const assetId = instanceId + ":diagram-source";
  const root = lstatSync(workspace);
  assert(
    /^dev-window-probe-[a-f0-9-]{36}$/.test(instanceId) &&
      workspace === join(instanceDir, "workspace") &&
      root.isDirectory() &&
      realpathSync(workspace) === workspace &&
      readdirSync(workspace).length === 0,
  );
  let instance = registerAsset(initial, {
    assetId: directoryId,
    assetType: "temporary_directory",
    scope: "app",
    locator: directory,
    createdBy: "corax/" + coraxVersion,
    createdAt: new Date().toISOString(),
    owner: "corax_owned",
    creationIntentId: directoryId,
    dependencies: [instanceId + ":workspace"],
    cleanupPolicy: "remove_if_empty",
    userData: false,
    secretBearing: false,
    status: "planned",
  });
  instance = registerAsset(instance, {
    assetId,
    assetType: "fixture_source",
    scope: "app",
    locator: file,
    createdBy: "corax/" + coraxVersion,
    createdAt: new Date().toISOString(),
    owner: "corax_owned",
    creationIntentId: assetId,
    dependencies: [directoryId],
    cleanupPolicy: "verify_inode_and_fixture_then_unlink",
    userData: false,
    secretBearing: false,
    status: "planned",
  });
  let created: ReturnType<typeof lstatSync> | undefined;
  let fd: number | undefined,
    expected = "",
    index = 0;
  function verify() {
    const dir = lstatSync(workspace);
    assert(
      dir.isDirectory() &&
        dir.dev === root.dev &&
        dir.ino === root.ino &&
        realpathSync(workspace) === workspace,
    );
    if (created) {
      const current = lstatSync(directory);
      assert(
        current.isDirectory() &&
          current.dev === created.dev &&
          current.ino === created.ino &&
          realpathSync(directory) === directory,
      );
      assert.deepEqual(
        readdirSync(directory),
        fd === undefined ? [] : ["callback.js"],
      );
    }
    if (fd === undefined) return;
    const entry = lstatSync(file),
      owned = fstatSync(fd);
    assert(
      entry.isFile() &&
        entry.nlink === 1 &&
        entry.dev === owned.dev &&
        entry.ino === owned.ino &&
        entry.size === Buffer.byteLength(expected),
    );
    assert.equal(readFileSync(file, "utf8"), expected);
  }
  return {
    stage(name: string) {
      if (name === "passed") return;
      assert.equal(name, ["ready", "first", "second"][index]);
      verify();
      if (fd === undefined) {
        mkdirSync(directory, { mode: 0o700 });
        created = lstatSync(directory);
        verify();
        instance = updateAsset(instance, directoryId, {
          status: "created",
          expectedIdentity: { device: created.dev, inode: created.ino },
        });
        fd = openSync(file, "wx+", 0o600);
        const { dev, ino } = fstatSync(fd);
        instance = updateAsset(instance, assetId, {
          status: "created",
          expectedIdentity: { device: dev, inode: ino },
        });
      }
      const text = index === 1 ? fixed : original;
      ftruncateSync(fd, 0);
      assert.equal(writeSync(fd, text, 0, "utf8"), Buffer.byteLength(text));
      expected = text;
      verify();
      index++;
    },
    close() {
      try {
        verify();
        if (fd !== undefined) {
          unlinkSync(file);
          const descriptor = fd;
          fd = undefined;
          closeSync(descriptor);
        }
        instance = updateAsset(instance, assetId, { status: "removed" });
        if (created) {
          verify();
          rmdirSync(directory);
        }
        return updateAsset(instance, directoryId, { status: "removed" });
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
    },
  };
}
