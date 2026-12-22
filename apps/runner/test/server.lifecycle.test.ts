import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import WebSocket from "ws";
import type {
  CoraxCommand,
  CoraxEvent,
  ModelOption,
  ModelSelection,
} from "@corax/protocol";
import {
  CodexRpcError,
  type CodexAppServerPort,
  type CodexNotification,
  type CodexServerRequest,
} from "../src/codex/app-server.js";
import { createDevInstance, updateAsset } from "../src/isolation/manifest.js";
import {
  SqliteStore,
  workspaceDatabasePath,
} from "../src/persistence/sqlite-store.js";
import type { AssetManifestWriter } from "../src/server/runner-assets.js";
import { startRunnerServer } from "../src/server/index.js";

type Command = CoraxCommand;
type ResultMessage = {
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

class FakeCodex extends EventEmitter implements CodexAppServerPort {
  readonly identity = {
    pid: process.pid,
    processGroupId: null,
    version: "0.177.4",
    cwd: tmpdir(),
    startedAt: new Date().toISOString(),
    executable: "fake-codex",
    parentPid: process.pid,
  };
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
  selections: (ModelSelection | undefined)[] = [];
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
    this.threadStarts += 1;
    await this.threadStartGate;
    return { id: `thread-${this.threadStarts}`, raw: {} };
  }

  async listModels(): Promise<ModelOption[]> {
    return this.models;
  }

  async startTurn(
    threadId: string,
    _text?: string,
    selection?: ModelSelection,
  ): Promise<{ id: string; raw: Record<string, unknown> }> {
    this.selections.push(selection);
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

  async interruptTurn(): Promise<void> {
    this.interruptCalls += 1;
    if (this.failInterrupt) throw new Error("fake interrupt request failed");
  }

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

type Fixture = {
  codex: FakeCodex;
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

async function openFixture(
  configureStore?: (store: SqliteStore) => void,
): Promise<Fixture> {
  const root = mkdtempSync(join(tmpdir(), "corax-server-test-"));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: "0.1.0",
    instanceId: "dev-server-test",
  });
  const codex = new FakeCodex();
  const persistence = configureStore
    ? new SqliteStore(workspaceDatabasePath(root, workspace))
    : undefined;
  if (persistence) configureStore?.(persistence);
  const runner = await startRunnerServer({
    instance,
    persistence,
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

function expectSocketRejected(
  port: number,
  token: string,
  origin?: string,
  route = "/ws",
): Promise<void> {
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}${route}`,
    ["corax.v1", `corax.auth.${token}`],
    origin ? { headers: { origin } } : undefined,
  );
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.terminate();
      reject(new Error("timed out waiting for rejected WebSocket handshake"));
    }, 2_000);
    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    socket.once("open", () => {
      socket.close();
      finish(new Error("Runner accepted an unauthorized WebSocket handshake"));
    });
    socket.once("error", () => finish());
    socket.once("close", () => finish());
  });
}

test("failed turn.started append blocks success, broadcasts and further dispatch but closes resources", async () => {
  let closed = false;
  const fixture = await openFixture((store) => {
    const append = store.appendEvent.bind(store);
    const close = store.close.bind(store);
    store.appendEvent = (event, projection) => {
      if (event.type === "turn.started")
        throw new Error("injected write failure");
      append(event, projection);
    };
    store.close = () => {
      close();
      closed = true;
    };
  });
  try {
    const events: string[] = [];
    fixture.socket.on("message", (data) => {
      const frame = JSON.parse(data.toString());
      if (frame.kind === "event") events.push(frame.event.type);
    });
    const created = await sendCommand(fixture, "write-session", {
      type: "session.create",
    });
    const command = {
      type: "turn.send" as const,
      sessionId: created.sessionId!,
      text: "check",
    };
    const result = await sendCommand(fixture, "write-turn", command);
    assert.equal(result.ok, false);
    assert.equal(
      (await sendCommand(fixture, "write-again", command)).error?.code,
      "runner_draining",
    );
    assert.equal(fixture.codex.turnStarts, 1);
    assert.deepEqual(events, [
      "session.started",
      "message.created",
      "turn.starting",
    ]);
    await assert.rejects(fixture.stopRunner(), /persistence_shutdown_failed/);
    assert.equal(closed, true);
    assert.equal(fixture.codex.stopCalls, 1);
    assert.equal(existsSync(join(fixture.instanceDir, "manifest.json")), true);
  } finally {
    fixture.socket.close();
    await fixture.stopRunner().catch(() => undefined);
    rmSync(fixture.projectRoot, { recursive: true, force: true });
  }
});

test("failed interrupt persistence during drain still stops Codex and retains the recovery manifest", async () => {
  const fixture = await openFixture((store) => {
    const append = store.appendEvent.bind(store);
    store.appendEvent = (event, projection) => {
      if (event.type === "turn.interrupt_requested")
        throw new Error("injected");
      append(event, projection);
    };
  });
  try {
    const created = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(created.sessionId);
    const turn = await sendCommand(fixture, "send", {
      type: "turn.send",
      sessionId: created.sessionId,
      text: "start",
    });
    assert.equal(turn.ok, true);
    await assert.rejects(fixture.stopRunner(), /persistence_shutdown_failed/);
    assert.equal(fixture.codex.stopCalls, 1);
    assert.equal(existsSync(join(fixture.instanceDir, "manifest.json")), true);
  } finally {
    fixture.socket.close();
    await fixture.stopRunner().catch(() => undefined);
    rmSync(fixture.projectRoot, { recursive: true, force: true });
  }
});

test("bootstrap requires an exact Origin and never enables wildcard CORS", async () => {
  const fixture = await openFixture();
  try {
    assert.equal(fixture.host, "127.0.0.1");
    const baseUrl = `http://${fixture.host}:${fixture.port}/bootstrap`;
    const query = await fetch(`${baseUrl}?token=forbidden`, {
      headers: { Origin: "http://127.0.0.1:4173" },
    });
    assert.equal(query.status, 404);
    const missingOrigin = await fetch(baseUrl);
    assert.equal(missingOrigin.status, 403);
    const unknownOrigin = await fetch(baseUrl, {
      headers: { Origin: "https://untrusted.invalid" },
    });
    assert.equal(unknownOrigin.status, 403);

    const accepted = await fetch(baseUrl, {
      headers: { Origin: "http://127.0.0.1:4173" },
    });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.headers.get("cache-control"), "no-store");
    assert.equal(accepted.headers.get("access-control-allow-origin"), null);
    const bootstrap = (await accepted.json()) as { token?: unknown };
    assert.equal(
      typeof bootstrap.token === "string" &&
        /^[a-f0-9]{48}$/.test(bootstrap.token),
      true,
    );
  } finally {
    await fixture.close();
  }
});

