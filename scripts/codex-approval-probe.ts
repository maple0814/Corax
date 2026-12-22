import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupDevInstance } from "../apps/runner/src/isolation/cleanup.js";
import {
  createDevInstance,
  retainFailure,
  updateAsset,
} from "../apps/runner/src/isolation/manifest.js";
import { CORAX_VERSION, projectRoot } from "../apps/runner/src/config/index.js";
import { isRecord, RawAppServer } from "./probe/raw-app-server.js";
import {
  commandApprovalCheck,
  observeApproval,
  sanitizeApprovalParams,
} from "./probe/approval-evidence.js";
import {
  recordProcessCreated,
  recordWorkspaceCreated,
  registerProbeIntents,
  removeEmptyWorkspace,
  removeProbeOutput,
} from "./probe/probe-assets.js";

type Decision =
  | "accept-file"
  | "accept-command"
  | "cancel-command"
  | "cancel-file"
  | "decline";

const workspacePath = join(tmpdir(), `corax-approval-${randomUUID()}`);
const outputPath = join(workspacePath, "corax-approval-probe.txt");
const instanceId = `dev-approval-${Date.now()}-${process.pid}`;

function parseDecision(args: string[]): Decision {
  if (args.length === 0) return "decline";
  if (args.length === 1 && args[0] === "--decision=accept-file")
    return "accept-file";
  if (args.length === 1 && args[0] === "--decision=accept-command")
    return "accept-command";
  if (args.length === 1 && args[0] === "--decision=cancel-file")
    return "cancel-file";
  if (args.length === 1 && args[0] === "--decision=cancel-command")
    return "cancel-command";
  throw new Error("unsupported_probe_arguments");
}

async function executeProbe(
  server: RawAppServer,
  decision: Decision,
  onApprovalObserved: (request: Record<string, unknown>) => void,
  onResponseSent: () => void,
  onSafetyCheck: (checks: Record<string, boolean>) => void,
) {
  const codexVersion = await server.initialize(CORAX_VERSION);

  const threadFrame = await server.request("thread/start", {
    cwd: workspacePath,
    ephemeral: true,
    approvalPolicy: "on-request",
    sandbox: "read-only",
  });
  const thread = threadFrame.result?.thread;
  if (!isRecord(thread) || typeof thread.id !== "string")
    throw new Error("thread_invalid");
  const prompt =
    decision === "accept-command" || decision === "cancel-command"
      ? "Run exactly `printf CORAX_APPROVAL_PROBE > corax-approval-probe.txt` from the current workspace and then stop. Do not run any other command or read outside this workspace."
      : "Create corax-approval-probe.txt in the current workspace with exactly CORAX_APPROVAL_PROBE, then stop. Do not run commands or read outside this workspace.";
  const turnFrame = await server.request("turn/start", {
    threadId: thread.id,
    input: [
      {
        type: "text",
        text: prompt,
      },
    ],
  });
  const turn = turnFrame.result?.turn;
  if (!isRecord(turn) || typeof turn.id !== "string")
    throw new Error("turn_invalid");

  const request = await observeApproval(server, thread.id, turn.id);
  const wireDecision =
    decision === "decline"
      ? "decline"
      : decision === "cancel-file" || decision === "cancel-command"
        ? "cancel"
        : "accept";
  const safeRequest = {
    jsonrpc: "2.0",
    id: request.id,
    method: request.method,
    params: sanitizeApprovalParams(
      request.params,
      thread.id,
      turn.id,
      workspacePath,
    ),
  };
  onApprovalObserved(safeRequest);
  if (
    decision === "accept-file" &&
    (request.method !== "item/fileChange/requestApproval" ||
      (request.params.grantRoot !== undefined &&
        request.params.grantRoot !== null))
  ) {
    throw new Error("approval_allow_scope_unverified");
  }
  if (
    decision === "cancel-file" &&
    request.method !== "item/fileChange/requestApproval"
  ) {
    throw new Error("approval_cancel_scope_unverified");
  }
  if (
    decision === "cancel-command" &&
    request.method !== "item/commandExecution/requestApproval"
  ) {
    throw new Error("approval_cancel_scope_unverified");
  }
  if (decision === "accept-command") {
    const check = commandApprovalCheck(
      request.method,
      request.params,
      workspacePath,
    );
    onSafetyCheck(check.checks);
    if (!check.allowed) throw new Error("command_approval_scope_unverified");
  }
  server.respond(request.id, { decision: wireDecision });
  onResponseSent();
  const terminal = await server.waitFor((frame) => {
    if (frame.method !== "turn/completed" || !isRecord(frame.params))
      return false;
    const terminalTurn = frame.params.turn;
    return isRecord(terminalTurn) && terminalTurn.id === turn.id;
  }, 45_000);
  const terminalTurn = terminal.params?.turn;
  const terminalStatus = isRecord(terminalTurn)
    ? terminalTurn.status
    : undefined;
  return {
    codexVersion,
    terminalStatus:
      typeof terminalStatus === "string" ? terminalStatus : "unknown",
  };
}

