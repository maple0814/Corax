import { cleanupDevInstance } from "../isolation/cleanup.js";
import {
  registerAsset,
  updateAsset,
  type DevInstance,
} from "../isolation/manifest.js";

export type AssetManifestWriter = typeof updateAsset;

export type RunnerAssetRegistry = {
  readonly instance: DevInstance;
  markTokenCreated(): void;
  markProcessCreated(identity: Record<string, string | number | null>): void;
  markListenerCreated(port: number): void;
  markTokenRemoved(): void;
  markProcessRemoved(): void;
  markListenerRemoved(): void;
  registerUserDataAsset(asset: {
    assetId: string;
    assetType: string;
    locator: string;
    cleanupPolicy: string;
    secretBearing?: boolean;
  }): void;
  cleanup(): ReturnType<typeof cleanupDevInstance>;
};

export function createRunnerAssetRegistry(
  initial: DevInstance,
  coraxVersion: string,
  writer: AssetManifestWriter = updateAsset,
): RunnerAssetRegistry {
  const instanceId = initial.manifest.instanceId;
  const listenerAssetId = `${instanceId}:runner-listener`;
  const processAssetId = `${instanceId}:codex-app-server`;
  const tokenAssetId = `${instanceId}:runner-session-token`;
  let current = initial;

  try {
    current = registerAsset(current, {
      assetId: listenerAssetId,
      assetType: "loopback_listener",
      scope: "app",
      locator: "planned:127.0.0.1",
      createdBy: `corax/${coraxVersion}`,
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: listenerAssetId,
      expectedIdentity: { host: "127.0.0.1", status: "planned" },
      dependencies: [`${instanceId}:instance-dir`],
      cleanupPolicy: "close_before_instance_cleanup",
      userData: false,
      secretBearing: false,
      status: "planned",
    });
    current = registerAsset(current, {
      assetId: processAssetId,
      assetType: "process",
      scope: "app",
      locator: "command:codex app-server --listen stdio://",
      createdBy: `corax/${coraxVersion}`,
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: processAssetId,
      expectedIdentity: {
        parentPid: process.pid,
        executable: "codex",
        status: "planned",
      },
      dependencies: [`${instanceId}:instance-dir`],
      cleanupPolicy: "terminate_verified_process_tree",
      userData: false,
      secretBearing: false,
      status: "planned",
    });
    current = registerAsset(current, {
      assetId: tokenAssetId,
      assetType: "ephemeral_token",
      scope: "app",
      locator: "memory:runner-bootstrap-session-token",
      createdBy: `corax/${coraxVersion}`,
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: tokenAssetId,
      expectedIdentity: { kind: "random_ephemeral", runnerPid: process.pid },
      dependencies: [listenerAssetId],
      cleanupPolicy: "invalidate_after_listener_closes",
      userData: false,
      secretBearing: true,
      status: "planned",
    });
  } catch (error) {
    const cleanup = cleanupDevInstance(current);
    if (!cleanup.removed) {
      throw new Error(
        `Runner asset registration failed and retained manifest: ${cleanup.retained.join(", ")}`,
        { cause: error },
      );
    }
    throw error;
  }

  const update = (
    assetId: string,
    fields: Parameters<typeof updateAsset>[2],
  ): void => {
    current = writer(current, assetId, fields);
  };

  return {
    get instance(): DevInstance {
      return current;
    },
    markTokenCreated: () => update(tokenAssetId, { status: "created" }),
    markProcessCreated: (identity) =>
      update(processAssetId, {
        locator: `pid:${identity.pid}`,
        expectedIdentity: identity,
        status: "created",
      }),
    markListenerCreated: (port) =>
      update(listenerAssetId, {
        locator: `127.0.0.1:${port}`,
        expectedIdentity: { host: "127.0.0.1", port, pid: process.pid },
        status: "created",
      }),
    markTokenRemoved: () => update(tokenAssetId, { status: "removed" }),
    markProcessRemoved: () => update(processAssetId, { status: "removed" }),
    markListenerRemoved: () => update(listenerAssetId, { status: "removed" }),
    registerUserDataAsset: (asset) => {
      current = registerAsset(current, {
        assetId: asset.assetId,
        assetType: asset.assetType,
        scope: "user",
        locator: asset.locator,
        createdBy: `corax/${coraxVersion}`,
        createdAt: new Date().toISOString(),
        owner: "user_data",
        creationIntentId: asset.assetId,
        dependencies: [`${instanceId}:instance-dir`],
        cleanupPolicy: asset.cleanupPolicy,
        userData: true,
        secretBearing: asset.secretBearing ?? false,
        status: "created",
      });
    },
    cleanup: () => cleanupDevInstance(current),
  };
}