test("WebSocket rejects missing Origin, unknown Origin, and an incorrect token", async () => {
  const fixture = await openFixture();
  try {
    await expectSocketRejected(fixture.port, fixture.token);
    await expectSocketRejected(
      fixture.port,
      fixture.token,
      "http://127.0.0.1:4173",
      "/ws?token=forbidden",
    );
    await expectSocketRejected(
      fixture.port,
      fixture.token,
      "https://untrusted.invalid",
    );
    await expectSocketRejected(
      fixture.port,
      "0".repeat(48),
      "http://127.0.0.1:4173",
    );
  } finally {
    await fixture.close();
  }
});

test("normal Runner shutdown removes its listener/process manifest and instance directory", async () => {
  const fixture = await openFixture();
  await fixture.close();

  assert.equal(fixture.codex.stopCalls, 1);
  assert.equal(existsSync(fixture.instanceDir), false);
});

test("clean Runner shutdown retains the user-owned history database", async () => {
  const fixture = await openFixture();
  const databasePath = workspaceDatabasePath(
    fixture.projectRoot,
    fixture.workspace,
  );
  fixture.socket.close();
  await fixture.stopRunner();
  try {
    assert.equal(existsSync(databasePath), true);
  } finally {
    rmSync(fixture.projectRoot, { recursive: true, force: true });
  }
});

test("session.started records only the selected workspace and current conversation context", async () => {
  const fixture = await openFixture();
  try {
    const eventPromise = waitForMessage(
      fixture.socket,
      (message) =>
        message.kind === "event" &&
        (message.event as { type?: string } | undefined)?.type ===
          "session.started",
    );
    const session = await sendCommand(fixture, "create-context", {
      type: "session.create",
    });
    const event = await eventPromise;
    const payload = (event.event as { payload?: Record<string, unknown> })
      .payload;
    const snapshot = payload?.contextSnapshot as
      | {
          id?: string;
          workspace?: { path?: string; provenance?: string };
          conversation?: {
            sessionId?: string;
            threadId?: string;
            provenance?: string;
          };
        }
      | undefined;

    assert.equal(typeof snapshot?.id, "string");
    assert.equal(snapshot?.workspace?.path, fixture.workspace);
    assert.equal(snapshot?.workspace?.provenance, "runner-selected-workspace");
    assert.equal(snapshot?.conversation?.sessionId, session.sessionId);
    assert.equal(snapshot?.conversation?.threadId, session.threadId);
    assert.equal(snapshot?.conversation?.provenance, "corax-session-thread");
  } finally {
    await fixture.close();
  }
});

