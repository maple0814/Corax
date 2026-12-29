import { referencePrompt } from "../apps/runner/src/context/turn-input.js";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  CodexAppServer,
  safeEnvironment,
} from "../apps/runner/src/codex/app-server.js";
import { CORAX_VERSION } from "../apps/runner/src/config/index.js";
import { createDevInstance } from "../apps/runner/src/isolation/manifest.js";
import { startRunnerServer } from "../apps/runner/src/server/index.js";
import { connect, type Probe } from "./fixtures/delegation-runner.js";
import { coldModels } from "./fixtures/local-cold-contract.js";
import { nativeWriteProject } from "./fixtures/native-write-project.js";
import {
  observeNativeWrite,
  writePrompt,
} from "./fixtures/native-write-observer.js";
import {
  beginWrite,
  checkWriteReceipt,
  writeEvents,
  writeDatabase,
} from "./fixtures/native-write-receipt.js";
import {
  prefix,
  separator,
} from "../apps/runner/src/security/history-visibility.js";

async function main() {
  const [mode, negative] = process.argv.slice(2);
  assert(["--live", "--synthetic"].includes(mode));
  assert(!negative || (mode === "--synthetic" && negative === "--wrong-scope"));
  assert(process.argv.length <= 4);
  const isLive = mode === "--live";
  assert(!isLive || process.platform === "darwin");
  const project = nativeWriteProject(isLive);
  const observers: Array<ReturnType<typeof observeNativeWrite>> = [];
  let active: Awaited<ReturnType<typeof launch>> | undefined;
  let client: Probe | undefined, clientAsset: string | undefined;
  let hasFailed = true,
    stage = "startup";
  let stoppedGenerations = 0;
  async function closeClient() {
    if (!client) return;
    await client.close();
    project.clientRemoved(clientAsset!);
    client = undefined;
  }
  async function openClient() {
    assert(active);
    await closeClient();
    clientAsset = project.plan(
      `client-${randomUUID()}`,
      "websocket_client",
      `ws://127.0.0.1:${active.runner.port}/ws`,
    );
    client = connect(active.runner);
    project.clientCreated(clientAsset, active.runner.port);
    await client.ready();
    return client;
  }
  async function launch(generation: 0 | 1) {
    const codex = new CodexAppServer({
      cwd: project.workspace,
      nativeHistory: false,
      env: isLive
        ? safeEnvironment()
        : {
            ...(negative ? { CORAX_WRITE_NEGATIVE: "scope" } : {}),
          },
      ...(isLive ? {} : { executable: process.execPath }),
    });
    const observer = observeNativeWrite(codex, project.workspace, generation);
    observers.push(observer);
    const start = codex.startTurn;
    let hasSent = false;
    codex.startTurn = function (
      thread,
      text,
      selection,
      collaboration,
      references,
    ) {
      assert(generation === 0 && !hasSent && !collaboration);
      assert.equal(
        referencePrompt(text, references ?? {}),
        prefix +
          JSON.stringify({ workspace: "workspace" }) +
          separator +
          writePrompt,
      );
      assert.deepEqual(selection, { id: coldModels[0], effort: "medium" });
      hasSent = true;
      return start.call(
        codex,
        thread,
        text,
        selection,
        collaboration,
        references,
      );
    };
    const instance = createDevInstance({
      projectRoot: project.workspace,
      workspace: project.workspace,
      coraxVersion: CORAX_VERSION,
      instanceId: `dev-write-runner-${generation}`,
    });
    const runner = await startRunnerServer({
      instance,
      workspace: project.workspace,
      codex,
      requestedPort: 0,
      assetWriter: project.runnerWriter(generation),
    });
    return {
      runner,
      codex,
      observer,
      directory: instance.manifest.instanceDir,
    };
  }
  async function stop() {
    try {
      await closeClient();
    } finally {
      if (active) await active.runner.close();
    }
    if (!active) return;
    assert(!active.codex.isRunning && !existsSync(active.directory));
    active.observer.close();
    active = undefined;
    stoppedGenerations++;
  }
  try {
    active = await launch(0);
    assert.equal(active.codex.identity?.version, "0.177.4");
    assert(!active.codex.history);
    project.bindHistory();
    const first = await openClient();
    assert(
      (await first.command({ type: "models.list" })).models?.some(
        (m) => m.id === coldModels[0] && m.efforts.includes("medium"),
      ),
    );
    stage = "write";
    const saved = await beginWrite(first, coldModels[0]);
    await first.wait(() =>
      first.events.some((e) => e.type === "approval.requested"),
    );
    const approval = first.events.find((e) => e.type === "approval.requested")!;
    active.observer.approve(
      approval,
      saved,
      first.events.find((e) => e.type === "turn.started"),
    );
    stage = "pending-receipts";
    const pending = await openClient();
    await checkWriteReceipt(pending, saved);
    active.observer.check();
    assert(
      (
        await pending.command({
          type: "approval.respond",
          sessionId: saved.sessionId,
          approvalId: String(approval.payload.approvalId),
          decision: "accept",
        })
      ).ok,
    );
    await pending.wait(() =>
      pending.events.some((e) => e.type === "turn.completed"),
    );
    active.observer.verify();
    const snapshot = project.snapshot();
    stage = "completed-receipts";
    const completed = await openClient();
    await checkWriteReceipt(completed, saved);
    await completed.command(
      { ...saved.request, text: "do not dispatch" },
      "request_id_conflict",
    );
    saved.events = await writeEvents(completed, saved);
    const database = writeDatabase(project.history, saved);
    assert.deepEqual(project.snapshot(), snapshot);
    active.observer.verify();
    stage = "restart";
    await stop();
    active = await launch(1);
    assert.equal(active.codex.identity?.version, "0.177.4");
    assert(!active.codex.history);
    const reopened = await openClient();
    const open = await reopened.command({
      type: "session.open",
      historySource: "corax",
      sessionId: saved.sessionId,
    });
    assert(
      open.sessionId === saved.sessionId &&
        open.threadId === saved.threadId &&
        open.continuation === "local" &&
        open.readOnly === false,
    );
    stage = "reopened-receipts";
    await checkWriteReceipt(reopened, saved);
    await reopened.command(
      { ...saved.request, text: "do not dispatch" },
      "request_id_conflict",
    );
    const recovered = await writeEvents(reopened, saved);
    assert.deepEqual(writeDatabase(project.history, saved), database);
    assert.deepEqual(project.snapshot(), snapshot);
    active.observer.verify();
    await stop();
    project.finish(false);
    hasFailed = false;
    console.log(
      JSON.stringify({
        probe: "native-write-receipt",
        mode,
        project: project.id,
        result: "passed",
        eventsBefore: saved.events.length,
        eventsAfter: recovered.length,
        receiptChecks: 6,
        fileUnchanged: true,
        receiptTablesAndEventPrefixUnchanged: true,
        runnerStopped: true,
        native: observers.map((o) => o.snapshot()),
      }),
    );
  } finally {
    try {
      await stop();
    } finally {
      if (hasFailed) project.finish(true);
      if (hasFailed)
        console.error(
          JSON.stringify({
            probe: "native-write-receipt",
            mode,
            project: project.id,
            result: "failed",
            stage,
            runnerStopped: stoppedGenerations === observers.length,
            native: observers.map((o) => o.snapshot()),
          }),
        );
    }
  }
}
main().catch(() => {
  console.error(
    "Native write receipt probe was not verified. Evidence retained.",
  );
  process.exitCode = 1;
});
