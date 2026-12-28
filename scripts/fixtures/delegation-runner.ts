import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import WebSocket from "ws";
import {
  CORAX_PROTOCOL_VERSION,
  isCoraxCommandResultEnvelope,
  isCoraxEvent,
  isRunnerReady,
  record,
  type CoraxCommand,
  type CoraxEvent,
  type CoraxCommandResultEnvelope,
} from "@corax/protocol";
import {
  CORAX_VERSION,
  projectRoot,
} from "../../apps/runner/src/config/index.js";
import { cleanupDevInstance } from "../../apps/runner/src/isolation/cleanup.js";
import {
  createDevInstance,
  registerAsset,
  retainFailure,
  updateAsset,
} from "../../apps/runner/src/isolation/manifest.js";
import {
  CodexAppServer,
  safeEnvironment,
} from "../../apps/runner/src/codex/app-server.js";
import {
  startRunnerServer,
  type RunnerServer,
} from "../../apps/runner/src/server/index.js";
import { ApprovedFiles } from "../../apps/runner/src/workspace/approved-files.js";
import {
  MatrixProjectFailure,
  planMatrixProject,
  retainMatrixProject,
} from "./matrix-project.js";
import { ProbeFailure, ProbeWait, probeReason } from "./probe-wait.js";

import {
  bindDelegationHistory,
  checkedDelegationHistory,
  delegationWorkspace,
  planDelegationAsset,
  type DelegationSnapshot,
} from "./delegation-history.js";