test("approval responses are bound to the active thread, turn, and item", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "approval-session", {
      type: "session.create",
    });
    const turn = await sendCommand(fixture, "approval-turn", {
      type: "turn.send",
      sessionId: session.sessionId!,
      text: "perform the isolated approved operation",
    });
    const approvalEventPromise = waitForMessage(
      fixture.socket,
      (message) =>
        message.kind === "event" &&
        (message.event as { type?: string } | undefined)?.type ===
          "approval.requested",
    );
    fixture.codex.emitServerRequest({
      id: 41,
      method: "item/commandExecution/requestApproval",
      params: {
        threadId: session.threadId,
        turnId: turn.turnId,
        itemId: "item-approval-1",
        startedAtMs: Date.now(),
        kind: "command",
        command: "printf CORAX_APPROVAL_PROBE > corax-approval-probe.txt",
        cwd: fixture.workspace,
        environmentId: "local",
        availableDecisions: ["accept", "decline", "cancel"],
        proposedExecpolicyAmendment: ["not-applied-by-one-time-accept"],
      },
    });
    const approvalEvent = await approvalEventPromise;
    const approval = (
      approvalEvent.event as { payload: Record<string, unknown> }
    ).payload;
    assert.equal(approval.kind, "command");
    assert.equal(approval.canAccept, true);
    assert.equal(
      approval.command,
      "printf CORAX_APPROVAL_PROBE > corax-approval-probe.txt",
    );
    assert.equal(approval.cwd, fixture.workspace);

    const resolvedPromise = waitForMessage(
      fixture.socket,
      (message) =>
        message.kind === "event" &&
        (message.event as { type?: string } | undefined)?.type ===
          "approval.resolved",
    );
    const response = await sendCommand(fixture, "approval-accept", {
      type: "approval.respond",
      sessionId: session.sessionId!,
      approvalId: approval.approvalId as string,
      decision: "accept",
    });
    assert.equal(response.ok, true);
    assert.deepEqual(fixture.codex.serverResponses, [
      { id: 41, result: { decision: "accept" } },
    ]);
    const resolved = await resolvedPromise;
    assert.equal(
      (resolved.event as { payload: Record<string, unknown> }).payload.decision,
      "accept",
    );

    const replay = await sendCommand(fixture, "approval-second-decision", {
      type: "approval.respond",
      sessionId: session.sessionId!,
      approvalId: approval.approvalId as string,
      decision: "decline",
    });
    assert.equal(replay.error?.code, "approval_already_resolved");
    assert.equal(fixture.codex.serverResponses.length, 1);
  } finally {
    await fixture.close();
  }
});

test("terminal turns expire unresolved approvals without sending a late RPC response", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "approval-terminal-session", {
      type: "session.create",
    });
    const turn = await sendCommand(fixture, "approval-terminal-turn", {
      type: "turn.send",
      sessionId: session.sessionId!,
      text: "wait for a terminal approval race",
    });
    const requested = waitForMessage(
      fixture.socket,
      (message) =>
        message.kind === "event" &&
        (message.event as { type?: string } | undefined)?.type ===
          "approval.requested",
    );
    fixture.codex.emitServerRequest({
      id: 77,
      method: "item/fileChange/requestApproval",
      params: {
        threadId: session.threadId,
        turnId: turn.turnId,
        itemId: "item-terminal-race",
        startedAtMs: Date.now(),
        grantRoot: null,
      },
    });
    await requested;
    const resolved = waitForMessage(
      fixture.socket,
      (message) =>
        message.kind === "event" &&
        (message.event as { type?: string } | undefined)?.type ===
          "approval.resolved",
    );
    fixture.codex.emitNotification("turn/completed", {
      threadId: session.threadId,
      turnId: turn.turnId,
      turn: { id: turn.turnId, status: "completed" },
    });
    const terminalApproval = await resolved;
    const payload = (
      terminalApproval.event as { payload: Record<string, unknown> }
    ).payload;
    assert.equal(payload.status, "expired");
    assert.equal(fixture.codex.serverResponses.length, 0);
  } finally {
    await fixture.close();
  }
});

test("approvals outside the active turn and unsupported roots fail closed", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "approval-invalid-session", {
      type: "session.create",
    });
    const turn = await sendCommand(fixture, "approval-invalid-turn", {
      type: "turn.send",
      sessionId: session.sessionId!,
      text: "wait for an approval",
    });
    fixture.codex.emitServerRequest({
      id: "approval-root",
      method: "item/fileChange/requestApproval",
      params: {
        threadId: session.threadId,
        turnId: turn.turnId,
        itemId: "item-file-1",
        startedAtMs: Date.now(),
        grantRoot: "/outside/workspace",
      },
    });
    const event = await waitForMessage(
      fixture.socket,
      (message) =>
        message.kind === "event" &&
        (message.event as { type?: string } | undefined)?.type ===
          "approval.requested",
    );
    const payload = (event.event as { payload: Record<string, unknown> })
      .payload;
    assert.equal(payload.canAccept, false);
    const denied = await sendCommand(fixture, "approval-root-accept", {
      type: "approval.respond",
      sessionId: session.sessionId!,
      approvalId: payload.approvalId as string,
      decision: "accept",
    });
    assert.equal(denied.error?.code, "approval_scope_not_supported");
    assert.equal(fixture.codex.serverResponses.length, 0);

    fixture.codex.emitServerRequest({
      id: 43,
      method: "item/fileChange/requestApproval",
      params: {
        threadId: "other-thread",
        turnId: turn.turnId,
        itemId: "item-file-2",
        startedAtMs: Date.now(),
      },
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(fixture.codex.serverRejections.at(-1), {
      id: 43,
      code: -32600,
      message: "Approval does not belong to an active session",
    });
  } finally {
    await fixture.close();
  }
});

