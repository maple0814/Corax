import { EventEmitter } from "node:events";
import type { ContextReferences } from "../../src/context/turn-input.js";
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import type {
  CoraxCommand,
  ModelOption,
  ModelSelection,
} from "@corax/protocol";
import {
  CodexRpcError,
  type AppServerIdentity,
  type CodexAppServerPort,
  type CodexNotification,
  type CodexServerRequest,
} from "../../src/codex/app-server.js";
import { createDevInstance } from "../../src/isolation/manifest.js";
import {
  SqliteStore,
  workspaceDatabasePath,
} from "../../src/persistence/sqlite-store.js";
import { startRunnerServer } from "../../src/server/index.js";

type Command = CoraxCommand;
export type ResultMessage = {
  runtime?: import("@corax/protocol").SessionRuntimeStatus;
  kind: "result";
  requestId: string;
  ok: boolean;
  sessionId?: string;
  threadId?: string;
  turnId?: string;
  status?: string;
  replayComplete?: boolean;
  error?: { code: string };
};

export class FakeCodex extends EventEmitter implements CodexAppServerPort {
  readonly identity: {
    -readonly [K in keyof AppServerIdentity]: AppServerIdentity[K];
  };
  constructor(processGroupId: number | null = null) {
    super();
    this.identity = {
      pid: process.pid,
      processGroupId,
      version: "0.177.4",
      cwd: tmpdir(),
      startedAt: new Date().toISOString(),
      executable: "fake-codex",
      parentPid: process.pid,
    };
  }
  readonly stderrText = "";
  threadStarts = 0;
  turnStarts = 0;
  interruptCalls = 0;
  stopCalls = 0;
  serverResponses: Array<{
    id: number | string;
    result: Record<string, unknown>;
  }> = [];
  serverRejections: Array<{
    id: number | string;
    code: number;
    message: string;
  }> = [];
  models: ModelOption[] = [];
  generateCandidate: NonNullable<CodexAppServerPort["generateCandidate"]> =
    async () => {
      throw new Error("unexpected_dispatch");
    };
  selections: (ModelSelection | undefined)[] = [];
  turnInputs: {
    text?: string;
    mode?: "plan";
    references?: ContextReferences;
  }[] = [];
  failStartTurn: "before_accept" | "after_accept" | "rpc_reject" | undefined;
  failInterrupt = false;
  threadStartGate: Promise<void> | undefined;
  turnStartGate: Promise<void> | undefined;
  failStart = false;
  stopResult = true;

  async start(): Promise<void> {
    if (this.failStart) throw new Error("fake app-server failed to start");
  }

  threadMatches = true;
  async matchesThreadWorkspace(): Promise<boolean> {
    return this.threadMatches;
  }
  async startThread(): Promise<{ id: string; raw: Record<string, unknown> }> {
    const id = `thread-${++this.threadStarts}`;
    await this.threadStartGate;
    return { id, raw: {} };
  }

  async listModels(): Promise<ModelOption[]> {
    return this.models;
  }

  async startTurn(
    threadId: string,
    text?: string,
    selection?: ModelSelection,
    mode?: "plan",
    references?: ContextReferences,
  ): Promise<{ id: string; raw: Record<string, unknown> }> {
    this.selections.push(selection);
    this.turnInputs.push({ text, mode, references });
    this.turnStarts += 1;
    const turnId = `turn-${this.turnStarts}`;
    if (this.failStartTurn === "after_accept") {
      this.emitNotification("turn/started", { threadId, turnId });
      throw new Error("fake response was lost after Codex accepted turn/start");
    }
    if (this.failStartTurn === "before_accept")
      throw new Error("fake turn/start rejected");
    if (this.failStartTurn === "rpc_reject")
      throw new CodexRpcError(
        "turn/start",
        -1,
        "fake definitive RPC rejection",
      );
    await this.turnStartGate;
    return { id: turnId, raw: {} };
  }

  interruptTurn: CodexAppServerPort["interruptTurn"] = async () => {
    this.interruptCalls += 1;
    if (this.failInterrupt) throw new Error("fake interrupt request failed");
  };

  respondToServerRequest(
    id: number | string,
    result: Record<string, unknown>,
  ): void {
    this.serverResponses.push({ id, result });
  }

  rejectServerRequest(
    id: number | string,
    code = -32601,
    message = "Unsupported request",
  ): void {
    this.serverRejections.push({ id, code, message });
  }

