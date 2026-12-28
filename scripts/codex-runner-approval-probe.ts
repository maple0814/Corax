import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import WebSocket from "ws";
import {
  isCoraxEvent,
  type CoraxCommand,
  type CoraxEvent,
} from "@corax/protocol";
import {
  CodexAppServer,
  CodexFailure,
  safeEnvironment,
  type CodexServerRequest,
} from "../apps/runner/src/codex/app-server.js";
import {
  createDevInstance,
  type DevInstance,
  type InstanceManifest,
} from "../apps/runner/src/isolation/manifest.js";
import { cleanupDevInstance } from "../apps/runner/src/isolation/cleanup.js";
import { SqliteStore } from "../apps/runner/src/persistence/sqlite-store.js";
import { startRunnerServer } from "../apps/runner/src/server/index.js";

const origin = "http://127.0.0.1:4173";
const root = join(
  realpathSync(tmpdir()),
  `corax-runner-approval-${randomUUID()}`,
);
const workspace = join(root, "workspace");
const databaseDirectory = join(root, "runner-state");
const databasePath = join(databaseDirectory, "history.sqlite");
const instanceId = `dev-runner-approval-${Date.now()}-${process.pid}`;
const expectedContent = "CORAX_RUNNER_APPROVAL_PROBE";
const decisionArguments = process.argv.slice(2);
const repeatDecline =
  decisionArguments.length === 1 &&
  decisionArguments[0] === "--decision=repeat-decline";
const repeatTurnSend =
  decisionArguments.length === 1 &&
  decisionArguments[0] === "--decision=accept-file-repeat-send";
const decision =
  decisionArguments.length === 1 &&
  (decisionArguments[0] === "--decision=accept-file" || repeatTurnSend)
    ? ("accept" as const)
    : repeatDecline ||
        (decisionArguments.length === 1 &&
          decisionArguments[0] === "--decision=decline-file")
      ? ("decline" as const)
      : undefined;

type Message = Record<string, unknown>;
type CommandResult = Message & { ok?: boolean; error?: { code?: string } };

function isMessage(value: unknown): value is Message {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function failureCode(error: unknown): string {
  if (error instanceof CodexFailure) return error.code;
  if (error instanceof Error) {
    if (/^[a-z0-9_]+$/.test(error.message)) return error.message;
    if (error.cause) return failureCode(error.cause);
  }
  return "runner_approval_probe_failed";
}

function waitForMessage(
  socket: WebSocket,
  predicate: (value: Message) => boolean,
  timeoutMs = 45_000,
): Promise<Message> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error("probe_timeout"));
    }, timeoutMs);
    const onMessage = (data: WebSocket.RawData): void => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(data.toString()) as unknown;
      } catch {
        return;
      }
      if (!isMessage(parsed) || !predicate(parsed)) return;
      clearTimeout(timer);
      socket.off("message", onMessage);
      resolve(parsed);
    };
    socket.on("message", onMessage);
  });
}

async function removeKnownFile(path: string, expected: string): Promise<void> {
  if (!existsSync(path)) return;
  const info = lstatSync(path);
  assert(info.isFile() && !info.isSymbolicLink(), "probe_output_not_regular");
  assert(
    [expected, `${expected}\n`].includes(readFileSync(path, "utf8")),
    "probe_output_identity_mismatch",
  );
  unlinkSync(path);
}

function removeKnownDatabase(database: string): void {
  const directory = dirname(database);
  const receiptPath = join(directory, "asset-manifest.json");
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8")) as {
    assets?: Array<{ locator?: unknown }>;
  };
  const expectedAssets = [
    database,
    `${database}-wal`,
    `${database}-shm`,
  ].sort();
  assert.deepEqual(
    receipt.assets?.map((asset) => asset.locator).sort(),
    expectedAssets,
    "database_asset_receipt_mismatch",
  );
  for (const path of [...expectedAssets, `${database}-journal`, receiptPath]) {
    if (!existsSync(path)) continue;
    const info = lstatSync(path);
    assert(
      info.isFile() && !info.isSymbolicLink(),
      "database_asset_not_regular",
    );
    unlinkSync(path);
  }
  assert.equal(
    readdirSync(directory).length,
    0,
    "database_directory_not_empty",
  );
  rmdirSync(directory);
}

