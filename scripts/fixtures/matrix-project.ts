import assert from "node:assert/strict";
import { lstatSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isRunFact, type CoraxEvent } from "@corax/protocol";
import {
  registerAsset,
  retainFailure,
  updateAsset,
  type DevInstance,
} from "../../apps/runner/src/isolation/manifest.js";
import {
  ApprovedFiles,
  checksum,
} from "../../apps/runner/src/workspace/approved-files.js";

export const marker = { path: "task.txt", text: "CORAX_MATRIX" };
export const markerDigest = checksum(marker.text);

export class MatrixProjectFailure extends Error {
  constructor(readonly reason: "no_artifact" | "verified_after_failure") {
    super(reason);
  }
}

export function planMatrixProject(instance: DevInstance) {
  const { workspace, instanceId, coraxVersion } = instance.manifest;
  assert(
    workspace === join(instance.projectRoot, ".corax", `${instanceId}-project`),
  );
  for (const [suffix, assetType, locator] of [
    ["workspace", "test_project", workspace],
    ["result", "workspace_file", join(workspace, marker.path)],
    ["receipt", "project_receipt", workspace + ".receipt"],
  ] as const) {
    const assetId = `${instanceId}:${suffix}`;
    instance = registerAsset(instance, {
      assetId,
      assetType,
      locator,
      scope: "workspace",
      createdBy: `corax/${coraxVersion}`,
      createdAt: new Date().toISOString(),
      owner: "user_data",
      creationIntentId: assetId,
      dependencies: suffix === "workspace" ? [] : [`${instanceId}:workspace`],
      cleanupPolicy: "retain_until_user_data_delete",
      userData: true,
      secretBearing: false,
      status: "planned",
    });
  }
  return instance;
}

export function checkMatrixResult(files: ApprovedFiles, events: CoraxEvent[]) {
  files.check();
  const entries = readdirSync(files.root).sort();
  const history = lstatSync(join(files.root, ".corax"), {
    throwIfNoEntry: false,
  });
  if (history) assert(history.isDirectory() && !history.isSymbolicLink());
  assert.deepEqual(entries, history ? [".corax", marker.path] : [marker.path]);
  const receipts = events.filter(
    (e) => e.type === "run.fact" && e.payload.state === "created",
  );
  assert(receipts.length === 1);
  const created = receipts[0].payload;
  assert(
    isRunFact(created) &&
      created.file === marker.path &&
      created.sha256 === markerDigest,
  );
  const path = join(files.root, marker.path);
  const before = lstatSync(path, { bigint: true });
  assert(
    before.isFile() &&
      before.nlink === 1n &&
      before.size === BigInt(marker.text.length) &&
      `${before.dev}:${before.ino}` === created.identity,
  );
  assert.deepEqual(files.read(marker.path), marker);
  files.check();
  const after = lstatSync(path, { bigint: true });
  assert(
    after.dev === before.dev &&
      after.ino === before.ino &&
      after.nlink === 1n &&
      after.ctimeNs === before.ctimeNs,
  );
  return {
    identity: created.identity,
    sha256: markerDigest,
    bytes: marker.text.length,
    ctimeNs: String(after.ctimeNs),
  };
}

// This is a retained project, never an input to instance cleanup.
export function retainMatrixProject(
  instance: DevInstance,
  files: ApprovedFiles,
  events: CoraxEvent[],
  failed: boolean,
) {
  try {
    files.check();
    if (
      failed &&
      !events.some(
        (e) => e.type === "run.fact" && e.payload.state === "created",
      ) &&
      readdirSync(files.root).every((name) => name === ".corax") &&
      !lstatSync(files.root + ".receipt", { throwIfNoEntry: false })
    )
      throw new MatrixProjectFailure("no_artifact");
    // A failed replay does not undo an independently verified creation.
    const expectedIdentity = checkMatrixResult(files, events);
    instance = updateAsset(instance, `${instance.manifest.instanceId}:result`, {
      status: "created",
      expectedIdentity,
    });
    instance = writeProjectReceipt(instance);
    if (failed) throw new MatrixProjectFailure("verified_after_failure");
    return instance;
  } catch (error) {
    // The caller still has the pre-result manifest, which may now be stale.
    retainFailure(instance, "smoke");
    throw error;
  }
}

function writeProjectReceipt(instance: DevInstance) {
  const { instanceId, workspace } = instance.manifest;
  const receipt = workspace + ".receipt";
  const assets = instance.manifest.assets.filter(
    (a) => a.owner === "user_data",
  );
  assert(assets.length === 3 && assets[2].locator === receipt);
  writeFileSync(
    receipt,
    JSON.stringify({
      schemaVersion: 1,
      probe: "codex-create-matrix",
      assets: assets.slice(0, 2),
    }) + "\n",
    { flag: "wx", mode: 0o600, flush: true },
  );
  const st = lstatSync(receipt, { bigint: true });
  assert(st.isFile() && st.nlink === 1n);
  return updateAsset(instance, `${instanceId}:receipt`, {
    status: "created",
    expectedIdentity: { device: String(st.dev), inode: String(st.ino) },
  });
}
