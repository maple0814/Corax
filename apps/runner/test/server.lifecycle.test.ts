import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import WebSocket from "ws";
import {
  CodexRpcError,
  type CodexAppServerPort,
  type CodexNotification,
} from "../src/codex/app-server.js";
import { createDevInstance, updateAsset } from "../src/isolation/manifest.js";
import type { AssetManifestWriter } from "../src/server/runner-assets.js";
import { startRunnerServer } from "../src/server/index.js";

type Command = { type: string; sessionId?: string; text?: string };
type ResultMessage = {
  kind: "result";
  requestId: string;
  ok: boolean;
  sessionId?: string;
  threadId?: string;
  turnId?: string;
  status?: string;
  error?: { code: string };
};

class FakeCodex extends EventEmitter implements CodexAppServerPort {
  readonly identity = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    executable: "fake-codex",
    parentPid: process.pid,
  };
  readonly stderrText = "";
  threadStarts = 0;
  turnStarts = 0;
  interruptCalls = 0;
  stopCalls = 0;
  failStartTurn: "before_accept" | "after_accept" | "rpc_reject" | undefined;
  failInterrupt = false;
  threadStartGate: Promise<void> | undefined;
  turnStartGate: Promise<void> | undefined;
  failStart = false;
  stopResult = true;

  async start(): Promise<void> {
    if (this.failStart) throw new Error("fake app-server failed to start");
  }

  async startThread(): Promise<{ id: string; raw: Record<string, unknown> }> {
    this.threadStarts += 1;
    await this.threadStartGate;
    return { id: `thread-${this.threadStarts}`, raw: {} };
  }

  async startTurn(
    threadId: string,
  ): Promise<{ id: string; raw: Record<string, unknown> }> {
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

  async stop(): Promise<boolean> {
    this.stopCalls += 1;
    return this.stopResult;
  }

  emitNotification(method: string, params: Record<string, unknown>): void {
    this.emit("notification", { method, params } satisfies CodexNotification);
  }
}

type Fixture = {
  codex: FakeCodex;
  socket: WebSocket;
  projectRoot: string;
  instanceDir: string;
  stopRunner: () => Promise<void>;
  close: () => Promise<void>;
};

async function openFixture(): Promise<Fixture> {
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
  const runner = await startRunnerServer({
    instance,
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

test("normal Runner shutdown removes its listener/process manifest and instance directory", async () => {
  const fixture = await openFixture();
  await fixture.close();

  assert.equal(fixture.codex.stopCalls, 1);
  assert.equal(existsSync(fixture.instanceDir), false);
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
    fixture.codex.emit("exit", { code: 23, signal: null });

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
  fixture.socket.send(JSON.stringify({ requestId, command }));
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
