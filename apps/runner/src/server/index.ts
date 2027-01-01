import { randomBytes } from "node:crypto";
import { createBridge, type Client } from "./bridge.js";
import {
  CodexAppServer,
  safeEnvironment,
  type CodexAppServerPort,
} from "../codex/app-server.js";
import { CORAX_VERSION } from "../config/index.js";
import { retainFailure, type DevInstance } from "../isolation/manifest.js";
import { redactSensitiveText } from "../security/redaction.js";
import { SessionService } from "./session-service.js";
import type { RunnerStateReader } from "./runner-availability.js";
import { openRunnerHistory } from "./runner-history.js";
import {
  legacyWorkspaceDatabasePath,
  providerDatabasePath,
} from "../persistence/session-repository.js";
import {
  createRunnerAssetRegistry,
  type AssetManifestWriter,
  type RunnerAssetRegistry,
} from "./runner-assets.js";
import { stopRunnerTransport } from "./transport-lifecycle.js";
import type { PersistenceStore } from "../persistence/store-port.js";

export type RunnerServer = {
  host: "127.0.0.1";
  port: number;
  token: string;
  close: () => Promise<void>;
};

function commandMessage(error: unknown): string {
  return redactSensitiveText(
    error instanceof Error ? error.message : "Corax command failed",
    2_000,
  );
}

async function rollbackBeforeListening(
  assets: RunnerAssetRegistry,
  codex: CodexAppServerPort,
  releaseStore: (nativeStopped: boolean) => boolean,
): Promise<void> {
  let stopped = false;
  try {
    stopped = await codex.stop();
    if (stopped) {
      assets.markProcessRemoved();
      assets.markTokenRemoved();
    }
  } catch {
    // Startup remains the primary failure. Never infer that an unconfirmed process stopped.
  }
  const released = releaseStore(stopped);
  if (stopped && released && assets.cleanup().removed) return;
  retainFailure(assets.instance, "startup");
}