  async stop(): Promise<boolean> {
    this.stopCalls += 1;
    return this.stopResult;
  }

  emitNotification(method: string, params: Record<string, unknown>): void {
    this.emit("notification", { method, params } satisfies CodexNotification);
  }

  emitServerRequest(request: CodexServerRequest): void {
    this.emit("request", request);
  }
}

export type Fixture<T extends CodexAppServerPort = FakeCodex> = {
  codex: T;
  socket: WebSocket;
  host: "127.0.0.1";
  port: number;
  token: string;
  workspace: string;
  projectRoot: string;
  instanceDir: string;
  stopRunner: () => Promise<void>;
  close: () => Promise<void>;
};

// Directory replacement needs the desktop layout: open SQLite files live
// under the app root so that Windows can move the project directory.
export async function openFixture(
  configureStore?: (store: SqliteStore) => void,
  createProviders?: (
    history: string,
  ) => import("../../src/providers/service.js").Providers,
  history: "project" | "external" = "project",
): Promise<Fixture> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-server-test-")));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  return startFixture(
    root,
    workspace,
    "dev-server-test",
    configureStore,
    createProviders,
    undefined,
    history,
  );
}

export async function startFixture(
  root: string,
  workspace: string,
  instanceId: string,
  configureStore?: (store: SqliteStore) => void,
  createProviders?: (
    history: string,
  ) => import("../../src/providers/service.js").Providers,
  codex: FakeCodex = new FakeCodex(),
  history: "project" | "external" = "project",
): Promise<Fixture> {
  return startPortFixture(
    root,
    workspace,
    instanceId,
    codex,
    configureStore,
    createProviders,
    undefined,
    false,
    history,
  );
}

export async function startPortFixture<T extends CodexAppServerPort>(
  root: string,
  workspace: string,
  instanceId: string,
  codex: T,
  configureStore?: (store: SqliteStore) => void,
  createProviders?: (
    history: string,
  ) => import("../../src/providers/service.js").Providers,
  scope?: "workspace" | "unassociated",
  onDemand = false,
  history: "project" | "external" = "project",
): Promise<Fixture<T>> {
  const instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: "0.1.0",
    instanceId,
  });
  const databasePath = workspaceDatabasePath(
    history === "external" ? join(root, ".corax") : root,
    workspace,
  );
  const persistence =
    configureStore || history === "external"
      ? new SqliteStore(databasePath)
      : undefined;
  if (persistence) configureStore?.(persistence);
  const runner = await startRunnerServer({
    instance,
    scope,
    onDemand,
    persistence,
    providers: createProviders?.(databasePath),
    workspace,
    requestedPort: 0,
    codex,
  });
  const socket = new WebSocket(
    `ws://127.0.0.1:${runner.port}/ws`,
    ["corax.v1", `corax.auth.${runner.token}`],
    {
      headers: { origin: "http://127.0.0.1:4173" },
    },
  );
  const readyPromise = waitForMessage(
    socket,
    (message) => message.kind === "ready",
  );
  await new Promise<void>((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  await readyPromise;
  return {
    codex,
    socket,
    host: runner.host,
    port: runner.port,
    token: runner.token,
    workspace,
    projectRoot: root,
    instanceDir: instance.manifest.instanceDir,
    stopRunner: runner.close,
    close: async () => {
      socket.close();
      await runner.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export function waitForMessage(
  socket: WebSocket,
  predicate: (message: Record<string, unknown>) => boolean,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error("timed out waiting for Runner message"));
    }, 2_000);
    const onMessage = (data: WebSocket.RawData): void => {
      let value: unknown;
      try {
        value = JSON.parse(data.toString()) as unknown;
      } catch {
        return;
      }
      if (!value || typeof value !== "object" || Array.isArray(value)) return;
      const message = value as Record<string, unknown>;
      if (!predicate(message)) return;
      clearTimeout(timer);
      socket.off("message", onMessage);
      resolve(message);
    };
    socket.on("message", onMessage);
  });
}

export async function sendCommand(
  fixture: Pick<Fixture, "socket">,
  requestId: string,
  command: Command,
): Promise<ResultMessage> {
  const resultPromise = waitForMessage(
    fixture.socket,
    (message) => message.kind === "result" && message.requestId === requestId,
  );
  fixture.socket.send(JSON.stringify({ version: 1, requestId, command }));
  return (await resultPromise) as ResultMessage;
}
