import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { URL } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { CodexAppServer, extractRecord, extractString, requestId, safeEnvironment, type CodexNotification } from "../codex/app-server.js";
import { CORAX_VERSION } from "../config/index.js";
import { cleanupDevInstance } from "../isolation/cleanup.js";
import { registerAsset, updateAsset, type DevInstance } from "../isolation/manifest.js";
import { CORAX_PROTOCOL_VERSION, isCoraxCommand, type CoraxCommand, type CoraxEvent } from "../protocol/envelope.js";

type Session = {
  id: string;
  threadId: string;
  workspace: string;
  status: "idle" | "running" | "interrupt_requested" | "interrupted" | "failed" | "closed";
  activeTurnId?: string;
  assistantText: string;
};

type Client = { socket: WebSocket; origin: string };

export type RunnerServer = {
  port: number;
  token: string;
  close: () => Promise<void>;
};

function writeJson(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(payload));
}

function originAllowed(origin: string | undefined): boolean {
  if (!origin) return false;
  return new Set(["http://127.0.0.1:4173", "http://localhost:4173", "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"]).has(origin);
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  if (chunks.length === 0) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function resultError(code: string, message: string): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message } };
}

export async function startRunnerServer(options: {
  instance: DevInstance;
  workspace: string;
  requestedPort?: number;
}): Promise<RunnerServer> {
  const sessions = new Map<string, Session>();
  const clients = new Set<Client>();
  let sequence = 0;
  let acceptingCommands = true;
  const codex = new CodexAppServer({ cwd: options.workspace, env: safeEnvironment() });

  const listenerAssetId = `${options.instance.manifest.instanceId}:runner-listener`;
  let instance = registerAsset(options.instance, {
    assetId: listenerAssetId,
    assetType: "loopback_listener",
    scope: "app",
    locator: "planned:127.0.0.1",
    createdBy: `corax/${CORAX_VERSION}`,
    createdAt: new Date().toISOString(),
    owner: "corax_owned",
    creationIntentId: `${options.instance.manifest.instanceId}:runner-listener`,
    expectedIdentity: { host: "127.0.0.1", status: "planned" },
    dependencies: [`${options.instance.manifest.instanceId}:instance-dir`],
    cleanupPolicy: "close_before_instance_cleanup",
    userData: false,
    secretBearing: false,
    status: "planned",
  });

  const processAssetId = `${options.instance.manifest.instanceId}:codex-app-server`;
  instance = registerAsset(instance, {
    assetId: processAssetId,
    assetType: "process",
    scope: "app",
    locator: "command:codex app-server --listen stdio://",
    createdBy: `corax/${CORAX_VERSION}`,
    createdAt: new Date().toISOString(),
    owner: "corax_owned",
    creationIntentId: `${options.instance.manifest.instanceId}:codex-app-server`,
    expectedIdentity: { parentPid: process.pid, executable: "codex", status: "planned" },
    dependencies: [`${options.instance.manifest.instanceId}:instance-dir`],
    cleanupPolicy: "terminate_verified_process_tree",
    userData: false,
    secretBearing: false,
    status: "planned",
  });

  const tokenAssetId = `${options.instance.manifest.instanceId}:runner-session-token`;
  instance = registerAsset(instance, {
    assetId: tokenAssetId,
    assetType: "ephemeral_token",
    scope: "app",
    locator: "memory:runner-bootstrap-session-token",
    createdBy: `corax/${CORAX_VERSION}`,
    createdAt: new Date().toISOString(),
    owner: "corax_owned",
    creationIntentId: `${options.instance.manifest.instanceId}:runner-session-token`,
    expectedIdentity: { kind: "random_ephemeral", runnerPid: process.pid },
    dependencies: [listenerAssetId],
    cleanupPolicy: "invalidate_after_listener_closes",
    userData: false,
    secretBearing: true,
    status: "planned",
  });

  const token = randomBytes(24).toString("hex");
  instance = updateAsset(instance, tokenAssetId, { status: "created" });

  const emit = (type: CoraxEvent["type"], session: Session, payload: Record<string, unknown>, ids?: Partial<CoraxEvent>): void => {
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
    for (const client of clients) if (client.socket.readyState === client.socket.OPEN) client.socket.send(message);
  };

  const findSession = (id: string): Session | undefined => sessions.get(id);

  codex.on("notification", (notification: CodexNotification) => {
    const params = notification.params;
    const threadId = extractString(params, ["threadId"]) ?? extractString(extractRecord(params, "thread"), ["id"]);
    const session = [...sessions.values()].find((candidate) => candidate.threadId === threadId);
    if (!session) return;

    const turn = extractRecord(params, "turn");
    const turnId = extractString(params, ["turnId"]) ?? extractString(turn, ["id"]) ?? session.activeTurnId;
    const item = extractRecord(params, "item");
    const itemId = extractString(params, ["itemId"]) ?? extractString(item, ["id"]);
    if (notification.method === "turn/started") {
      session.status = "running";
      session.activeTurnId = turnId;
      emit("turn.started", session, { raw: params }, { turnId });
    } else if (notification.method === "item/agentMessage/delta") {
      const delta = extractString(params, ["delta", "text"]) ?? extractString(extractRecord(params, "item"), ["delta", "text"]) ?? "";
      session.assistantText += delta;
      emit("message.delta", session, { delta }, { turnId, itemId });
    } else if (notification.method === "item/started") {
      emit("item.started", session, { raw: params }, { turnId, itemId });
    } else if (notification.method === "item/completed") {
      emit("item.completed", session, { raw: params }, { turnId, itemId });
    } else if (notification.method === "thread/status/changed") {
      emit("session.status", session, { raw: params });
    } else if (notification.method === "turn/completed") {
      const status = extractString(turn, ["status"]) ?? extractString(params, ["status"]);
      session.status = session.status === "interrupt_requested" ? "interrupted" : status === "failed" ? "failed" : "idle";
      emit(session.status === "failed" ? "turn.failed" : session.status === "interrupted" ? "turn.interrupted" : "turn.completed", session, { raw: params }, { turnId });
      session.activeTurnId = undefined;
    } else {
      emit("codex.notification", session, { method: notification.method, params });
    }
  });

  codex.on("diagnostic", (diagnostic: Record<string, unknown>) => {
    for (const session of sessions.values()) emit("runner.error", session, { code: "invalid_codex_event", diagnostic });
  });

  codex.on("exit", (exit: Record<string, unknown>) => {
    for (const session of sessions.values()) {
      if (session.status !== "closed") {
        session.status = "failed";
        emit("runner.exited", session, { ...exit, stderr: codex.stderrText ? "present_redacted" : "empty" });
      }
    }
  });

  try {
    await codex.start();
    const identity = codex.identity;
    if (!identity) throw new Error("Codex app-server identity is unavailable");
    instance = updateAsset(instance, processAssetId, {
      locator: `pid:${identity.pid}`,
      expectedIdentity: identity,
      status: "created",
    });
  } catch (error) {
    const stopped = await codex.stop();
    if (stopped) cleanupDevInstance(instance);
    throw error;
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const origin = request.headers.origin;
    if (url.pathname === "/health") {
      writeJson(response, 200, { ok: true, service: "corax-runner", version: CORAX_VERSION });
      return;
    }
    if (url.pathname === "/bootstrap" && request.method === "GET") {
      if (!originAllowed(origin)) {
        writeJson(response, 403, resultError("origin_not_allowed", "Corax only accepts the configured local UI origin"));
        return;
      }
      writeJson(response, 200, {
        version: CORAX_VERSION,
        protocolVersion: CORAX_PROTOCOL_VERSION,
        secretBearing: true,
        token,
        port: server.address() && typeof server.address() === "object" ? (server.address() as { port: number }).port : null,
        workspace: options.workspace,
      });
      return;
    }
    writeJson(response, 404, resultError("not_found", "Corax runner route not found"));
  });

  const websocket = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/ws" || url.searchParams.get("token") !== token || !originAllowed(request.headers.origin)) {
      socket.destroy();
      return;
    }
    websocket.handleUpgrade(request, socket, head, (ws) => websocket.emit("connection", ws, request));
  });

  websocket.on("connection", (socket: WebSocket, request: IncomingMessage) => {
    const client: Client = { socket, origin: request.headers.origin ?? "" };
    clients.add(client);
    socket.send(JSON.stringify({ kind: "ready", version: CORAX_VERSION, protocolVersion: CORAX_PROTOCOL_VERSION }));
    socket.on("message", async (data) => {
      let envelope: { requestId?: string; command?: unknown };
      try {
        envelope = JSON.parse(data.toString()) as { requestId?: string; command?: unknown };
      } catch {
        socket.send(JSON.stringify({ kind: "result", ok: false, error: { code: "invalid_json", message: "Command must be JSON" } }));
        return;
      }
      const requestIdValue = envelope.requestId ?? requestId();
      if (!acceptingCommands) {
        socket.send(JSON.stringify({ kind: "result", requestId: requestIdValue, ...resultError("runner_draining", "Corax is shutting down") }));
        return;
      }
      if (!isCoraxCommand(envelope.command)) {
        socket.send(JSON.stringify({ kind: "result", requestId: requestIdValue, ...resultError("invalid_command", "Unsupported Corax command") }));
        return;
      }
      const command = envelope.command as CoraxCommand;
      try {
        let result: Record<string, unknown>;
        if (command.type === "session.create") {
          const thread = await codex.startThread(options.workspace);
          const session: Session = { id: randomUUID(), threadId: thread.id, workspace: options.workspace, status: "idle", assistantText: "" };
          sessions.set(session.id, session);
          emit("session.started", session, { workspace: session.workspace });
          result = { ok: true, sessionId: session.id, threadId: session.threadId };
        } else {
          const session = findSession(command.sessionId);
          if (!session) {
            socket.send(JSON.stringify({ kind: "result", requestId: requestIdValue, ...resultError("session_not_found", "Corax session not found") }));
            return;
          }
          if (command.type === "turn.send") {
            if (session.activeTurnId || session.status === "running" || session.status === "interrupt_requested") {
              socket.send(JSON.stringify({ kind: "result", requestId: requestIdValue, ...resultError("turn_active", "This session already has an active turn") }));
              return;
            }
            session.status = "running";
            try {
              const turn = await codex.startTurn(session.threadId, command.text);
              session.activeTurnId = turn.id;
              result = { ok: true, sessionId: session.id, threadId: session.threadId, turnId: turn.id };
            } catch (error) {
              session.activeTurnId = undefined;
              session.status = "idle";
              throw error;
            }
          } else if (command.type === "turn.interrupt") {
            if (!session.activeTurnId) {
              socket.send(JSON.stringify({ kind: "result", requestId: requestIdValue, ...resultError("no_active_turn", "This session has no active turn") }));
              return;
            }
            session.status = "interrupt_requested";
            emit("turn.interrupt_requested", session, { requested: true });
            await codex.interruptTurn(session.threadId, session.activeTurnId);
            result = { ok: true, sessionId: session.id, turnId: session.activeTurnId };
          } else if (command.type === "session.status") {
            result = { ok: true, sessionId: session.id, threadId: session.threadId, status: session.status, workspace: session.workspace };
          } else {
            session.status = "closed";
            result = { ok: true, sessionId: session.id };
          }
        }
        socket.send(JSON.stringify({ kind: "result", requestId: requestIdValue, ...result }));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Corax command failed";
        socket.send(JSON.stringify({ kind: "result", requestId: requestIdValue, ...resultError("command_failed", message) }));
      }
    });
    socket.on("close", () => clients.delete(client));
    socket.on("error", () => clients.delete(client));
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(options.requestedPort ?? 4310, "127.0.0.1", () => resolve());
    });
  } catch (error) {
    const stopped = await codex.stop();
    if (stopped) cleanupDevInstance(instance);
    throw error;
  }
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Corax runner did not expose a TCP address");
  instance = updateAsset(instance, listenerAssetId, {
    locator: `127.0.0.1:${address.port}`,
    expectedIdentity: { host: "127.0.0.1", port: address.port, pid: process.pid },
    status: "created",
  });

  let closePromise: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (closePromise) return closePromise;
    closePromise = (async (): Promise<void> => {
      acceptingCommands = false;
      const failures: string[] = [];
      let websocketStopped = false;
      let listenerStopped = false;
      try {
        for (const client of clients) client.socket.close(1001, "Corax runner shutting down");
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => { if (!settled) { settled = true; resolve(); } };
          const timer = setTimeout(() => {
            for (const client of clients) client.socket.terminate();
            failures.push("websocket: close timed out; manifest retained");
            websocket.close();
            finish();
          }, 1_000);
          websocket.close(() => { websocketStopped = true; clearTimeout(timer); finish(); });
        });
      } catch (error) {
        failures.push(`websocket: ${error instanceof Error ? error.message : "unknown error"}`);
      }
      try {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => { if (!settled) { settled = true; resolve(); } };
          const timer = setTimeout(() => {
            failures.push("http: close timed out; manifest retained");
            server.closeAllConnections?.();
            finish();
          }, 1_000);
          server.close((error) => {
            clearTimeout(timer);
            if (error && (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING") {
              failures.push(`http: ${error.message}`);
            } else {
              listenerStopped = true;
            }
            finish();
          });
        });
      } catch (error) {
        failures.push(`http: ${error instanceof Error ? error.message : "unknown error"}`);
      }
      if (websocketStopped && listenerStopped) {
        try {
          instance = updateAsset(instance, listenerAssetId, { status: "removed" });
          instance = updateAsset(instance, tokenAssetId, { status: "removed" });
        } catch (error) {
          failures.push(`listener/token manifest: ${error instanceof Error ? error.message : "unknown error"}`);
        }
      }
      let codexStopped = false;
      try {
        codexStopped = await codex.stop();
        if (!codexStopped) failures.push("Codex app-server did not stop cleanly; manifest retained");
      } catch (error) {
        failures.push(`codex: ${error instanceof Error ? error.message : "unknown error"}`);
      }
      if (codexStopped) {
        try {
          instance = updateAsset(instance, processAssetId, { status: "removed" });
        } catch (error) {
          failures.push(`Codex manifest: ${error instanceof Error ? error.message : "unknown error"}`);
        }
      }
      if (failures.length === 0 && websocketStopped && listenerStopped && codexStopped) {
        const cleanup = cleanupDevInstance(instance);
        if (!cleanup.removed) failures.push(`cleanup retained: ${cleanup.retained.join(", ")}`);
      }
      if (failures.length > 0) throw new Error(`Corax runner shutdown incomplete: ${failures.join("; ")}`);
    })();
    return closePromise;
  };

  return { port: address.port, token, close };
}
