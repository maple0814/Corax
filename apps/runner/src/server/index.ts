import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { URL } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import {
  CodexAppServer,
  safeEnvironment,
  type CodexAppServerPort,
} from "../codex/app-server.js";
import { CORAX_VERSION } from "../config/index.js";
import type { DevInstance } from "../isolation/manifest.js";
import {
  CORAX_PROTOCOL_VERSION,
  decodeCoraxRequestEnvelope,
  type CoraxCommand,
  type CoraxEvent,
} from "../protocol/envelope.js";
import { redactSensitiveText } from "../security/redaction.js";
import {
  RequestLedger,
  RequestLedgerError,
  type RequestLease,
} from "./request-ledger.js";
import { SessionService } from "./session-service.js";
import type { SessionEventContext } from "./session-state.js";
import {
  createRunnerAssetRegistry,
  type AssetManifestWriter,
} from "./runner-assets.js";
import { stopRunnerTransport } from "./transport-lifecycle.js";

type Client = { socket: WebSocket; origin: string };

export type RunnerServer = {
  port: number;
  token: string;
  close: () => Promise<void>;
};

function writeJson(
  response: ServerResponse,
  status: number,
  payload: unknown,
): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

function originAllowed(origin: string | undefined): boolean {
  if (!origin) return false;
  return new Set([
    "http://127.0.0.1:4173",
    "http://localhost:4173",
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
  ]).has(origin);
}

function resultError(
  code: string,
  message: string,
): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message } };
}

