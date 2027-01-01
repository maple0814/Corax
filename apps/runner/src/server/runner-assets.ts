import { randomUUID } from "node:crypto";
import { cleanupDevInstance } from "../isolation/cleanup.js";
import {
  registerAsset,
  updateAsset,
  type DevInstance,
} from "../isolation/manifest.js";

export type AssetManifestWriter = typeof updateAsset;

export type RunnerAssetRegistry = {
  readonly instance: DevInstance;
  planTerminal?(
    slot: number,
    tool: string,
  ): (
    status: "created" | "removed" | "failed",
    identity: Record<string, string | number | null>,
  ) => void;
  planGitProcess?(
    tool: "git" | "gh",
  ): (
    status: "removed" | "failed",
    identity: Record<string, string | number | null>,
  ) => void;
  planClaudeAsset(
    kind: "process" | "directory" | "loopback_listener",
    locator: string,
    runtime?: "codex" | "claude" | "gemini" | "antigravity" | "grok-build",
  ): (
    status: "created" | "removed" | "failed",
    identity?: Record<string, string | number | null>,
  ) => void;
  planGeminiAsset?(
    kind: "process" | "directory",
    locator: string,
  ): (
    status: "created" | "removed" | "failed",
    identity?: Record<string, string | number | null>,
  ) => void;
  markTokenCreated(): void;
  markProcessStage(stage: "deferred" | "spawning"): void;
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
    planGitProcess(tool) {
      return this.planTerminal!(-1, tool);
    },
    planTerminal(slot, tool) {
      // Synchronous, non-overlapping invocations reuse a bounded manifest slot.
      const assetId = `${instanceId}:workbench:${slot < 0 ? tool : "terminal-" + slot}`;
      const expectedIdentity = {
        parentPid: process.pid,
        executable: tool,
        request: randomUUID(),
      };
      if (current.manifest.assets.some((a) => a.assetId === assetId))
        update(assetId, { status: "planned", expectedIdentity });
      else
        current = registerAsset(current, {
          assetId,
          assetType: "process",
          scope: "app",
          locator: "command:" + tool,
          createdBy: `corax/${coraxVersion}`,
          createdAt: new Date().toISOString(),
          owner: "corax_owned",
          creationIntentId: assetId,
          expectedIdentity,
          dependencies: [`${instanceId}:instance-dir`],
          cleanupPolicy: "close_before_instance_cleanup",
          userData: false,
          secretBearing: false,
          status: "planned",
        });
      return (status, identity) =>
        update(assetId, {
          status,
          expectedIdentity: { ...expectedIdentity, ...identity },
        });
    },
    planClaudeAsset: runtimeAssetPlanner(
      () => current,
      (instance) => {
        current = instance;
      },
      coraxVersion,
      writer,
    ),
    planGeminiAsset(kind, locator) {
      const assetId = `${instanceId}:gemini:${randomUUID()}`;
      const expectedIdentity = { locator };
      current = registerAsset(current, {
        assetId,
        assetType: kind,
        scope: "app",
        locator,
        createdBy: `corax/${coraxVersion}`,
        createdAt: new Date().toISOString(),
        owner: "corax_owned",
        creationIntentId: assetId,
        expectedIdentity,
        dependencies: [`${instanceId}:instance-dir`],
        cleanupPolicy: "close_before_instance_cleanup",
        userData: false,
        secretBearing: true,
        status: "planned",
      });
      return (status, identity) =>
        update(assetId, {
          status,
          expectedIdentity: { ...expectedIdentity, ...identity },
        });
    },
    markTokenCreated: () => update(tokenAssetId, { status: "created" }),
    markProcessStage: (stage) =>
      update(processAssetId, {
        expectedIdentity: {
          parentPid: process.pid,
          executable: "codex",
          status: stage,
        },
      }),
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

export function runtimeAssetPlanner(
  read: () => DevInstance,
  write: (instance: DevInstance) => void,
  coraxVersion: string,
  writer: AssetManifestWriter = updateAsset,
): RunnerAssetRegistry["planClaudeAsset"] {
  const instanceId = read().manifest.instanceId;
  const update = (id: string, fields: Parameters<typeof updateAsset>[2]) =>
    write(writer(read(), id, fields));
  return (kind, locator, runtime = "claude") => {
    const assetId = `${instanceId}:${runtime}:${randomUUID()}`;
    write(
      registerAsset(read(), {
        assetId,
        assetType: kind,
        scope: "app",
        locator,
        createdBy: `corax/${coraxVersion}`,
        createdAt: new Date().toISOString(),
        owner: "corax_owned",
        creationIntentId: assetId,
        dependencies: [`${instanceId}:instance-dir`],
        cleanupPolicy: "close_before_instance_cleanup",
        userData: false,
        secretBearing: true,
        status: "planned",
      }),
    );
    return (status, expectedIdentity) =>
      update(assetId, {
        status,
        ...(expectedIdentity ? { expectedIdentity } : {}),
      });
  };
}
