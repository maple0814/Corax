import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createHash } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { CORAX_VERSION } from "../config/index.js";
import {
  CORAX_PROTOCOL_VERSION,
  isIdentifier,
  decodeCoraxRequestEnvelope,
  type CoraxCommand,
} from "../protocol/envelope.js";
import {
  RequestLedger,
  RequestLedgerError,
  type RequestLease,
} from "./request-ledger.js";
import type { SessionService } from "./session-service.js";
import {
  commandUnavailable,
  type RunnerStateReader,
} from "./runner-availability.js";
export type Client = { socket: WebSocket; origin: string };
function writeJson(
  response: ServerResponse,
  status: number,
  payload: object,
): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(
    JSON.stringify({ protocolVersion: CORAX_PROTOCOL_VERSION, ...payload }),
  );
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
    case "report.export":
    case "extension.manage":
    case "memory.list":
    case "memory.propose":
    case "memory.confirm":
    case "memory.revoke":
    case "memory.delete":
    case "memory.extract":
      canonical = JSON.stringify(command, Object.keys(command).sort());
      break;
    case "run.start":
    case "run.cancel":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        command.revisionId,
        command.hash,
      ]);
      break;
    case "plan.review":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        command.revisionId,
        command.hash,
        command.decision,
      ]);
      break;
    case "history.backup":
    case "workspace.status":
    case "models.list":
    case "session.create":
    case "session.list":
      canonical = JSON.stringify([command.type]);
      break;
    case "session.open":
      canonical = JSON.stringify([command.type, command.sessionId]);
      break;
    case "session.replay":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        command.lastSeq,
      ]);
      break;
    case "turn.send":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        command.messageId,
        command.text,
        command.selection?.id,
        command.selection?.effort,
        command.executor,
      ]);
      break;
    case "turn.interrupt":
    case "session.status":
    case "session.close":
      canonical = JSON.stringify([command.type, command.sessionId]);
      break;
    case "approval.respond":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        command.approvalId,
        command.decision,
      ]);
      break;
  }
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function createBridge(options: {
  desktop: boolean;
  clients: Set<Client>;
  token: string;
  sessions: SessionService;
  workspace: string;
  instanceId: string;
  codexVersion: string;
  state: RunnerStateReader;
}) {
  const { clients, token, sessions } = options;
  const requestLedger = new RequestLedger<Record<string, unknown>>({
    capacity: 2_048,
    ttlMs: 10 * 60_000,
  });
  const server = createServer(async (request, response) => {
    const origin = request.headers.origin;
    if (request.url === "/health") {
      const state = options.state();
      writeJson(response, state === "ready" ? 200 : 503, {
        ok: state === "ready",
        state,
        service: "corax-runner",
        version: CORAX_VERSION,
      });
      return;
    }
    if (
      !options.desktop &&
      request.url === "/bootstrap" &&
      request.method === "GET"
    ) {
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
        codexVersion: options.codexVersion,
        instanceId: options.instanceId,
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
    const offeredProtocols = new Set(
      (request.headers["sec-websocket-protocol"] ?? "")
        .split(",")
        .map((value) => value.trim()),
    );
    if (
      request.url !== "/ws" ||
      options.state() !== "ready" ||
      clients.size >= 8 ||
      !offeredProtocols.has("corax.v1") ||
      !offeredProtocols.has(`corax.auth.${token}`) ||
      (options.desktop
        ? request.headers.origin !==
          (process.platform === "win32"
            ? "http://tauri.localhost"
            : "tauri://localhost")
        : !originAllowed(request.headers.origin))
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
      socket.send(
        JSON.stringify({
          kind: "result",
          version: CORAX_PROTOCOL_VERSION,
          requestId,
          ...result,
        }),
      );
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
    socket.on("message", async (data, binary) => {
      let value: unknown;
      const invalid = (code: string): void => {
        const error = resultError(code, "Invalid Corax protocol message");
        if (
          typeof value === "object" &&
          value &&
          "requestId" in value &&
          isIdentifier(value.requestId)
        )
          sendResult(socket, value.requestId, error);
        else if (socket.readyState === socket.OPEN)
          socket.send(
            JSON.stringify({
              kind: "error",
              version: CORAX_PROTOCOL_VERSION,
              ...error,
            }),
          );
      };
      if (binary) return invalid("invalid_command_envelope");
      try {
        value = JSON.parse(data.toString());
      } catch {
        return invalid("invalid_json");
      }
      if (
        typeof value === "object" &&
        value &&
        "version" in value &&
        value.version !== CORAX_PROTOCOL_VERSION
      )
        return invalid("unsupported_protocol_version");
      const envelope = decodeCoraxRequestEnvelope(value);
      if (!envelope) return invalid("invalid_command_envelope");
      const requestIdValue = envelope.requestId;
      const unavailable = commandUnavailable(
        options.state(),
        envelope.command.type,
      );
      if (unavailable) return sendResult(socket, requestIdValue, unavailable);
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
        sendResult(socket, requestIdValue, resultError(code, code));
        return;
      }
      try {
        sendResult(socket, requestIdValue, await lease.promise);
      } catch {
        sendResult(
          socket,
          requestIdValue,
          resultError("command_failed", "Corax command failed"),
        );
      }
    });
    socket.on("close", () => clients.delete(client));
    socket.on("error", () => clients.delete(client));
  });

  return { server, websocket };
}