test("manifest failure during shutdown retains the instance for recovery", async () => {
  const root = mkdtempSync(join(tmpdir(), "corax-shutdown-manifest-test-"));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: "0.1.0",
    instanceId: "dev-shutdown-manifest-test",
  });
  const codex = new FakeCodex();
  const writer: AssetManifestWriter = (current, assetId, fields) => {
    if (assetId.endsWith(":codex-app-server") && fields.status === "removed")
      throw new Error("injected shutdown manifest failure");
    return updateAsset(current, assetId, fields);
  };

  try {
    const runner = await startRunnerServer({
      instance,
      workspace,
      requestedPort: 0,
      codex,
      assetWriter: writer,
    });
    await assert.rejects(runner.close(), /injected shutdown manifest failure/);
    const manifest = JSON.parse(
      readFileSync(instance.manifestPath, "utf8"),
    ) as { assets: Array<{ assetId: string; status: string }> };
    const processAsset = manifest.assets.find((asset) =>
      asset.assetId.endsWith(":codex-app-server"),
    );
    assert.equal(processAsset?.status, "created");
    assert.equal(existsSync(instance.manifestPath), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Runner shutdown reports an app-server that did not stop and retains its manifest", async () => {
  const fixture = await openFixture();
  fixture.codex.stopResult = false;
  try {
    await assert.rejects(fixture.stopRunner(), /did not stop cleanly/);
    assert.equal(existsSync(fixture.instanceDir), true);
  } finally {
    rmSync(fixture.projectRoot, { recursive: true, force: true });
  }
});

test("listener manifest update failure closes the bound listener and stops Codex", async () => {
  const root = mkdtempSync(join(tmpdir(), "corax-startup-test-"));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: "0.1.0",
    instanceId: "dev-startup-test",
  });
  const codex = new FakeCodex();
  let boundPort: number | undefined;
  const writer: AssetManifestWriter = (current, assetId, fields) => {
    if (assetId.endsWith(":runner-listener") && fields.status === "created") {
      const expected = fields.expectedIdentity;
      if (expected && typeof expected.port === "number")
        boundPort = expected.port;
      throw new Error("injected listener manifest failure");
    }
    return updateAsset(current, assetId, fields);
  };

  try {
    await assert.rejects(
      startRunnerServer({
        instance,
        workspace,
        requestedPort: 0,
        codex,
        assetWriter: writer,
      }),
      /injected listener manifest failure/,
    );
    assert.equal(codex.stopCalls, 1);
    assert.ok(boundPort);
    await assert.rejects(fetch(`http://127.0.0.1:${boundPort}/health`));
    assert.equal(existsSync(instance.manifest.instanceDir), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Codex process manifest update failure stops Codex before returning startup error", async () => {
  const root = mkdtempSync(join(tmpdir(), "corax-process-manifest-test-"));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: "0.1.0",
    instanceId: "dev-process-manifest-test",
  });
  const codex = new FakeCodex();
  const writer: AssetManifestWriter = (current, assetId, fields) => {
    if (assetId.endsWith(":codex-app-server") && fields.status === "created")
      throw new Error("injected process manifest failure");
    return updateAsset(current, assetId, fields);
  };

  try {
    await assert.rejects(
      startRunnerServer({
        instance,
        workspace,
        requestedPort: 0,
        codex,
        assetWriter: writer,
      }),
      /injected process manifest failure/,
    );
    assert.equal(codex.stopCalls, 1);
    assert.equal(existsSync(instance.manifest.instanceDir), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("failed cleanup retains the manifest when Codex cannot stop", async () => {
  const root = mkdtempSync(join(tmpdir(), "corax-stop-failure-test-"));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: "0.1.0",
    instanceId: "dev-stop-failure-test",
  });
  const codex = new FakeCodex();
  codex.failStart = true;
  codex.stopResult = false;

  try {
    await assert.rejects(
      startRunnerServer({ instance, workspace, requestedPort: 0, codex }),
      /fake app-server failed to start/,
    );
    assert.equal(codex.stopCalls, 1);
    assert.equal(existsSync(instance.manifestPath), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("listener bind failure stops the started Codex process and removes this instance", async () => {
  const occupied = createTcpServer();
  await new Promise<void>((resolve) =>
    occupied.listen(0, "127.0.0.1", resolve),
  );
  const address = occupied.address();
  assert.ok(address && typeof address !== "string");
  const root = mkdtempSync(join(tmpdir(), "corax-bind-failure-test-"));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: "0.1.0",
    instanceId: "dev-bind-failure-test",
  });
  const codex = new FakeCodex();

  try {
    await assert.rejects(
      startRunnerServer({
        instance,
        workspace,
        requestedPort: address.port,
        codex,
      }),
      /EADDRINUSE/,
    );
    assert.equal(codex.stopCalls, 1);
    assert.equal(existsSync(instance.manifest.instanceDir), false);
  } finally {
    await new Promise<void>((resolve, reject) =>
      occupied.close((error) => (error ? reject(error) : resolve())),
    );
    rmSync(root, { recursive: true, force: true });
  }
});

test("Codex exit fails an active turn and releases the session for close", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(session.sessionId);
    await sendCommand(fixture, "turn", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "start",
    });
    const failurePromise = waitForMessage(
      fixture.socket,
      (message) =>
        message.kind === "event" &&
        (message.event as { type?: string } | undefined)?.type ===
          "turn.failed",
    );
    fixture.codex.emit("exit", { code: 23, signal: null });
    const failureEvent = await failurePromise;
    const failurePayload = (
      failureEvent.event as { payload?: Record<string, unknown> }
    ).payload;
    assert.equal(failurePayload?.code, "codex_process_exited");
    assert.equal(failurePayload?.exitCode, 23);
    assert.equal(failurePayload?.signal, null);

    const status = await sendCommand(fixture, "status", {
      type: "session.status",
      sessionId: session.sessionId,
    });
    const close = await sendCommand(fixture, "close", {
      type: "session.close",
      sessionId: session.sessionId,
    });

    assert.equal(status.status, "failed");
    assert.equal(close.ok, true);
  } finally {
    await fixture.close();
  }
});