function commandFingerprint(command: CoraxCommand): string {
  let canonical: string;
  switch (command.type) {
    case "session.create":
      canonical = JSON.stringify([command.type]);
      break;
    case "turn.send":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        command.text,
      ]);
      break;
    case "turn.interrupt":
    case "session.status":
    case "session.close":
      canonical = JSON.stringify([command.type, command.sessionId]);
      break;
  }
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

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
  const requestLedger = new RequestLedger<Record<string, unknown>>({
    capacity: 2_048,
    ttlMs: 10 * 60_000,
  });
  let sequence = 0;
  let acceptingCommands = true;
  const codex =
    options.codex ??
    new CodexAppServer({ cwd: options.workspace, env: safeEnvironment() });

  const assets = createRunnerAssetRegistry(
    options.instance,
    CORAX_VERSION,
    options.assetWriter,
  );
  const token = randomBytes(24).toString("hex");
  assets.markTokenCreated();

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
      if (client.socket.readyState === client.socket.OPEN)
        client.socket.send(message);
  };
  const sessions = new SessionService(codex, options.workspace, emit);
  codex.on("notification", (notification) =>
    sessions.handleNotification(notification),
  );
  codex.on("diagnostic", (diagnostic: Record<string, unknown>) =>
    sessions.handleDiagnostic(diagnostic),
  );
  codex.on("exit", (exit: Record<string, unknown>) =>
    sessions.handleExit(exit, Boolean(codex.stderrText)),
  );

  try {
    await codex.start();
    const identity = codex.identity;
    if (!identity) throw new Error("Codex app-server identity is unavailable");
    assets.markProcessCreated(identity);
  } catch (error) {
    const stopped = await codex.stop();
    if (stopped) {
      try {
        assets.markProcessRemoved();
        assets.markTokenRemoved();
        assets.cleanup();
      } catch {
        // Preserve the original startup error and leave the manifest for recovery.
      }
    }
    throw error;
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const origin = request.headers.origin;
    if (url.pathname === "/health") {
      writeJson(response, 200, {
        ok: true,
        service: "corax-runner",
        version: CORAX_VERSION,
      });
      return;
    }
    if (url.pathname === "/bootstrap" && request.method === "GET") {
      if (!originAllowed(origin)) {
        writeJson(
          response,
          403,
          resultError(
            "origin_not_allowed",
            "Corax only accepts the configured local UI origin",
          ),
        );
        return;
      }
      writeJson(response, 200, {
        version: CORAX_VERSION,
        protocolVersion: CORAX_PROTOCOL_VERSION,
        secretBearing: true,
        token,
        port:
          server.address() && typeof server.address() === "object"
            ? (server.address() as { port: number }).port
            : null,
        workspace: options.workspace,
      });
      return;
    }
    writeJson(
      response,
      404,
      resultError("not_found", "Corax runner route not found"),
    );
  });

  const websocket = new WebSocketServer({
    noServer: true,
    maxPayload: 128 * 1024,
    handleProtocols: (protocols) =>
      protocols.has("corax.v1") ? "corax.v1" : false,
  });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const offeredProtocols = new Set(
      (request.headers["sec-websocket-protocol"] ?? "")
        .split(",")
        .map((value) => value.trim()),
    );
    if (
      url.pathname !== "/ws" ||
      !offeredProtocols.has("corax.v1") ||
      !offeredProtocols.has(`corax.auth.${token}`) ||
      !originAllowed(request.headers.origin)
    ) {
      socket.destroy();
      return;
    }
    websocket.handleUpgrade(request, socket, head, (ws) =>
      websocket.emit("connection", ws, request),
    );
  });

  const executeCommand = (
    command: CoraxCommand,
  ): Promise<Record<string, unknown>> => sessions.execute(command);

  const sendResult = (
    socket: WebSocket,
    requestId: string,
    result: Record<string, unknown>,
  ): void => {
    if (socket.readyState === socket.OPEN)
      socket.send(JSON.stringify({ kind: "result", requestId, ...result }));
  };

  websocket.on("connection", (socket: WebSocket, request: IncomingMessage) => {
    const client: Client = { socket, origin: request.headers.origin ?? "" };
    clients.add(client);
    socket.send(
      JSON.stringify({
        kind: "ready",
        version: CORAX_VERSION,
        protocolVersion: CORAX_PROTOCOL_VERSION,
      }),
    );
    socket.on("message", async (data) => {
      let value: unknown;
      try {
        value = JSON.parse(data.toString()) as unknown;
      } catch {
        socket.send(
          JSON.stringify({
            kind: "result",
            ok: false,
            error: { code: "invalid_json", message: "Command must be JSON" },
          }),
        );
        return;
      }
      const envelope = decodeCoraxRequestEnvelope(value);
      if (!envelope) {
        socket.send(
          JSON.stringify({
            kind: "result",
            ok: false,
            error: {
              code: "invalid_command_envelope",
              message: "Command envelope is invalid",
            },
          }),
        );
        return;
      }
      const requestIdValue = envelope.requestId;
      if (!acceptingCommands) {
        sendResult(
          socket,
          requestIdValue,
          resultError("runner_draining", "Corax is shutting down"),
        );
        return;
      }
      let lease: RequestLease<Record<string, unknown>>;
      try {
        lease = requestLedger.acquire(
          requestIdValue,
          commandFingerprint(envelope.command),
          () => executeCommand(envelope.command),
        );
      } catch (error) {
        const code =
          error instanceof RequestLedgerError ? error.code : "command_failed";
        sendResult(
          socket,
          requestIdValue,
          resultError(code, commandMessage(error)),
        );
        return;
      }
      try {
        sendResult(socket, requestIdValue, await lease.promise);
      } catch (error) {
        sendResult(
          socket,
          requestIdValue,
          resultError("command_failed", commandMessage(error)),
        );
      }
    });
    socket.on("close", () => clients.delete(client));
    socket.on("error", () => clients.delete(client));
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
        assets.cleanup();
      } catch {
        // Preserve the original listener error and leave the manifest for recovery.
      }
    }
    throw error;
  }
  let port: number;
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Corax runner did not expose a TCP address");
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
      if (failures.length > 0)
        throw new Error(
          `Corax runner shutdown incomplete: ${failures.join("; ")}`,
        );
    })();
    return closePromise;
  };

  return { port, token, close };
}