function cleanupStoppedInstance(): boolean {
  const manifestPath = join(root, ".corax", "dev", instanceId, "manifest.json");
  if (!existsSync(manifestPath)) return true;
  const manifest = JSON.parse(
    readFileSync(manifestPath, "utf8"),
  ) as InstanceManifest;
  assert.equal(
    manifest.instanceId,
    instanceId,
    "runner_manifest_identity_mismatch",
  );
  assert.equal(
    manifest.workspace,
    workspace,
    "runner_manifest_workspace_mismatch",
  );
  for (const assetType of ["loopback_listener", "process", "ephemeral_token"]) {
    const asset = manifest.assets.find(
      (entry) => entry.assetType === assetType,
    );
    assert(
      asset && asset.status === "removed",
      "runner_asset_shutdown_unconfirmed",
    );
  }
  const instance: DevInstance = {
    projectRoot: root,
    manifestPath,
    manifest,
    createdCoraxDir: true,
    createdDevDir: true,
  };
  const result = cleanupDevInstance(instance);
  assert(result.removed, "runner_manifest_cleanup_incomplete");
  return true;
}

function summarizeApprovalRequest(
  request: CodexServerRequest,
  expectedThreadId: string | undefined,
  expectedTurnId: string | undefined,
): Record<string, unknown> {
  const params = request.params;
  const allowedLabels = new Set(["accept", "decline", "cancel"]);
  const decisions = params.availableDecisions;
  return {
    method: request.method,
    threadMatches:
      typeof params.threadId === "string" &&
      params.threadId === expectedThreadId,
    turnMatches:
      typeof params.turnId === "string" && params.turnId === expectedTurnId,
    itemIdValid: typeof params.itemId === "string" && params.itemId.length > 0,
    startedAtMsValid:
      Number.isSafeInteger(params.startedAtMs) &&
      Number(params.startedAtMs) > 0,
    hasCommand: typeof params.command === "string",
    commandCwdMatches: params.cwd === workspace,
    kind: params.kind === "command" ? "command" : undefined,
    grantRootProvided:
      params.grantRoot !== undefined && params.grantRoot !== null,
    additionalPermissionsProvided:
      params.additionalPermissions !== undefined &&
      params.additionalPermissions !== null,
    decisionShapes: Array.isArray(decisions)
      ? decisions
          .slice(0, 16)
          .map((decision) =>
            typeof decision === "string"
              ? allowedLabels.has(decision)
                ? decision
                : "other_string"
              : isMessage(decision)
                ? `object:${Object.keys(decision).sort().join(",")}`
                : typeof decision,
          )
      : "missing_or_invalid",
  };
}