function waitForMessage(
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

async function sendCommand(
  fixture: Fixture,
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

test("replaying session.create with the same requestId reuses one thread and one result", async () => {
  const fixture = await openFixture();
  try {
    let sessionStartedEvents = 0;
    fixture.socket.on("message", (data) => {
      const message = JSON.parse(data.toString()) as {
        kind?: string;
        event?: { type?: string };
      };
      if (message.kind === "event" && message.event?.type === "session.started")
        sessionStartedEvents += 1;
    });
    let release!: () => void;
    fixture.codex.threadStartGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const firstPromise = sendCommand(fixture, "same-request", {
      type: "session.create",
    });
    while (fixture.codex.threadStarts === 0)
      await new Promise<void>((resolve) => setImmediate(resolve));
    const secondPromise = sendCommand(fixture, "same-request", {
      type: "session.create",
    });
    release();
    const [first, second] = await Promise.all([firstPromise, secondPromise]);

    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(fixture.codex.threadStarts, 1);
    assert.equal(first.threadId, second.threadId);
    assert.equal(first.sessionId, second.sessionId);
    assert.equal(sessionStartedEvents, 1);
  } finally {
    await fixture.close();
  }
});

test("supports three sessions and replays persisted events by last sequence", async () => {
  const fixture = await openFixture();
  try {
    const created: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const result = await sendCommand(fixture, `multi-create-${index}`, {
        type: "session.create",
      });
      assert.equal(result.ok, true);
      assert.ok(result.sessionId);
      created.push(result.sessionId);
    }

    const listed = await sendCommand(fixture, "multi-list", {
      type: "session.list",
    });
    const sessions = (
      listed as ResultMessage & {
        sessions?: Array<{ id: string; workspace: string }>;
      }
    ).sessions;
    assert.equal(sessions?.length, 3);
    assert.deepEqual(
      sessions?.map((session) => session.workspace),
      [
        realpathSync(fixture.workspace),
        realpathSync(fixture.workspace),
        realpathSync(fixture.workspace),
      ],
    );

    const replayed = await sendCommand(fixture, "multi-replay", {
      type: "session.replay",
      sessionId: created[0]!,
      lastSeq: 0,
    });
    const events = (
      replayed as ResultMessage & {
        events?: Array<{ sessionId: string; type: string; seq: number }>;
        replayComplete?: boolean;
      }
    ).events;
    assert.equal(
      events?.some((event) => event.type === "session.started"),
      true,
    );
    assert.equal(
      events?.every((event) => event.sessionId === created[0]),
      true,
    );
    assert.equal(replayed.replayComplete, true);

    for (const [index, sessionId] of created.entries()) {
      const closed = await sendCommand(fixture, `multi-close-${index}`, {
        type: "session.close",
        sessionId,
      });
      assert.equal(closed.ok, true);
    }
  } finally {
    await fixture.close();
  }
});

test("cold restart restores redacted transcript history as read-only", async () => {
  const fixture = await openFixture();
  let restartedRunner:
    Awaited<ReturnType<typeof startRunnerServer>> | undefined;
  let restartedSocket: WebSocket | undefined;
  let firstRunnerStopped = false;
  try {
    const created = await sendCommand(fixture, "history-create", {
      type: "session.create",
    });
    if (!created.sessionId) throw new Error("missing session id");
    const turn = await sendCommand(fixture, "history-send", {
      type: "turn.send",
      sessionId: created.sessionId,
      messageId: "message-history-1",
      text: "Check API_KEY=supersecret and summarize this project",
    });
    if (!turn.turnId) throw new Error("missing turn id");
    for (const delta of [
      "The project is ready. API_",
      "KEY = ",
      "private-delta-value",
    ])
      fixture.codex.emitNotification("item/agentMessage/delta", {
        threadId: created.threadId,
        turnId: turn.turnId,
        itemId: "item-history-1",
        delta,
      });
    fixture.codex.emitNotification("turn/completed", {
      threadId: created.threadId,
      turnId: turn.turnId,
      status: "completed",
    });

    fixture.socket.close();
    await fixture.stopRunner();
    firstRunnerStopped = true;
    const restartInstance = createDevInstance({
      projectRoot: fixture.projectRoot,
      workspace: fixture.workspace,
      coraxVersion: "0.1.0",
      instanceId: "dev-server-restart-test",
    });
    const restartedCodex = new FakeCodex();
    restartedRunner = await startRunnerServer({
      instance: restartInstance,
      workspace: fixture.workspace,
      requestedPort: 0,
      codex: restartedCodex,
    });
    restartedSocket = new WebSocket(
      `ws://127.0.0.1:${restartedRunner.port}/ws`,
      ["corax.v1", `corax.auth.${restartedRunner.token}`],
      { headers: { origin: "http://127.0.0.1:4173" } },
    );
    const readyPromise = waitForMessage(
      restartedSocket,
      (message) => message.kind === "ready",
    );
    await new Promise<void>((resolve, reject) => {
      restartedSocket?.once("open", resolve);
      restartedSocket?.once("error", reject);
    });
    await readyPromise;
    const restartedFixture: Fixture = {
      ...fixture,
      codex: restartedCodex,
      socket: restartedSocket,
      host: restartedRunner.host,
      port: restartedRunner.port,
      token: restartedRunner.token,
      instanceDir: restartInstance.manifest.instanceDir,
      stopRunner: restartedRunner.close,
      close: async () => {
        restartedSocket?.close();
        await restartedRunner?.close();
      },
    };
    restartedCodex.threadMatches = false;
    for (const type of ["session.open", "session.replay"] as const) {
      const rejected = await sendCommand(
        restartedFixture,
        `wrong-workspace-${type}`,
        type === "session.replay"
          ? { type, sessionId: created.sessionId!, lastSeq: 0 }
          : { type, sessionId: created.sessionId! },
      );
      assert.equal(rejected.error?.code, "session_scope_mismatch");
    }
    restartedCodex.threadMatches = true;
    const opened = await sendCommand(restartedFixture, "history-open", {
      type: "session.open",
      sessionId: created.sessionId,
    });
    assert.equal(opened.ok, true);
    assert.equal(
      (opened as ResultMessage & { readOnly?: boolean }).readOnly,
      true,
    );
    const replay = await sendCommand(restartedFixture, "history-replay", {
      type: "session.replay",
      sessionId: created.sessionId,
      lastSeq: 0,
    });
    const events = (replay as ResultMessage & { events?: CoraxEvent[] }).events;
    const userMessage = events?.find(
      (event) => event.type === "message.created",
    );
    assert.equal(
      userMessage?.payload.text,
      "Check API_KEY=[REDACTED] and summarize this project",
    );
    assert.equal(
      events
        ?.filter((event) => event.type === "message.delta")
        .map((event) => event.payload.delta)
        .join(""),
      "The project is ready. API_KEY = [REDACTED]",
    );
    assert.doesNotMatch(JSON.stringify(events), /private-delta-value/);
    const turnRejected = await sendCommand(
      restartedFixture,
      "history-read-only-send",
      {
        type: "turn.send",
        sessionId: created.sessionId,
        text: "do not run",
      },
    );
    assert.equal(turnRejected.error?.code, "session_not_found");
    assert.equal(restartedCodex.turnStarts, 0);
  } finally {
    restartedSocket?.close();
    await restartedRunner?.close();
    if (!firstRunnerStopped) await fixture.stopRunner();
    rmSync(fixture.projectRoot, { recursive: true, force: true });
  }
});

test("reusing a requestId for a different command is rejected without executing it", async () => {
  const fixture = await openFixture();
  try {
    const created = await sendCommand(fixture, "same-request", {
      type: "session.create",
    });
    assert.ok(created.sessionId);
    const conflict = await sendCommand(fixture, "same-request", {
      type: "turn.send",
      sessionId: created.sessionId,
      text: "must not run",
    });

    assert.equal(conflict.ok, false);
    assert.equal(conflict.error?.code, "request_id_conflict");
    assert.equal(fixture.codex.threadStarts, 1);
    assert.equal(fixture.codex.turnStarts, 0);
  } finally {
    await fixture.close();
  }
});

test("replaying turn.send returns the original turn without starting it twice", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(session.sessionId);
    const first = await sendCommand(fixture, "same-turn-request", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "one turn",
    });
    const retry = await sendCommand(fixture, "same-turn-request", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "one turn",
    });

    assert.equal(first.ok, true);
    assert.equal(retry.ok, true);
    assert.equal(first.turnId, retry.turnId);
    assert.equal(fixture.codex.turnStarts, 1);
  } finally {
    await fixture.close();
  }
});

