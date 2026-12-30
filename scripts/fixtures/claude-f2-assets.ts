import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rootIdentity } from "../../apps/runner/src/workspace/approved-files.js";
import { homedir } from "node:os";
import { join } from "node:path";
import { mkdirSync, realpathSync, rmSync, lstatSync } from "node:fs";
import { CORAX_VERSION } from "@corax/protocol";
import {
  createDevInstance,
  registerAsset,
  updateAsset,
  retainFailure,
  type AssetRecord,
} from "../../apps/runner/src/isolation/manifest.js";
import { cleanupDevInstance } from "../../apps/runner/src/isolation/cleanup.js";
export function assets() {
  const root = join(realpathSync(homedir()), ".corax");
  assert(
    realpathSync(root) === root &&
      lstatSync(join(root, ".root-manifest.json")).isFile(),
  );
  const instanceId = `dev-claude-f2-${randomUUID()}`;
  const workspace = join(root, "dev", instanceId, "fixture");
  let instance = createDevInstance({
    projectRoot: root,
    instanceId,
    workspace,
    coraxVersion: CORAX_VERSION,
  });
  function plan(name: string, locator: string) {
    const assetId = `${instanceId}:${name}`;
    instance = registerAsset(instance, {
      assetId,
      assetType: name,
      locator,
      scope: "app",
      createdBy: `corax/${CORAX_VERSION}`,
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: assetId,
      dependencies: [`${instanceId}:instance-dir`],
      cleanupPolicy: "verify_identity_before_cleanup",
      userData: false,
      secretBearing: name === "loopback",
      status: "planned",
    });
    return (patch: Partial<AssetRecord>) => {
      instance = updateAsset(instance, assetId, patch);
    };
  }
  const dir = plan("fixture", workspace);
  mkdirSync(workspace, { mode: 0o700 });
  const identity = rootIdentity(workspace);
  dir({ status: "created", expectedIdentity: { identity } });
  return {
    workspace,
    plan,
    close() {
      try {
        assert(
          !instance.manifest.assets.some(
            (a) =>
              a.assetId !== `${instanceId}:instance-dir` &&
              a.assetType !== "fixture" &&
              a.status !== "removed",
          ),
        );
        assert(rootIdentity(workspace) === identity);
        rmSync(workspace, { recursive: true });
        dir({ status: "removed" });
        assert(cleanupDevInstance(instance).removed);
        console.log("cleanup verified");
      } catch {
        retainFailure(instance, "smoke");
        throw Error("cleanup_failed");
      }
    },
  };
}
export type Assets = ReturnType<typeof assets>;