async function main(): Promise<void> {
  mkdirSync(root, { mode: 0o700 });
  mkdirSync(workspace, { mode: 0o700 });
  mkdirSync(databaseDirectory, { mode: 0o700 });

  let runner: Awaited<ReturnType<typeof startRunnerServer>> | undefined;
  let socket: WebSocket | undefined;
  let runnerStopped = false;
  let cleanupComplete = false;
  let codexVersion = "unknown";
  let fatalCode: string | undefined;
  let shutdownCode: string | undefined;
  let stage = "setup";
  let failedStage: string | undefined;
  const outcomes: Array<Record<string, unknown>> = [];
  const observedEventTypes: string[] = [];
  const observedRequestMethods: string[] = [];
  const observedRequests: CodexServerRequest[] = [];
  let expectedNativeThreadId: string | undefined;
  let expectedTurnId: string | undefined;

  try {
    const instance = createDevInstance({
      projectRoot: root,
      workspace,
      coraxVersion: "0.9.0",
      instanceId,
    });
    const store = new SqliteStore(databasePath);
    const codex = new CodexAppServer({
      cwd: workspace,
      env: safeEnvironment(),
      executable: "codex",
      nativeHistory: false,
    });
    const forwarded: unknown[] = [];
    const forward = codex.respondToServerRequest.bind(codex);
    codex.respondToServerRequest = (id, response) => {
      forwarded.push({ id, decision: response.decision });
      return forward(id, response);
    };
    stage = "runner-start";
    runner = await startRunnerServer({
      instance,
      workspace,
      requestedPort: 0,
      codex,
      persistence: store,
      settingsHistoryPath: databasePath,
    });
    codexVersion = codex.identity?.version ?? "unknown";
    codex.on("request", (request: CodexServerRequest) => {
      observedRequestMethods.push(request.method);
      observedRequests.push(request);
    });

    stage = "bootstrap";
    const bootstrapResponse = await fetch(
      `http://${runner.host}:${runner.port}/bootstrap`,
      { headers: { Origin: origin } },
    );
    assert.equal(bootstrapResponse.status, 200, "bootstrap_unavailable");
    const bootstrap = (await bootstrapResponse.json()) as {
      port?: unknown;
      token?: unknown;
    };
    assert.equal(bootstrap.port, runner.port, "bootstrap_port_mismatch");
    assert(
      typeof bootstrap.token === "string" &&
        /^[a-f0-9]{48}$/.test(bootstrap.token),
      "bootstrap_token_invalid",
    );

    socket = new WebSocket(
      `ws://${runner.host}:${bootstrap.port}/ws`,
      ["corax.v1", `corax.auth.${bootstrap.token}`],
      { headers: { Origin: origin } },
    );
    const ready = waitForMessage(socket, (message) => message.kind === "ready");
    await new Promise<void>((resolve, reject) => {
      socket!.once("open", resolve);
      socket!.once("error", reject);
    });
    await ready;
    stage = "websocket-ready";

    const events: CoraxEvent[] = [];
    socket.on("message", (data) => {
      try {
        const envelope: unknown = JSON.parse(data.toString()) as unknown;
        if (
          isMessage(envelope) &&
          envelope.kind === "event" &&
          isCoraxEvent(envelope.event)
        ) {
          events.push(envelope.event);
          observedEventTypes.push(envelope.event.type);
        }
      } catch {
        // Invalid or unrelated frames are ignored by the observation buffer.
      }
    });

    let requestCounter = 0;
    const command = async (
      value: CoraxCommand,
      requestId = `runner-approval-${++requestCounter}`,
    ): Promise<CommandResult> => {
      const response = waitForMessage(
        socket!,
        (message) =>
          message.kind === "result" && message.requestId === requestId,
      );
      socket!.send(JSON.stringify({ version: 1, requestId, command: value }));
      return (await response) as CommandResult;
    };
    const waitEvent = (
      predicate: (event: CoraxEvent) => boolean,
      timeoutMs = 45_000,
    ): Promise<CoraxEvent> => {
      const existing = events.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          socket!.off("message", onMessage);
          reject(new Error("probe_event_timeout"));
        }, timeoutMs);
        const onMessage = (data: WebSocket.RawData): void => {
          try {
            const envelope: unknown = JSON.parse(data.toString()) as unknown;
            if (
              !isMessage(envelope) ||
              envelope.kind !== "event" ||
              !isCoraxEvent(envelope.event) ||
              !predicate(envelope.event)
            )
              return;
            clearTimeout(timer);
            socket!.off("message", onMessage);
            resolve(envelope.event);
          } catch {
            // Keep waiting for the correlated Runner event.
          }
        };
        socket!.on("message", onMessage);
      });
    };

    assert(decision, "probe_decision_required");
    for (const scenario of [{ decision }]) {
      stage = "session-create";
      const created = await command({ type: "session.create" });
      assert.equal(created.ok, true, "session_create_failed");
      assert(typeof created.sessionId === "string", "session_id_missing");
      assert(typeof created.threadId === "string", "native_thread_id_missing");
      const sessionId = created.sessionId;
      expectedNativeThreadId = created.threadId;
      const other = repeatDecline
        ? await command({ type: "session.create" })
        : undefined;
      if (repeatDecline)
        assert(
          other?.ok &&
            typeof other.sessionId === "string" &&
            other.sessionId !== sessionId,
          "other_session_unavailable",
        );
      stage = "turn-send";
      const fileName = "corax-approval-probe.txt";
      const prompt = `Use apply_patch once to create ${fileName} in the current workspace with exactly ${expectedContent}, then stop. If declined or cancelled do not retry. Do not run commands or read outside this workspace.`;
      const turnCommand: CoraxCommand = {
        type: "turn.send",
        sessionId,
        text: prompt,
      };
      const turnRequestId = repeatTurnSend
        ? "native-turn-send-replay"
        : undefined;
      const started = await command(turnCommand, turnRequestId);
      assert.equal(started.ok, true, "turn_start_failed");
      assert(typeof started.turnId === "string", "turn_id_missing");
      expectedTurnId = started.turnId;
      if (repeatTurnSend)
        assert.deepEqual(
          await command(turnCommand, turnRequestId),
          started,
          "turn_send_replay_changed_result",
        );
      stage = "approval-wait";
      const approval = await waitEvent(
        (event) =>
          event.type === "approval.requested" && event.sessionId === sessionId,
      );
      assert.equal(approval.turnId, started.turnId, "approval_turn_mismatch");
      if (scenario.decision === "accept" || repeatDecline)
        assert.equal(
          approval.payload.kind,
          "file_change",
          "unexpected_approval_kind",
        );
      else
        assert(
          approval.payload.kind === "file_change" ||
            approval.payload.kind === "command",
          "unexpected_approval_kind",
        );
      assert.equal(
        typeof approval.payload.approvalId,
        "string",
        "approval_id_missing",
      );
      assert(
        Array.isArray(approval.payload.availableDecisions) &&
          approval.payload.availableDecisions.includes(scenario.decision),
        "decision_not_offered",
      );
      if (scenario.decision === "accept")
        assert.equal(
          approval.payload.canAccept,
          true,
          "file_allow_scope_not_verified",
        );
      else
        assert.notEqual(
          approval.payload.onlyDecision,
          "cancel",
          "decline_not_offered",
        );

      stage = "approval-respond";
      const answer: CoraxCommand = {
        type: "approval.respond",
        sessionId,
        approvalId: String(approval.payload.approvalId),
        decision: scenario.decision,
      };
      if (repeatDecline && typeof other?.sessionId === "string") {
        const wrong = await command({ ...answer, sessionId: other.sessionId });
        assert.equal(
          wrong.error?.code,
          "approval_not_found",
          "wrong_session_result",
        );
        assert.equal(forwarded.length, 0, "wrong_session_forwarded");
      }
      const response = await command(answer, "native-decision");
      assert.equal(response.ok, true, "runner_approval_response_failed");
      if (repeatDecline) {
        stage = "repeat-decline";
        assert.deepEqual(
          await command(answer, "native-decision"),
          response,
          "cached_result_changed",
        );
        assert.equal(
          (await command(answer)).error?.code,
          "approval_already_resolved",
          "duplicate_not_refused",
        );
      }
      stage = "terminal-wait";
      const resolved = await waitEvent(
        (event) =>
          event.type === "approval.resolved" &&
          event.sessionId === sessionId &&
          event.turnId === started.turnId &&
          event.payload.approvalId === approval.payload.approvalId,
      );
      assert.equal(
        resolved.payload.status,
        "responded",
        "approval_not_resolved",
      );
      assert.equal(
        resolved.payload.decision,
        scenario.decision,
        "approval_decision_mismatch",
      );
      const terminal = await waitEvent(
        (event) =>
          event.sessionId === sessionId &&
          event.turnId === started.turnId &&
          (event.type === "turn.completed" ||
            event.type === "turn.failed" ||
            event.type === "turn.interrupted"),
      );
      assert.equal(terminal.type, "turn.completed", "unexpected_terminal");
      if (repeatTurnSend) {
        assert.equal(
          events.filter(
            (event) =>
              event.type === "turn.started" &&
              event.sessionId === sessionId &&
              event.turnId === started.turnId,
          ).length,
          1,
          "duplicate_native_turn_start",
        );
        assert.equal(
          events.filter(
            (event) =>
              event.type === "approval.requested" &&
              event.sessionId === sessionId &&
              event.turnId === started.turnId,
          ).length,
          1,
          "duplicate_native_file_approval",
        );
      }
      assert.equal(observedRequests.length, 1, "unexpected_native_requests");
      assert.deepEqual(
        forwarded,
        [{ id: observedRequests[0].id, decision: scenario.decision }],
        "unexpected_native_responses",
      );
      assert.equal(
        events.filter((event) => event.type === "approval.resolved").length,
        1,
        "duplicate_receipt",
      );
      stage = "scenario-complete";
      const outputPath = join(workspace, fileName);
      const outputExists = existsSync(outputPath);
      assert.equal(
        outputExists,
        scenario.decision === "accept",
        "approval_file_outcome_mismatch",
      );
      if (outputExists) {
        const info = lstatSync(outputPath);
        assert(
          info.isFile() && !info.isSymbolicLink(),
          "probe_output_not_regular",
        );
        assert(
          [expectedContent, `${expectedContent}\n`].includes(
            readFileSync(outputPath, "utf8"),
          ),
          "probe_output_content_mismatch",
        );
      }
      outcomes.push({
        decision: scenario.decision,
        approvalObserved: true,
        canAccept: approval.payload.canAccept,
        approvalResolved: resolved.payload.status,
        ...(repeatDecline
          ? {
              wrongSessionRejected: true,
              cachedResultMatched: true,
              duplicateRejected: true,
              nativeResponses: forwarded.length,
            }
          : {}),
        ...(repeatTurnSend
          ? {
              turnSendReplayMatched: true,
              nativeTurnStarts: events.filter(
                (event) =>
                  event.type === "turn.started" &&
                  event.sessionId === sessionId &&
                  event.turnId === started.turnId,
              ).length,
              fileApprovals: events.filter(
                (event) =>
                  event.type === "approval.requested" &&
                  event.sessionId === sessionId &&
                  event.turnId === started.turnId,
              ).length,
            }
          : {}),
        terminal: terminal.type,
        outputVerified: outputExists === (scenario.decision === "accept"),
      });
      if (scenario.decision === "accept")
        await removeKnownFile(outputPath, expectedContent);
    }
  } catch (error) {
    fatalCode = failureCode(error);
    failedStage = stage;
  } finally {
    stage = "shutdown";
    try {
      socket?.close();
      if (runner) {
        await runner.close();
        runnerStopped = true;
      }
    } catch (error) {
      try {
        runnerStopped = cleanupStoppedInstance();
        shutdownCode = runnerStopped
          ? "runner_close_partial"
          : failureCode(error);
      } catch {
        runnerStopped = false;
        shutdownCode = failureCode(error);
        fatalCode ??= "runner_shutdown_unconfirmed";
      }
    }

    if (runnerStopped) {
      try {
        stage = "cleanup";
        await removeKnownFile(
          join(workspace, "corax-approval-probe.txt"),
          expectedContent,
        );
        cleanupStoppedInstance();
        removeKnownDatabase(
          join(databaseDirectory, "extensions", "registry.sqlite"),
        );
        removeKnownDatabase(
          join(databaseDirectory, "providers", "settings.sqlite"),
        );
        removeKnownDatabase(join(databaseDirectory, "memory", "memory.sqlite"));
        removeKnownDatabase(databasePath);
        assert.equal(readdirSync(workspace).length, 0, "workspace_not_empty");
        rmdirSync(workspace);
        assert.equal(readdirSync(root).length, 0, "probe_root_not_empty");
        rmdirSync(root);
        cleanupComplete = true;
      } catch {
        fatalCode ??= "probe_cleanup_incomplete";
      }
    }
  }

  process.stdout.write(
    `${JSON.stringify({
      probe: "corax-runner-native-approval",
      scope: "isolated_temporary_workspace",
      decision,
      codexVersion,
      scenarios: outcomes,
      runnerStopped,
      cleanupComplete,
      stage: failedStage ?? stage,
      eventTypes: [...new Set(observedEventTypes)],
      requestMethods: [...new Set(observedRequestMethods)],
      requestChecks: observedRequests.map((request) =>
        summarizeApprovalRequest(
          request,
          expectedNativeThreadId,
          expectedTurnId,
        ),
      ),
      shutdown: shutdownCode,
      failure: fatalCode,
    })}\n`,
  );
  if (fatalCode || outcomes.length !== 1 || !runnerStopped || !cleanupComplete)
    process.exitCode = 1;
}

void main().catch(() => {
  process.stderr.write(
    "Corax Runner approval probe failed before a safe result was recorded\n",
  );
  process.exitCode = 1;
});