test("model selection is validated, forwarded, and included in request replay identity", async () => {
  const fixture = await openFixture();
  try {
    fixture.codex.models = [
      {
        id: "gpt-test",
        name: "GPT test",
        efforts: ["medium", "high"],
        defaultEffort: "medium",
        isDefault: true,
      },
    ];
    const session = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(session.sessionId);
    const catalog = await sendCommand(fixture, "catalog", {
      type: "models.list",
    });
    assert.equal(catalog.ok, true);
    const selected = await sendCommand(fixture, "selected-turn", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "use selected model",
      selection: { id: "gpt-test", effort: "high" },
    });
    assert.equal(selected.ok, true);
    assert.deepEqual(fixture.codex.selections, [
      { id: "gpt-test", effort: "high" },
    ]);
    const conflict = await sendCommand(fixture, "selected-turn", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "use selected model",
      selection: { id: "gpt-test", effort: "medium" },
    });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.error?.code, "request_id_conflict");
  } finally {
    await fixture.close();
  }
});

test("stale terminal notification does not clear the current turn", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(session.sessionId);
    const firstTurn = await sendCommand(fixture, "turn-one", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "first",
    });
    fixture.codex.emitNotification("turn/completed", {
      threadId: session.threadId,
      turnId: firstTurn.turnId,
      status: "completed",
    });
    const secondTurn = await sendCommand(fixture, "turn-two", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "second",
    });
    assert.equal(secondTurn.turnId, "turn-2");

    fixture.codex.emitNotification("turn/completed", {
      threadId: session.threadId,
      turnId: firstTurn.turnId,
      status: "completed",
    });
    const status = await sendCommand(fixture, "status", {
      type: "session.status",
      sessionId: session.sessionId,
    });

    assert.equal(status.ok, true);
    assert.equal(status.status, "running");
    assert.equal(fixture.codex.turnStarts, 2);
  } finally {
    await fixture.close();
  }
});