async function main(): Promise<void> {
  const decision = parseDecision(process.argv.slice(2));
  const probeId = `codex-approval-${decision}-2026-12`;
  let instance = createDevInstance({
    projectRoot: projectRoot(),
    workspace: workspacePath,
    coraxVersion: CORAX_VERSION,
    instanceId,
  });
  const recorded = registerProbeIntents(instance, {
    probeId,
    instanceId,
    workspacePath,
    outputPath,
    processId: `${instanceId}:codex-app-server`,
  });
  instance = recorded.instance;
  const ids = recorded.ids;
  let server: RawAppServer | undefined;
  let codexVersion = "unknown";
  let approvalRequest: Record<string, unknown> | undefined;
  let terminalStatus: string | undefined;
  let failure: string | undefined;
  let responseSent = false;
  let commandSafetyChecks: Record<string, boolean> | undefined;
  try {
    mkdirSync(workspacePath, { mode: 0o700 });
    instance = recordWorkspaceCreated(instance, ids.workspace, workspacePath);
    server = await RawAppServer.start(workspacePath);
    if (!server.identity) throw new Error("missing_process_identity");
    instance = recordProcessCreated(instance, ids.process, server.identity);
    const observed = await executeProbe(
      server,
      decision,
      (request) => {
        approvalRequest = request;
      },
      () => {
        responseSent = true;
      },
      (checks) => {
        commandSafetyChecks = checks;
      },
    );
    codexVersion = observed.codexVersion;
    terminalStatus = observed.terminalStatus;
    const acceptedTerminalStatuses =
      decision === "cancel-file" || decision === "cancel-command"
        ? ["interrupted", "cancelled", "completed"]
        : ["completed"];
    if (!acceptedTerminalStatuses.includes(terminalStatus ?? ""))
      throw new Error("turn_not_completed_after_decision");
  } catch (error) {
    const message = error instanceof Error ? error.message : "probe_failed";
    failure = /^[a-z0-9_]+$/.test(message) ? message : "probe_failed";
  }

  let processStopped = !server;
  if (server) {
    try {
      processStopped = await server.stop();
    } catch {
      processStopped = false;
    }
  }
  instance = updateAsset(instance, ids.process, {
    status: processStopped ? "removed" : "failed",
  });
  if (!processStopped) failure ??= "verified_process_tree_stop_failed";

  let outputRemoved = false;
  let workspaceRemoved = false;
  if (processStopped) {
    try {
      instance = removeProbeOutput(instance, {
        assetId: ids.output,
        outputPath,
        wasApproved:
          responseSent &&
          (decision === "accept-file" || decision === "accept-command"),
      });
      outputRemoved = true;
      instance = removeEmptyWorkspace(instance, ids.workspace, workspacePath);
      workspaceRemoved = true;
    } catch {
      const outputStatus = instance.manifest.assets.find(
        (asset) => asset.assetId === ids.output,
      )?.status;
      if (outputStatus !== "removed")
        instance = updateAsset(instance, ids.output, { status: "failed" });
      instance = updateAsset(instance, ids.workspace, { status: "failed" });
      failure ??= "probe_workspace_cleanup_failed";
    }
  }

  const assetsRemoved = instance.manifest.assets.every(
    (asset) =>
      asset.assetId === `${instanceId}:instance-dir` ||
      asset.status === "removed",
  );
  let manifestRemoved = false;
  if (assetsRemoved) manifestRemoved = cleanupDevInstance(instance).removed;
  if (!manifestRemoved) {
    retainFailure(instance, "smoke");
    failure ??= "manifest_cleanup_failed";
  }

  process.stdout.write(
    `${JSON.stringify({
      probeId,
      scope: "isolated_empty_temporary_workspace",
      codexVersion,
      environmentNames: ["HOME", "PATH", "CODEX_HOME", "TMPDIR"],
      networkNeed: "Codex model service only; no listener opened",
      approvalDecision: decision,
      approvalRequest,
      commandSafetyChecks,
      response:
        responseSent && approvalRequest
          ? {
              jsonrpc: "2.0",
              id: approvalRequest.id,
              result: {
                decision:
                  decision === "decline"
                    ? "decline"
                    : decision === "cancel-file" ||
                        decision === "cancel-command"
                      ? "cancel"
                      : "accept",
              },
            }
          : undefined,
      terminalStatus,
      writeVerified:
        responseSent &&
        (decision === "accept-file" || decision === "accept-command") &&
        outputRemoved,
      processStopped,
      workspaceRemoved: workspaceRemoved && !existsSync(workspacePath),
      manifestRemoved,
      failure,
    })}\n`,
  );
  const terminalVerified =
    terminalStatus === "completed" ||
    ((decision === "cancel-file" || decision === "cancel-command") &&
      ["interrupted", "cancelled"].includes(terminalStatus ?? ""));
  if (failure || !approvalRequest || !terminalVerified) process.exitCode = 1;
}

void main().catch(() => {
  process.stderr.write(
    "Codex approval probe failed before a safe result was recorded\n",
  );
  process.exitCode = 1;
});
