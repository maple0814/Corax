import {
  isIdentifier,
  type ApprovalDecision,
  type ApprovalKind,
} from "@corax/protocol";
import type { CodexServerRequest } from "../../codex/app-server.js";
import { redactSensitiveText } from "../../security/redaction.js";

export type DecodedApprovalRequest = {
  rpcId: number | string;
  approvalId: string;
  method: string;
  kind: ApprovalKind;
  threadId: string;
  turnId: string;
  itemId: string;
  startedAtMs: number;
  command?: string;
  cwd?: string;
  target?: string;
  reason?: string;
  canAccept: boolean;
  expiresAt: number;
};

export type ApprovalDecodeResult =
  | { ok: true; value: DecodedApprovalRequest }
  | {
      ok: false;
      code:
        | "approval_unsupported_method"
        | "approval_invalid_id"
        | "approval_invalid_params"
        | "approval_binding_mismatch";
    };

const APPROVAL_TTL_MS = 5 * 60_000;
const MAX_COMMAND_LENGTH = 8_192;
const MAX_PATH_LENGTH = 4_096;
const MAX_REASON_LENGTH = 2_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedOptionalText(
  value: unknown,
  maxLength: number,
): string | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length > maxLength) return null;
  return value;
}

function oneTimeAcceptIsAvailable(params: Record<string, unknown>): boolean {
  const available = params.availableDecisions;
  return (
    available === undefined ||
    (Array.isArray(available) && available.includes("accept"))
  );
}

export function decodeApprovalRequest(
  request: CodexServerRequest,
  expected: { threadId: string; turnId: string; workspace: string },
  createApprovalId: () => string,
  now = Date.now(),
): ApprovalDecodeResult {
  const isFileChange = request.method === "item/fileChange/requestApproval";
  const isCommand = request.method === "item/commandExecution/requestApproval";
  if (!isFileChange && !isCommand)
    return { ok: false, code: "approval_unsupported_method" };
  if (
    (typeof request.id !== "number" && typeof request.id !== "string") ||
    (typeof request.id === "number" && !Number.isSafeInteger(request.id)) ||
    (typeof request.id === "string" && (!request.id || request.id.length > 128))
  )
    return { ok: false, code: "approval_invalid_id" };
  const params = request.params;
  if (
    !isRecord(params) ||
    !isIdentifier(params.threadId) ||
    !isIdentifier(params.turnId) ||
    !isIdentifier(params.itemId) ||
    !Number.isSafeInteger(params.startedAtMs) ||
    Number(params.startedAtMs) <= 0
  )
    return { ok: false, code: "approval_invalid_params" };
  if (
    params.threadId !== expected.threadId ||
    params.turnId !== expected.turnId
  )
    return { ok: false, code: "approval_binding_mismatch" };

  const command = boundedOptionalText(params.command, MAX_COMMAND_LENGTH);
  const cwd = boundedOptionalText(params.cwd, MAX_PATH_LENGTH);
  const reason = boundedOptionalText(params.reason, MAX_REASON_LENGTH);
  const grantRoot = boundedOptionalText(params.grantRoot, MAX_PATH_LENGTH);
  if (command === null || cwd === null || reason === null || grantRoot === null)
    return { ok: false, code: "approval_invalid_params" };
  if (isCommand && (typeof command !== "string" || typeof cwd !== "string"))
    return { ok: false, code: "approval_invalid_params" };

  const canAccept = isCommand
    ? typeof command === "string" &&
      typeof cwd === "string" &&
      cwd === expected.workspace &&
      params.kind === "command" &&
      (params.environmentId === undefined ||
        params.environmentId === null ||
        (typeof params.environmentId === "string" &&
          params.environmentId.length <= 128)) &&
      (params.additionalPermissions === undefined ||
        params.additionalPermissions === null) &&
      oneTimeAcceptIsAvailable(params)
    : grantRoot === undefined;

  const safeCommand =
    typeof command === "string"
      ? redactSensitiveText(command, MAX_COMMAND_LENGTH)
      : undefined;
  const safeCwd =
    typeof cwd === "string"
      ? cwd === expected.workspace
        ? cwd
        : redactSensitiveText(cwd, MAX_PATH_LENGTH)
      : undefined;
  const safeTarget =
    isFileChange && grantRoot !== undefined
      ? redactSensitiveText(grantRoot, MAX_PATH_LENGTH)
      : isFileChange
        ? "Selected workspace files"
        : undefined;
  const safeReason =
    typeof reason === "string"
      ? redactSensitiveText(reason, MAX_REASON_LENGTH)
      : undefined;
  return {
    ok: true,
    value: {
      rpcId: request.id,
      approvalId: createApprovalId(),
      method: request.method,
      kind: isCommand ? "command" : "file_change",
      threadId: params.threadId,
      turnId: params.turnId,
      itemId: params.itemId,
      startedAtMs: Number(params.startedAtMs),
      command: safeCommand,
      cwd: safeCwd,
      target: safeTarget,
      reason: safeReason,
      canAccept,
      expiresAt: now + APPROVAL_TTL_MS,
    },
  };
}

export function canRespondToApproval(
  approval: DecodedApprovalRequest,
  decision: ApprovalDecision,
): boolean {
  return decision !== "accept" || approval.canAccept;
}