test("a lost turn/start response reconciles from turn/started and keeps the turn active", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(session.sessionId);
    const observedOrder: string[] = [];
    fixture.socket.on("message", (data) => {
      const message = JSON.parse(data.toString()) as {
        kind?: string;
        requestId?: string;
        event?: { type?: string };
      };
      if (message.kind === "event" && message.event?.type === "turn.started")
        observedOrder.push("turn.started");
      if (message.kind === "result" && message.requestId === "turn-uncertain")
        observedOrder.push("command.result");
    });
    fixture.codex.failStartTurn = "after_accept";

    const failed = await sendCommand(fixture, "turn-uncertain", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "start",
    });
    const status = await sendCommand(fixture, "status", {
      type: "session.status",
      sessionId: session.sessionId,
    });

    assert.equal(failed.ok, true);
    assert.equal(failed.turnId, "turn-1");
    assert.deepEqual(observedOrder, ["turn.started", "command.result"]);
    assert.equal(status.ok, true);
    assert.equal(status.status, "running");
    assert.equal(fixture.codex.turnStarts, 1);
    const retry = await sendCommand(fixture, "new-turn", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "must not duplicate",
    });
    assert.equal(retry.ok, false);
    assert.equal(retry.error?.code, "turn_active");
    assert.equal(fixture.codex.turnStarts, 1);
  } finally {
    await fixture.close();
  }
});

test("an unconfirmed turn/start remains blocked instead of resetting to idle", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(session.sessionId);
    fixture.codex.failStartTurn = "before_accept";

    const uncertain = await sendCommand(fixture, "turn-uncertain", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "start",
    });
    const status = await sendCommand(fixture, "status", {
      type: "session.status",
      sessionId: session.sessionId,
    });
    const retry = await sendCommand(fixture, "retry", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "do not replay",
    });
    const close = await sendCommand(fixture, "close", {
      type: "session.close",
      sessionId: session.sessionId,
    });

    assert.equal(uncertain.ok, false);
    assert.equal(uncertain.error?.code, "turn_start_uncertain");
    assert.equal(status.status, "start_unknown");
    assert.equal(retry.error?.code, "turn_state_unknown");
    assert.equal(close.error?.code, "turn_state_unknown");
    assert.equal(fixture.codex.turnStarts, 1);
  } finally {
    await fixture.close();
  }
});

test("a definitive Codex RPC rejection restores idle and permits a new attempt", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(session.sessionId);
    fixture.codex.failStartTurn = "rpc_reject";

    const rejected = await sendCommand(fixture, "turn-rejected", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "first attempt",
    });
    const status = await sendCommand(fixture, "status", {
      type: "session.status",
      sessionId: session.sessionId,
    });
    fixture.codex.failStartTurn = undefined;
    const retry = await sendCommand(fixture, "turn-retry", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "second attempt",
    });

    assert.equal(rejected.error?.code, "turn_rejected");
    assert.equal(status.status, "idle");
    assert.equal(retry.ok, true);
    assert.equal(fixture.codex.turnStarts, 2);
  } finally {
    await fixture.close();
  }
});

test("session close is serialized behind a turn start and cannot orphan an active turn", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(session.sessionId);
    let release!: () => void;
    fixture.codex.turnStartGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const turnPromise = sendCommand(fixture, "turn", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "start",
    });
    while (fixture.codex.turnStarts === 0)
      await new Promise<void>((resolve) => setImmediate(resolve));
    const closePromise = sendCommand(fixture, "close", {
      type: "session.close",
      sessionId: session.sessionId,
    });
    release();
    const [turn, close] = await Promise.all([turnPromise, closePromise]);

    assert.equal(turn.ok, true);
    assert.equal(close.ok, false);
    assert.equal(close.error?.code, "turn_active");
    assert.equal(fixture.codex.turnStarts, 1);
  } finally {
    await fixture.close();
  }
});