function needsCodex(command: import("@corax/protocol").CoraxCommand) {
  switch (command.type) {
    case "models.list":
    case "agent.profile":
    case "agent.auth":
      return true;
    case "provider.manage":
      return command.action === "discover-local";
    case "turn.send":
      return !command.main || command.main === "codex";
    case "session.create":
      return command.historySource !== "corax";
    default:
      return false;
  }
}
export async function startRunnerServer(options: {
  instance: DevInstance;
  workspace: string;
  requestedPort?: number;
  desktopToken?: string;
  privateProject?: boolean;
  restoreChannels?: boolean;
  onDemand?: boolean;
  codex?: CodexAppServerPort;
  assetWriter?: AssetManifestWriter;
  persistence?: PersistenceStore;
  settingsHistoryPath?: string;
  providerSettingsPath?: string;
  providers?: import("../providers/service.js").Providers;
  scope?: "workspace" | "unassociated";
}): Promise<RunnerServer> {
  const onDemand =
    options.onDemand || options.instance.manifest.mode === "desktop";
  const desktop = options.instance.manifest.mode === "desktop";
  if (
    desktop
      ? !/^[a-f0-9]{48}$/.test(options.desktopToken ?? "")
      : options.desktopToken !== undefined
  )
    throw new Error("invalid_launch");
  const clients = new Set<Client>();
  let phase: "open" | "settling" | "closed" = "open";
  let exited = false;
  const codex =
    options.codex ??
    new CodexAppServer({ cwd: options.workspace, env: safeEnvironment() });

  const assets = createRunnerAssetRegistry(
    options.instance,
    CORAX_VERSION,
    options.assetWriter,
  );
  const token = options.desktopToken ?? randomBytes(24).toString("hex");
  let persistenceFailed = false;
  const {
    store,
    emit,
    releaseStore: releaseHistory,
  } = await openRunnerHistory({
    assets,
    codex,
    workspace: options.workspace,
    persistence: options.persistence,
    unassociated: options.scope === "unassociated",
    fail: () => {
      persistenceFailed = true;
    },
    broadcast: (event) => {
      const message = JSON.stringify({ kind: "event", event });
      for (const client of clients)
        if (client.socket.bufferedAmount > 1024 * 1024)
          client.socket.close(1013, "Slow client");
        else if (client.socket.readyState === client.socket.OPEN)
          client.socket.send(message);
    },
  });
  const state: RunnerStateReader = (purpose = "command") => {
    if (
      persistenceFailed ||
      phase === "closed" ||
      (phase === "settling" && purpose === "command")
    )
      return "draining";
    return exited && !onDemand ? "codex_exited" : "ready";
  };
  const sessions = new SessionService(
    codex,
    options.workspace,
    emit,
    state,
    store,
    options.providers,
    options.scope === "unassociated"
      ? store.path
      : (options.settingsHistoryPath ??
          legacyWorkspaceDatabasePath(
            options.instance.projectRoot,
            options.workspace,
          )),
    options.providerSettingsPath ??
      providerDatabasePath(options.instance.projectRoot),
    assets,
    options.scope === "unassociated",
  );
  // A failed launch owns the same databases as a normally closed Runner.
  const releaseStore = (stopped: boolean) => {
    let disposed = true;
    try {
      sessions.dispose();
    } catch {
      disposed = false;
    }
    return releaseHistory(stopped) && disposed;
  };
  const onCodexEvent = (handle: () => void): void => {
    if (persistenceFailed) return;
    try {
      handle();
    } catch (error) {
      if (!persistenceFailed) throw error;
      for (const client of clients)
        client.socket.close(1011, "History unavailable");
    }
  };
  codex.on("notification", (notification) =>
    onCodexEvent(() => sessions.handleNotification(notification)),
  );
  codex.on("request", (request) =>
    onCodexEvent(() => sessions.handleServerRequest(request)),
  );
  codex.on("requestConflict", (id: string | number) =>
    onCodexEvent(() => sessions.handleRequestConflict(id)),
  );
  codex.on("diagnostic", (diagnostic: Record<string, unknown>) =>
    onCodexEvent(() => sessions.handleDiagnostic(diagnostic)),
  );
  codex.on("exit", (exit: Record<string, unknown>) => {
    exited = true;
    onCodexEvent(() => sessions.handleExit(exit, Boolean(codex.stderrText)));
  });

  const startNative = async () => {
    if (onDemand) assets.markProcessStage("spawning");
    store.recordRunnerProcess(
      options.instance.manifest.instanceId,
      process.pid,
      { nativeStage: "spawning" },
      "running",
    );
    await codex.start((identity) => {
      store.recordRunnerProcess(
        options.instance.manifest.instanceId,
        process.pid,
        { ...identity, nativeStage: "spawned" },
        "running",
      );
      assets.markProcessCreated(identity);
    });
    const identity = codex.identity;
    if (!identity) throw new Error("Codex app-server identity is unavailable");
    assets.markProcessCreated(identity);
    store.recordRunnerProcess(
      options.instance.manifest.instanceId,
      process.pid,
      { ...identity, nativeStage: "spawned" },
      "running",
    );
  };
  let starting: Promise<void> | undefined;
  const ensureNative = () => (starting ??= startNative());
  try {
    assets.markTokenCreated();
    if (onDemand) assets.markProcessStage("deferred");
    else await ensureNative();
  } catch (error) {
    await rollbackBeforeListening(assets, codex, releaseStore);
    throw error;
  }

  const { server, websocket } = createBridge({
    desktop,
    privateProject: options.privateProject,
    token,
    clients,
    sessions,
    execute: async (command) => {
      if (options.privateProject && command.type === "channel.manage")
        return {
          ok: false,
          error: { code: "channel_stale", message: "channel_stale" },
        };
      if (onDemand && needsCodex(command)) {
        try {
          await ensureNative();
        } catch {
          exited = true;
        }
        if (
          exited &&
          command.type !== "agent.profile" &&
          command.type !== "agent.auth" &&
          command.type !== "provider.manage"
        )
          return {
            ok: false,
            error: {
              code: "codex_process_exited",
              message: "codex_process_exited",
            },
          };
      }
      if (command.type !== "agent.auth") return sessions.execute(command);
      return (
        (desktop &&
          codex.account &&
          (await codex.account.execute(command))) || {
          ok: true,
          agentAuth: { agent: "codex", state: "unavailable" },
        }
      );
    },
    workspace: options.workspace,
    instanceId: options.instance.manifest.instanceId,
    codexVersion: codex.identity?.version ?? "unknown",
    scope: options.scope,
    state,
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(options.requestedPort ?? 4310, "127.0.0.1", () =>
        resolve(),
      );
    });
  } catch (error) {
    await rollbackBeforeListening(assets, codex, releaseStore);
    throw error;
  }
  let port: number;
  try {
    const address = server.address();
    if (
      !address ||
      typeof address === "string" ||
      address.address !== "127.0.0.1"
    )
      throw new Error(
        "Corax runner did not bind the expected loopback address",
      );
    port = address.port;
    assets.markListenerCreated(port);
  } catch (error) {
    const cleanupFailures: string[] = [];
    const transport = await stopRunnerTransport({ websocket, server, clients });
    cleanupFailures.push(...transport.failures);
    if (transport.websocketStopped && transport.listenerStopped) {
      try {
        assets.markListenerRemoved();
        assets.markTokenRemoved();
      } catch (cleanupError) {
        cleanupFailures.push(
          `listener/token manifest: ${commandMessage(cleanupError)}`,
        );
      }
    }
    let stopped = false;
    try {
      stopped = await codex.stop();
      if (!stopped)
        cleanupFailures.push(
          "Codex app-server did not stop cleanly; manifest retained",
        );
      else assets.markProcessRemoved();
    } catch (cleanupError) {
      cleanupFailures.push(`Codex app-server: ${commandMessage(cleanupError)}`);
    }
    if (!releaseStore(stopped) || persistenceFailed)
      cleanupFailures.push("persistence_shutdown_failed");
    if (cleanupFailures.length === 0) {
      const cleanup = assets.cleanup();
      if (!cleanup.removed)
        cleanupFailures.push(
          `cleanup retained: ${cleanup.retained.join(", ")}`,
        );
    }
    if (cleanupFailures.length) retainFailure(assets.instance, "startup");
    const suffix =
      cleanupFailures.length > 0
        ? `; cleanup incomplete: ${cleanupFailures.join("; ")}`
        : "";
    throw new Error(
      `Runner listener startup failed: ${commandMessage(error)}${suffix}`,
      { cause: error },
    );
  }

  let closePromise: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (closePromise) return closePromise;
    closePromise = (async (): Promise<void> => {
      phase = "settling";
      await starting?.catch(() => {});
      codex.account?.close();
      if (!persistenceFailed) {
        try {
          await sessions.drain(onDemand ? 8000 : 1250);
        } catch {
          persistenceFailed = true;
        }
      }
      phase = "closed";
      const toolsStopped = await sessions.stopTools().then(
        () => true,
        () => false,
      );
      const transport = await stopRunnerTransport({
        websocket,
        server,
        clients,
      });
      const failures = [...transport.failures];
      if (!toolsStopped) failures.push("project tools cleanup incomplete");
      if (transport.websocketStopped && transport.listenerStopped) {
        try {
          assets.markListenerRemoved();
          assets.markTokenRemoved();
        } catch (error) {
          failures.push(
            `listener/token manifest: ${error instanceof Error ? error.message : "unknown error"}`,
          );
        }
      }
      let codexStopped = false;
      try {
        codexStopped = await codex.stop();
        if (!codexStopped)
          failures.push(
            "Codex app-server did not stop cleanly; manifest retained",
          );
      } catch (error) {
        failures.push(
          `codex: ${error instanceof Error ? error.message : "unknown error"}`,
        );
      }
      if (!releaseStore(codexStopped) || persistenceFailed)
        failures.push("persistence_shutdown_failed");
      if (codexStopped) {
        try {
          assets.markProcessRemoved();
        } catch (error) {
          failures.push(
            `Codex manifest: ${error instanceof Error ? error.message : "unknown error"}`,
          );
        }
      }
      if (
        failures.length === 0 &&
        transport.websocketStopped &&
        transport.listenerStopped &&
        codexStopped
      ) {
        const cleanup = assets.cleanup();
        if (!cleanup.removed)
          failures.push(`cleanup retained: ${cleanup.retained.join(", ")}`);
      }
      if (failures.length > 0) retainFailure(assets.instance, "shutdown");
      if (failures.length > 0)
        throw new Error(
          `Corax runner shutdown incomplete: ${failures.join("; ")}`,
        );
    })();
    return closePromise;
  };

  if (!options.privateProject && (desktop || options.restoreChannels))
    sessions.restoreChannels();
  return { host: "127.0.0.1", port, token, close };
}
