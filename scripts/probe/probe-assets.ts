import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  statSync,
  unlinkSync,
} from "node:fs";
import {
  registerAsset,
  updateAsset,
  type DevInstance,
} from "../../apps/runner/src/isolation/manifest.js";
import type { AppServerIdentity } from "../../apps/runner/src/codex/process-tree.js";

const expectedOutput = "CORAX_APPROVAL_PROBE";

export type ProbeAssetIds = {
  workspace: string;
  output: string;
  process: string;
};

export function registerProbeIntents(
  instance: DevInstance,
  options: {
    probeId: string;
    instanceId: string;
    workspacePath: string;
    outputPath: string;
    processId: string;
  },
): { instance: DevInstance; ids: ProbeAssetIds } {
  const ids = {
    workspace: `${options.instanceId}:probe-workspace`,
    output: `${options.instanceId}:probe-output-file`,
    process: options.processId,
  };
  let next = registerAsset(instance, {
    assetId: ids.workspace,
    assetType: "temporary_directory",
    scope: "app",
    locator: options.workspacePath,
    createdBy: `corax/probe/${options.probeId}`,
    createdAt: new Date().toISOString(),
    owner: "corax_owned",
    creationIntentId: ids.workspace,
    expectedIdentity: { state: "planned" },
    dependencies: [`${options.instanceId}:instance-dir`],
    cleanupPolicy: "remove_only_if_empty_after_process_tree_is_stopped",
    userData: false,
    secretBearing: false,
    status: "planned",
  });
  next = registerAsset(next, {
    assetId: ids.output,
    assetType: "workspace_file",
    scope: "workspace",
    locator: options.outputPath,
    createdBy: `corax/probe/${options.probeId}`,
    createdAt: new Date().toISOString(),
    owner: "corax_owned",
    creationIntentId: ids.output,
    expectedIdentity: { state: "planned" },
    dependencies: [ids.workspace],
    cleanupPolicy: "remove_only_after_exact_content_and_identity_check",
    userData: false,
    secretBearing: false,
    status: "planned",
  });
  next = registerAsset(next, {
    assetId: ids.process,
    assetType: "process",
    scope: "app",
    locator: "command:codex app-server --listen stdio://",
    createdBy: `corax/probe/${options.probeId}`,
    createdAt: new Date().toISOString(),
    owner: "corax_owned",
    creationIntentId: ids.process,
    expectedIdentity: { state: "planned", parentPid: process.pid },
    dependencies: [`${options.instanceId}:instance-dir`],
    cleanupPolicy: "terminate_verified_process_tree",
    userData: false,
    secretBearing: false,
    status: "planned",
  });
  return { instance: next, ids };
}

export function recordWorkspaceCreated(
  instance: DevInstance,
  assetId: string,
  workspacePath: string,
): DevInstance {
  const info = statSync(workspacePath);
  return updateAsset(instance, assetId, {
    expectedIdentity: { dev: info.dev, ino: info.ino },
    status: "created",
  });
}

export function recordProcessCreated(
  instance: DevInstance,
  assetId: string,
  identity: AppServerIdentity,
): DevInstance {
  return updateAsset(instance, assetId, {
    locator: `pid:${identity.pid}`,
    expectedIdentity: { ...identity },
    status: "created",
  });
}

export function recordAssetRemoved(
  instance: DevInstance,
  assetId: string,
): DevInstance {
  return updateAsset(instance, assetId, { status: "removed" });
}

export function removeProbeOutput(
  instance: DevInstance,
  options: {
    assetId: string;
    outputPath: string;
    wasApproved: boolean;
  },
): DevInstance {
  if (!existsSync(options.outputPath)) {
    if (options.wasApproved) throw new Error("accepted_file_missing");
    return updateAsset(instance, options.assetId, {
      expectedIdentity: { state: "not_created_after_decline" },
      status: "removed",
    });
  }
  if (!options.wasApproved) throw new Error("file_exists_without_approval");
  const info = lstatSync(options.outputPath);
  const contents = readFileSync(options.outputPath, "utf8");
  if (
    info.isSymbolicLink() ||
    !info.isFile() ||
    ![expectedOutput, `${expectedOutput}\n`].includes(contents)
  ) {
    throw new Error("accepted_file_identity_or_content_unverified");
  }
  const digest = createHash("sha256").update(contents, "utf8").digest("hex");
  instance = updateAsset(instance, options.assetId, {
    expectedIdentity: { dev: info.dev, ino: info.ino, sha256: digest },
    status: "created",
  });
  const current = lstatSync(options.outputPath);
  const currentDigest = createHash("sha256")
    .update(readFileSync(options.outputPath))
    .digest("hex");
  if (
    current.isSymbolicLink() ||
    !current.isFile() ||
    current.dev !== info.dev ||
    current.ino !== info.ino ||
    currentDigest !== digest
  ) {
    throw new Error("accepted_file_changed_before_cleanup");
  }
  unlinkSync(options.outputPath);
  return updateAsset(instance, options.assetId, {
    expectedIdentity: { state: "removed", sha256: digest },
    status: "removed",
  });
}

export function removeEmptyWorkspace(
  instance: DevInstance,
  assetId: string,
  workspacePath: string,
): DevInstance {
  if (!existsSync(workspacePath)) {
    return updateAsset(instance, assetId, {
      expectedIdentity: { state: "removed_before_creation" },
      status: "removed",
    });
  }
  const current = lstatSync(workspacePath);
  const expected = instance.manifest.assets.find(
    (asset) => asset.assetId === assetId,
  )?.expectedIdentity;
  if (
    current.isSymbolicLink() ||
    !current.isDirectory() ||
    current.dev !== expected?.dev ||
    current.ino !== expected?.ino ||
    readdirSync(workspacePath).length > 0
  ) {
    throw new Error("probe_workspace_not_empty_or_identity_changed");
  }
  rmdirSync(workspacePath);
  return updateAsset(instance, assetId, {
    expectedIdentity: { state: "removed" },
    status: "removed",
  });
}