test("failed turn/interrupt restores the still-active turn to running", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(session.sessionId);
    const turn = await sendCommand(fixture, "turn", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "start",
    });
    fixture.codex.failInterrupt = true;

    const interrupted = await sendCommand(fixture, "interrupt", {
      type: "turn.interrupt",
      sessionId: session.sessionId,
    });
    const status = await sendCommand(fixture, "status", {
      type: "session.status",
      sessionId: session.sessionId,
    });

    assert.equal(turn.turnId, "turn-1");
    assert.equal(interrupted.ok, false);
    assert.equal(interrupted.error?.code, "interrupt_failed");
    assert.equal(status.ok, true);
    assert.equal(status.status, "running");
  } finally {
    await fixture.close();
  }
});

test("wire errors are versioned, correlated where possible, and never dispatch", async () => {
  const fixture = await openFixture();
  try {
    for (const [raw, code] of [
      ["{bad", "invalid_json"],
      [
        JSON.stringify({
          version: 2,
          requestId: "wrong",
          command: { type: "session.create" },
        }),
        "unsupported_protocol_version",
      ],
      [
        JSON.stringify({
          requestId: "missing",
          command: { type: "session.create" },
        }),
        "invalid_command_envelope",
      ],
      [
        JSON.stringify({
          version: 1,
          requestId: "large",
          command: {
            type: "turn.send",
            sessionId: "s",
            text: "界".repeat(22000),
          },
        }),
        "invalid_command_envelope",
      ],
    ]) {
      const received = waitForMessage(
        fixture.socket,
        (value) => value.kind === "result" || value.kind === "error",
      );
      fixture.socket.send(raw);
      const message = await received;
      assert.equal(message.version, 1);
      assert.equal(message.kind, raw === "{bad" ? "error" : "result");
      if (message.kind === "result")
        assert.equal(message.requestId, JSON.parse(raw).requestId);
      assert.equal((message.error as { code: string }).code, code);
    }
    assert.equal(fixture.codex.threadStarts, 0);
    assert.equal(fixture.codex.turnStarts, 0);
    const closed = new Promise<number>((resolve) =>
      fixture.socket.once("close", resolve),
    );
    fixture.socket.send("x".repeat(128 * 1024 + 1));
    assert.equal(await closed, 1009);
  } finally {
    await fixture.close();
  }
});

test("turn start, repeated stop and terminal events keep their wire order", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "session", {
      type: "session.create",
    });
    if (!session.sessionId) throw new Error("missing session id");
    const events: string[] = [];
    fixture.socket.on("message", (data) => {
      const frame = JSON.parse(data.toString());
      if (frame.kind === "event") events.push(frame.event.type);
    });
    const turn = await sendCommand(fixture, "start", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "start",
    });
    const ids = { threadId: session.threadId, turnId: turn.turnId };
    fixture.codex.emitNotification("turn/started", ids);
    for (const id of ["stop", "stop-again"])
      await sendCommand(fixture, id, {
        type: "turn.interrupt",
        sessionId: session.sessionId,
      });
    assert.deepEqual(events, [
      "message.created",
      "turn.starting",
      "turn.started",
      "turn.interrupt_requested",
    ]);
    assert.equal(fixture.codex.interruptCalls, 1);
    fixture.codex.emitNotification("turn/completed", {
      ...ids,
      status: "interrupted",
    });
    fixture.codex.emitNotification("item/agentMessage/delta", {
      ...ids,
      delta: "late",
    });
    const status = await sendCommand(fixture, "state", {
      type: "session.status",
      sessionId: session.sessionId,
    });
    assert.equal(status.status, "interrupted");
    assert.deepEqual(events, [
      "message.created",
      "turn.starting",
      "turn.started",
      "turn.interrupt_requested",
      "turn.interrupted",
    ]);
  } finally {
    await fixture.close();
  }
});

test("authentication terminal and crashed health expose only stable diagnostics", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "session", {
      type: "session.create",
    });
    if (!session.sessionId) throw new Error("missing session id");
    const turn = await sendCommand(fixture, "start", {
      type: "turn.send",
      sessionId: session.sessionId,
      text: "start",
    });
    const terminal = waitForMessage(
      fixture.socket,
      (frame) => (frame.event as { type?: string })?.type === "turn.failed",
    );
    fixture.codex.emitNotification("turn/completed", {
      threadId: session.threadId,
      turn: {
        id: turn.turnId,
        status: "failed",
        error: { message: "401 Unauthorized: fixture-private-detail" },
      },
    });
    const result = JSON.stringify(await terminal);
    assert.match(result, /codex_auth_required/);
    assert.doesNotMatch(result, /fixture-private-detail/);
    fixture.codex.emit("exit", { code: 23, signal: null });
    const health = await fetch(`http://127.0.0.1:${fixture.port}/health`);
    assert.equal(health.status, 503);
    assert.equal(
      ((await health.json()) as { state: string }).state,
      "codex_exited",
    );
  } finally {
    await fixture.close();
  }
});
