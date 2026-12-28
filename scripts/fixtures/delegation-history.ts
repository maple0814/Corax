import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { record } from "@corax/protocol";
import {
  registerAsset,
  updateAsset,
  type DevInstance,
} from "../../apps/runner/src/isolation/manifest.js";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { fileDigest } from "../../apps/runner/src/persistence/backup.js";
import { returnedDatabase } from "./project-probe.js";

export type DelegationSnapshot = { instanceId: string; backupName?: string };

export function delegationWorkspace(root: string, id: string) {
  assert(
    /^dev-delegation-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id),
  );
  return join(root, ".corax", "dev", id, "workspace");
}

export function planDelegationAsset(
  instance: DevInstance,
  kind: "workspace" | "history",
) {
  const { instanceId, workspace, coraxVersion } = instance.manifest;
  assert.equal(
    workspace,
    delegationWorkspace(instance.projectRoot, instanceId),
  );
  const assetId = `${instanceId}:${kind}`;
  return registerAsset(instance, {
    assetId,
    assetType: kind === "workspace" ? "test_project" : "sqlite_database",
    scope: "workspace",
    locator:
      kind === "workspace" ? workspace : workspaceDatabasePath(workspace),
    createdBy: `corax/${coraxVersion}`,
    createdAt: new Date().toISOString(),
    owner: "user_data",
    creationIntentId: assetId,
    dependencies: [
      `${instanceId}:${kind === "workspace" ? "instance-dir" : "workspace"}`,
    ],
    cleanupPolicy: "retain_until_user_data_delete",
    userData: true,
    secretBearing: false,
    status: "planned",
  });
}

export function bindDelegationHistory(instance: DevInstance) {
  const { workspace, instanceId } = instance.manifest;
  const database = returnedDatabase(workspace);
  return updateAsset(instance, `${instanceId}:history`, {
    status: "created",
    expectedIdentity: { database },
  });
}

// The restore parent chooses the instance before launch. IPC supplies no paths.
export function checkedDelegationHistory(
  root: string,
  id: string,
  backupName?: string,
) {
  const workspace = delegationWorkspace(root, id);
  const dir = dirname(workspace);
  const manifest = join(dir, "manifest.json");
  assert.equal(realpathSync(workspace), workspace);
  const project = lstatSync(workspace);
  const info = lstatSync(manifest);
  assert(
    project.isDirectory() &&
      info.isFile() &&
      info.nlink === 1 &&
      info.size <= 65536,
  );
  const data: unknown = JSON.parse(readFileSync(manifest, "utf8"));
  assert(
    record(data) &&
      data.schemaVersion === 1 &&
      data.mode === "dev-isolated" &&
      data.instanceId === id &&
      data.instanceDir === dir &&
      data.workspace === workspace &&
      !data.cleanupFailure &&
      Array.isArray(data.assets),
  );
  const path = workspaceDatabasePath(workspace);
  const database = returnedDatabase(workspace, backupName);
  for (const kind of ["workspace", "history"] as const) {
    const assets = data.assets.filter(
      (a: unknown) => record(a) && a.assetId === `${id}:${kind}`,
    );
    const asset: unknown = assets[0];
    assert(
      assets.length === 1 &&
        record(asset) &&
        asset.status === "created" &&
        asset.owner === "user_data" &&
        asset.userData === true &&
        asset.scope === "workspace" &&
        asset.cleanupPolicy === "retain_until_user_data_delete" &&
        record(asset.expectedIdentity),
    );
    if (kind === "workspace") {
      assert(
        asset.assetType === "test_project" &&
          asset.locator === workspace &&
          asset.expectedIdentity.device === project.dev &&
          asset.expectedIdentity.inode === project.ino,
      );
    } else {
      assert(
        asset.assetType === "sqlite_database" &&
          asset.locator === path &&
          asset.expectedIdentity.database === database,
      );
    }
  }
  const folder = dirname(path);
  if (backupName !== undefined) {
    const backup = join(folder, backupName);
    const size = lstatSync(backup).size;
    assert(
      size > 0 &&
        size <= 16 * 1024 * 1024 &&
        lstatSync(backup + ".json").size <= 8192,
    );
    const receipt: unknown = JSON.parse(readFileSync(backup + ".json", "utf8"));
    assert(
      record(receipt) &&
        receipt.schemaVersion === 1 &&
        receipt.assetType === "sqlite_backup" &&
        receipt.owner === "user_data" &&
        receipt.userData === true &&
        receipt.status === "created" &&
        receipt.cleanupPolicy === "retain_until_user_data_delete" &&
        receipt.workspaceId === basename(folder) &&
        receipt.locator === backupName &&
        receipt.sha256 === fileDigest(backup),
    );
    return { folder, sha256: receipt.sha256 };
  }
  return { folder };
}
