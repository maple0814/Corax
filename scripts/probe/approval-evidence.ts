import { isRecord, RawAppServer } from "./raw-app-server.js";

export type ObservedApprovalRequest = {
  id: number | string;
  method: string;
  params: Record<string, unknown>;
};

const expectedProbeCommand =
  "printf CORAX_APPROVAL_PROBE > corax-approval-probe.txt";

function isExactProbeCommand(command: unknown): boolean {
  if (command === expectedProbeCommand) return true;
  if (typeof command !== "string" || command.length > 512) return false;
  const wrappers = ["sh", "bash", "zsh", "/bin/sh", "/bin/bash", "/bin/zsh"];
  return wrappers.some((shell) => {
    const quoted = shell.replaceAll("/", "\\/");
    const wrapper = new RegExp(
      `^${quoted} -lc (?:'${expectedProbeCommand.replaceAll(".", "\\.")}'|"${expectedProbeCommand.replaceAll(".", "\\.")}")$`,
    );
    return wrapper.test(command);
  });
}

export async function observeApproval(
  server: RawAppServer,
  threadId: string,
  turnId: string,
): Promise<ObservedApprovalRequest> {
  const frame = await server.waitFor(
    (candidate) =>
      typeof candidate.method === "string" &&
      candidate.method.endsWith("/requestApproval"),
    90_000,
  );
  const params = frame.params;
  const supportedMethod =
    frame.method === "item/fileChange/requestApproval" ||
    frame.method === "item/commandExecution/requestApproval";
  if (
    !params ||
    (typeof frame.id !== "number" && typeof frame.id !== "string") ||
    !supportedMethod ||
    params.threadId !== threadId ||
    params.turnId !== turnId ||
    typeof params.itemId !== "string" ||
    !params.itemId ||
    params.itemId.length > 128 ||
    !Number.isSafeInteger(params.startedAtMs)
  ) {
    throw new Error("approval_binding_unverified");
  }
  return {
    id: frame.id,
    method: frame.method!,
    params,
  };
}

export function commandApprovalCheck(
  method: string,
  params: Record<string, unknown>,
  workspacePath: string,
): {
  allowed: boolean;
  checks: Record<string, boolean>;
} {
  const decisions = params.availableDecisions;
  const environmentIsBounded =
    params.environmentId === undefined ||
    params.environmentId === null ||
    (typeof params.environmentId === "string" &&
      params.environmentId.length <= 128);
  const checks = {
    supportedMethod: method === "item/commandExecution/requestApproval",
    workspaceMatches: params.cwd === workspacePath,
    commandMatches: isExactProbeCommand(params.command),
    commandKind: params.kind === "command",
    environmentIdBounded: environmentIsBounded,
    noAdditionalPermissions:
      params.additionalPermissions === undefined ||
      params.additionalPermissions === null,
    acceptListed: Array.isArray(decisions) && decisions.includes("accept"),
  };
  return {
    allowed: Object.values(checks).every(Boolean),
    checks,
  };
}

export function sanitizeApprovalParams(
  params: Record<string, unknown>,
  threadId: string,
  turnId: string,
  workspacePath: string,
): Record<string, unknown> {
  const safe: Record<string, unknown> = {
    keys: Object.keys(params).sort(),
    threadId,
    turnId,
    itemId: params.itemId,
  };
  if (typeof params.startedAtMs === "number")
    safe.startedAtMs = params.startedAtMs;
  if (Object.hasOwn(params, "kind")) safe.kind = params.kind;
  if (Object.hasOwn(params, "networkApprovalContext")) {
    const context = params.networkApprovalContext;
    safe.networkApprovalContext = isRecord(context)
      ? { protocol: context.protocol, host: "<redacted>" }
      : context;
  }
  if (Object.hasOwn(params, "grantRoot"))
    safe.grantRoot =
      typeof params.grantRoot === "string"
        ? "<path-redacted>"
        : params.grantRoot;
  if (Object.hasOwn(params, "cwd"))
    safe.cwd =
      params.cwd === workspacePath
        ? "<isolated-probe-workspace>"
        : "<path-redacted>";
  if (Object.hasOwn(params, "cwd"))
    safe.cwdMatchesWorkspace = params.cwd === workspacePath;
  if (Object.hasOwn(params, "command"))
    safe.command =
      typeof params.command === "string" ? "<redacted>" : params.command;
  if (Object.hasOwn(params, "command"))
    safe.commandMatchesProbe = isExactProbeCommand(params.command);
  if (Object.hasOwn(params, "availableDecisions")) {
    safe.acceptDecisionAvailable =
      Array.isArray(params.availableDecisions) &&
      params.availableDecisions.includes("accept");
  }
  if (Object.hasOwn(params, "environmentId"))
    safe.environmentId =
      typeof params.environmentId === "string"
        ? "<redacted>"
        : params.environmentId;
  if (Object.hasOwn(params, "reason"))
    safe.reason =
      typeof params.reason === "string" ? "<text-redacted>" : params.reason;
  if (Array.isArray(params.availableDecisions)) {
    safe.availableDecisions = params.availableDecisions.map((decision) =>
      typeof decision === "string"
        ? decision
        : isRecord(decision)
          ? Object.keys(decision).sort()
          : "<invalid>",
    );
  }
  if (Array.isArray(params.commandActions)) {
    safe.commandActions = params.commandActions.map((action) =>
      isRecord(action)
        ? {
            type: action.type,
            keys: Object.keys(action).sort(),
            command:
              typeof action.command === "string" ? "<redacted>" : undefined,
          }
        : "<invalid>",
    );
  }
  for (const key of [
    "proposedExecpolicyAmendment",
    "proposedNetworkPolicyAmendments",
  ]) {
    if (Array.isArray(params[key])) safe[`${key}Count`] = params[key].length;
  }
  if (isRecord(params.additionalPermissions))
    safe.additionalPermissionsKeys = Object.keys(
      params.additionalPermissions,
    ).sort();
  if (typeof params.permissions === "object" && params.permissions !== null)
    safe.permissionsKeys = isRecord(params.permissions)
      ? Object.keys(params.permissions).sort()
      : [];
  return safe;
}