export function connect(runner: RunnerServer) {
  const ws = new WebSocket(
    `ws://127.0.0.1:${runner.port}/ws`,
    ["corax.v1", `corax.auth.${runner.token}`],
    {
      origin: "http://127.0.0.1:4173",
      handshakeTimeout: 3000,
      maxPayload: 2 * 1024 * 1024,
    },
  );
  const events: CoraxEvent[] = [];
  const results = new Map<string, CoraxCommandResultEnvelope>();
  let ready = false;
  const signal = new ProbeWait();
  const closed = new Promise<void>((resolve) =>
    ws.once("close", () => {
      signal.notify("socket_closed");
      resolve();
    }),
  );
  ws.on("error", () => {
    signal.notify("socket_error");
  });
  ws.on("message", (raw) => {
    try {
      const value: unknown = JSON.parse(raw.toString());
      if (isRunnerReady(value) && !ready) ready = true;
      else if (
        isCoraxCommandResultEnvelope(value) &&
        !results.has(value.requestId) &&
        results.size < 32
      )
        results.set(value.requestId, value);
      else if (
        record(value) &&
        value.kind === "event" &&
        isCoraxEvent(value.event) &&
        events.length < 2048
      )
        events.push(value.event);
      else return signal.notify("protocol");
      signal.notify();
    } catch {
      signal.notify("protocol");
    }
  });
  async function command(
    command: CoraxCommand,
    expectedError?: string,
    requestId: string = randomUUID(),
  ) {
    assert(!results.has(requestId));
    signal.checkTransport();
    if (ws.readyState !== WebSocket.OPEN)
      throw new ProbeFailure("socket_closed");
    ws.send(
      JSON.stringify({ version: CORAX_PROTOCOL_VERSION, requestId, command }),
    );
    await signal.until(() => results.has(requestId), 35000, "command");
    const result = results.get(requestId)!;
    if (expectedError) {
      if (result.ok || result.error?.code !== expectedError)
        throw new ProbeFailure("unexpected_result");
    } else if (!result.ok) throw new ProbeFailure("command_rejected");
    return result;
  }
  return {
    events,
    wait: (check: () => boolean, ms = 35000) =>
      signal.until(check, ms, "events"),
    command,
    ready: () => signal.until(() => ready, 6000, "ready"),
    close: async () => {
      ws.terminate();
      await closed;
    },
  };
}
export type Probe = ReturnType<typeof connect>;
export type Reconnect = (offline: () => Promise<void>) => Promise<Probe>;
export async function withDelegationRunner(
  run: (
    probe: Probe,
    codex: CodexAppServer,
    workspace: string,
    reconnect: Reconnect,
  ) => Promise<void>,
  experiment?:
    "temporary-analysis-tool" | "reviewed-marker" | DelegationSnapshot,
) {
  const root = projectRoot();
  const snapshot = typeof experiment === "object" ? experiment : undefined;
  const id = snapshot?.instanceId ?? `dev-delegation-${randomUUID()}`;
  const retained = experiment === "reviewed-marker";
  const workspace = retained
    ? join(root, ".corax", `${id}-project`)
    : delegationWorkspace(root, id);
  const options = { projectRoot: root, workspace, coraxVersion: CORAX_VERSION };
  let instance = createDevInstance({ ...options, instanceId: id });
  const folder = `${id}:workspace`;
  let socket = `${id}:client`;
  let identity: ReturnType<typeof lstatSync> | undefined,
    runner: RunnerServer | undefined,
    probe: Probe | undefined,
    runnerDir: string | undefined;
  const codex = new CodexAppServer({
    cwd: workspace,
    env: safeEnvironment(),
    ...(experiment === "temporary-analysis-tool"
      ? { temporaryAnalysisTool: true }
      : {}),
  });
  function plan(
    assetId: string,
    assetType: string,
    locator: string,
    cleanupPolicy: string,
  ) {
    instance = registerAsset(instance, {
      assetId,
      assetType,
      locator,
      cleanupPolicy,
      scope: "app",
      createdBy: `corax/${CORAX_VERSION}`,
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: assetId,
      dependencies: [`${id}:instance-dir`],
      userData: false,
      secretBearing: false,
      status: "planned",
    });
  }
  async function openClient(server: RunnerServer) {
    plan(
      socket,
      "websocket_client",
      `ws://127.0.0.1:${server.port}/ws`,
      "close_before_instance_cleanup",
    );
    probe = connect(server);
    await probe.ready();
    instance = updateAsset(instance, socket, {
      status: "created",
      expectedIdentity: { port: server.port, pid: process.pid },
    });
    return probe;
  }
  async function closeClient() {
    if (!probe) return;
    await probe.close();
    instance = updateAsset(instance, socket, { status: "removed" });
    probe = undefined;
  }
  const reconnect: Reconnect = async (offline) => {
    assert(runner && probe && socket === `${id}:client`);
    await closeClient();
    await offline();
    socket = `${id}:reconnected`;
    return openClient(runner);
  };
  let failed = false;
  let project: ApprovedFiles | undefined;
  try {
    if (retained) instance = planMatrixProject(instance);
    else instance = planDelegationAsset(instance, "workspace");
    mkdirSync(workspace, { mode: 0o700 });
    identity = lstatSync(workspace);
    assert(identity.isDirectory() && realpathSync(workspace) === workspace);
    if (retained) project = new ApprovedFiles(workspace);
    instance = updateAsset(instance, folder, {
      status: "created",
      expectedIdentity: { device: identity.dev, inode: identity.ino },
    });
    if (!retained) instance = planDelegationAsset(instance, "history");
    const managed = createDevInstance({
      ...options,
      instanceId: `dev-delegation-runner-${randomUUID()}`,
    });
    runnerDir = managed.manifest.instanceDir;
    runner = await startRunnerServer({
      instance: managed,
      workspace,
      requestedPort: 0,
      codex,
    });
    if (!retained) instance = bindDelegationHistory(instance);
    assert(codex.identity?.version === "0.177.4" && !codex.history);
    await run(await openClient(runner), codex, workspace, reconnect);
  } catch (error) {
    failed = true;
    console.error("probe stopped:", probeReason(error));
  }
  let cleanupFailed = false;
  {
    try {
      const events = probe?.events;
      try {
        await closeClient();
      } finally {
        await runner?.close();
      }
      assert(!codex.isRunning && (!runnerDir || !existsSync(runnerDir)));
      if (runner && runnerDir) console.log("runner shutdown: verified");
      if (identity) {
        const current = lstatSync(workspace);
        assert(
          current.isDirectory() &&
            identity.dev === current.dev &&
            identity.ino === current.ino &&
            realpathSync(workspace) === workspace,
        );
        if (retained) {
          assert(project && events);
          instance = retainMatrixProject(instance, project, events, failed);
          console.log("project: retained and verified");
        } else {
          checkedDelegationHistory(root, id, snapshot?.backupName);
          console.log("workspace history_retained", id);
        }
      }
      if (retained) {
        assert(cleanupDevInstance(instance).removed);
        console.log("cleanup: verified");
      } else if (failed) retainFailure(instance, "smoke");
    } catch (error) {
      retainFailure(instance, "smoke");
      if (error instanceof MatrixProjectFailure) {
        console.error("project retained:", error.reason);
        throw error;
      }
      console.error("cleanup: retained");
      cleanupFailed = true;
    }
  }
  if (cleanupFailed) throw new Error("probe_cleanup_failed");
  if (failed) throw new Error("probe_failed");
}
