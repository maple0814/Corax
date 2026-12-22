import { randomBytes, randomUUID } from "node:crypto";
import { createBridge, type Client } from "./bridge.js";
import {
  CodexAppServer,
  safeEnvironment,
  type CodexAppServerPort,
} from "../codex/app-server.js";
import { CORAX_VERSION } from "../config/index.js";
import { retainFailure, type DevInstance } from "../isolation/manifest.js";
import {
  CORAX_PROTOCOL_VERSION,
  type CoraxEvent,
} from "../protocol/envelope.js";
import { redactSensitiveText } from "../security/redaction.js";
import { SessionService } from "./session-service.js";
import type { SessionEventContext } from "./session-state.js";
import {
  createRunnerAssetRegistry,
  type AssetManifestWriter,
} from "./runner-assets.js";
import { stopRunnerTransport } from "./transport-lifecycle.js";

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

export async function startRunnerServer(options: {
  instance: DevInstance;
  workspace: string;
  requestedPort?: number;
  codex?: CodexAppServerPort;
  assetWriter?: AssetManifestWriter;
}): Promise<RunnerServer> {
  const clients = new Set<Client>();
  let sequence = 0;
  let acceptingCommands = true;
  let exited = false;
  const codex =
    options.codex ??
    new CodexAppServer({ cwd: options.workspace, env: safeEnvironment() });

  const assets = createRunnerAssetRegistry(
    options.instance,
    CORAX_VERSION,
    options.assetWriter,
  );
  const token = randomBytes(24).toString("hex");

  const emit = (
    type: CoraxEvent["type"],
    session: SessionEventContext,
    payload: Record<string, unknown>,
    ids?: Partial<CoraxEvent>,
  ): void => {
    const event: CoraxEvent = {
      version: CORAX_PROTOCOL_VERSION,
      eventId: randomUUID(),
      seq: ++sequence,
      type,
      sessionId: session.id,
      threadId: session.threadId,
      turnId: ids?.turnId ?? session.activeTurnId,
      itemId: ids?.itemId,
      occurredAt: new Date().toISOString(),
      payload,
    };
    const message = JSON.stringify({ kind: "event", event });
    for (const client of clients)
      if (client.socket.bufferedAmount > 1024 * 1024)
        client.socket.close(1013, "Slow client");
      else if (client.socket.readyState === client.socket.OPEN)
        client.socket.send(message);
  };
  const sessions = new SessionService(codex, options.workspace, emit);
  codex.on("notification", (notification) =>
    sessions.handleNotification(notification),
  );
  codex.on("request", (request) => sessions.handleServerRequest(request));
  codex.on("diagnostic", (diagnostic: Record<string, unknown>) =>
    sessions.handleDiagnostic(diagnostic),
  );
  codex.on("exit", (exit: Record<string, unknown>) => {
    exited = true;
    sessions.handleExit(exit, Boolean(codex.stderrText));
  });

  try {
    assets.markTokenCreated();
    await codex.start(assets.markProcessCreated);
    const identity = codex.identity;
    if (!identity) throw new Error("Codex app-server identity is unavailable");
    assets.markProcessCreated(identity);
  } catch (error) {
    const stopped = await codex.stop();
    if (stopped) {
      try {
        assets.markProcessRemoved();
        assets.markTokenRemoved();
        if (!assets.cleanup().removed)
          retainFailure(assets.instance, "startup");
      } catch {
        retainFailure(assets.instance, "startup");
      }
    } else retainFailure(assets.instance, "startup");
    throw error;
  }

  const { server, websocket } = createBridge({
    token,
    clients,
    sessions,
    workspace: options.workspace,
    instanceId: options.instance.manifest.instanceId,
    codexVersion: codex.identity?.version ?? "unknown",
    state: () =>
      !acceptingCommands ? "draining" : exited ? "codex_exited" : "ready",
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(options.requestedPort ?? 4310, "127.0.0.1", () =>
        resolve(),
      );
    });
  } catch (error) {
    const stopped = await codex.stop();
    if (stopped) {
      try {
        assets.markProcessRemoved();
        assets.markTokenRemoved();
        if (!assets.cleanup().removed)
          retainFailure(assets.instance, "startup");
      } catch {
        retainFailure(assets.instance, "startup");
      }
    } else retainFailure(assets.instance, "startup");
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
    try {
      const stopped = await codex.stop();
      if (!stopped)
        cleanupFailures.push(
          "Codex app-server did not stop cleanly; manifest retained",
        );
      else assets.markProcessRemoved();
    } catch (cleanupError) {
      cleanupFailures.push(`Codex app-server: ${commandMessage(cleanupError)}`);
    }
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
      acceptingCommands = false;
      await sessions.drain(1250);
      const transport = await stopRunnerTransport({
        websocket,
        server,
        clients,
      });
      const failures = [...transport.failures];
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

  return { host: "127.0.0.1", port, token, close };
}
