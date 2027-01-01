import { encodeMaterials } from "@corax/protocol";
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
    case "runtime.control":
    case "provider.manage":
    case "channel.manage":
    case "diagram.generate":
    case "diagram.export":
    case "diagram.review":
    case "diagram.source":
    case "diagram.diff":
    case "plan.adjust":
    case "attempt.steer":
    case "attempt.stop":
    case "attempt.retry":
    case "policy.get":
    case "policy.set":
      canonical = JSON.stringify(command);
      break;
    case "history.import":
      canonical = JSON.stringify([
        command.type,
        command.instanceId,
        "sessionId" in command ? command.sessionId : undefined,
        command.nativeId,
        command.preview?.title,
        command.preview?.updatedAt,
      ]);
      break;
    case "agent.handoff":
    case "agent.auth":
    case "history.native":
    case "history.preview":
    case "history.rebuild":
    case "workflow.inspect":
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
    case "agent.profile":
    case "history.backup":
    case "workspace.status":
    case "storage.info":
    case "models.list":
      canonical = JSON.stringify([command.type]);
      break;
    case "storage.clear":
      canonical = JSON.stringify([command.type, command.scope]);
      break;
    case "desk.action":
      canonical = JSON.stringify(command);
      break;
    case "session.create":
      canonical = JSON.stringify([
        command.type,
        ...(command.historySource ? [command.historySource] : []),
      ]);
      break;
    case "session.search":
      canonical = JSON.stringify([command.type, command.query, command.before]);
      break;
    case "session.transcript":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        command.threadId,
        command.beforeSeq,
      ]);
      break;
    case "session.list":
      canonical = JSON.stringify([
        command.type,
        ...(command.page
          ? [
              command.page.limit,
              command.page.before?.updatedAt,
              command.page.before?.id,
            ]
          : []),
        ...(command.includeTitles ? [true] : []),
        ...(command.shelf ? [command.shelf] : []),
        ...(command.includeRuns ? ["runs"] : []),
      ]);
      break;
    case "session.rename":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        command.title,
      ]);
      break;
    case "session.open":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        ...(command.historySource ? [command.historySource] : []),
        ...(command.includeTitle ? [true] : []),
      ]);
      break;
    case "session.replay":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        command.lastSeq,
        ...(command.historySource ? [command.historySource] : []),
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
        command.main,
        command.handoff,
        ...(command.permission
          ? [
              {
                permission: command.permission.mode,
                instanceId: command.permission.instanceId,
              },
            ]
          : []),
        ...(command.materials
          ? [{ materials: encodeMaterials(command.materials) }]
          : []),
        ...(command.retryOf ? [{ retryOf: command.retryOf }] : []),
        ...(command.handoffTool ? [command.handoffTool] : []),
        ...(command.secondExecutor ? [command.secondExecutor] : []),
        ...(command.historySource ? [command.historySource] : []),
        ...(command.selection?.serviceTier
          ? [{ serviceTier: command.selection.serviceTier }]
          : []),
      ]);
      break;
    case "session.close":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        ...(command.historySource
          ? [command.historySource, command.threadId]
          : []),
      ]);
      break;
    case "turn.interrupt":
    case "session.status":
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
    case "user_input.respond":
      canonical = JSON.stringify([
        command.type,
        command.sessionId,
        command.inputId,
        command.answers,
      ]);
      break;
  }
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function createBridge(options: {
  desktop: boolean;
  privateProject?: boolean;
  clients: Set<Client>;
  token: string;
  sessions?: SessionService;
  execute?: (command: CoraxCommand) => Promise<Record<string, unknown>>;
  workspace: string;
  instanceId: string;
  codexVersion: string;
  scope?: "corax" | "workspace" | "unassociated";
  state: RunnerStateReader;
}) {
  const { clients, token, sessions } = options;
  const executeCommand =
    options.execute ??
    (options.sessions
      ? (command: CoraxCommand) => options.sessions!.execute(command)
      : undefined);
  if (!executeCommand) throw new Error("runner_command_executor_missing");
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
      !options.privateProject &&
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
        ...(options.scope ? { scope: options.scope } : {}),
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
      const command =
        envelope.command.type === "turn.send" && !envelope.command.messageId
          ? { ...envelope.command, messageId: requestIdValue }
          : envelope.command;
      // These reads describe current state. Bind the request id but never
      // retain source text or replay a superseded thread binding.
      const liveRead =
        (command.type === "desk.action" &&
          command.request.kind === "resumeState") ||
        command.type === "session.search" ||
        command.type === "session.transcript" ||
        command.type === "storage.info" ||
        command.type === "diagram.diff" ||
        command.type === "diagram.source" ||
        command.type === "session.status" ||
        (command.type === "provider.manage" &&
          (command.action === "probe" ||
            command.action === "discover-local")) ||
        (command.type === "channel.manage" &&
          ["list", "poll", "detect"].includes(command.action)) ||
        (command.type === "agent.auth" && command.action === "status");
      let lease: RequestLease<Record<string, unknown>>;
      try {
        lease = requestLedger.acquire(
          requestIdValue,
          commandFingerprint(envelope.command),
          () => (liveRead ? Promise.resolve({}) : executeCommand(command)),
        );
      } catch (error) {
        const code =
          error instanceof RequestLedgerError ? error.code : "command_failed";
        sendResult(socket, requestIdValue, resultError(code, code));
        return;
      }
      try {
        const cached = await lease.promise;
        if (liveRead)
          return sendResult(
            socket,
            requestIdValue,
            await executeCommand(command),
          );
        const failure = cached.error;
        const lookup =
          lease.replayed &&
          command.type === "turn.send" &&
          failure &&
          typeof failure === "object" &&
          "code" in failure &&
          (failure.code === "turn_start_uncertain" ||
            failure.code === "turn_state_unknown")
            ? sessions?.receivedTurn(command)
            : undefined;
        sendResult(socket, requestIdValue, lookup?.ok ? lookup : cached);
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
