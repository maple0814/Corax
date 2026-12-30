import {
  isIdentifier,
  type ApprovalDecision,
  type ApprovalEventPayload,
  type ApprovalKind,
} from "@corax/protocol";
import { realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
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
  availableDecisions: ApprovalDecision[];
  onlyDecision?: ApprovalEventPayload["onlyDecision"];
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

function sameWorkspacePath(actual: string, expected: string): boolean {
  if (!isAbsolute(actual) || !isAbsolute(expected) || /\p{Cc}/u.test(actual))
    return false;
  if (actual === expected) return true;
  try {
    return realpathSync(actual) === realpathSync(expected);
  } catch {
    return false;
  }
}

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

function decisionScope(
  available: unknown,
  file: boolean,
): ApprovalDecision[] | undefined {
  // The file-change RPC has a fixed decision enum when the list is absent.
  if (file && available === undefined) return ["accept", "decline", "cancel"];
  if (
    !Array.isArray(available) ||
    available.length > 32 ||
    !available.every(
      (v) => (typeof v === "string" && v.length <= 128) || isRecord(v),
    ) ||
    (!available.includes("decline") && !available.includes("cancel"))
  )
    return;
  const supported: ApprovalDecision[] = ["accept", "decline", "cancel"];
  return supported.filter((decision) => available.includes(decision));
}

export function decodeApprovalRequest(
  request: CodexServerRequest,
  expected: {
    threadId: string;
    turnId: string;
    workspace: string;
    allowOnce: boolean;
  },
  createApprovalId: () => string,
  now = Date.now(),
): ApprovalDecodeResult {
  const isFileChange = request.method === "item/fileChange/requestApproval";
  const isCommand = request.method === "item/commandExecution/requestApproval";
  const app = request.method === "mcpServer/elicitation/request";
  if (!isFileChange && !isCommand && !app)
    return { ok: false, code: "approval_unsupported_method" };
  if (
    (typeof request.id !== "number" && typeof request.id !== "string") ||
    (typeof request.id === "number" && !Number.isSafeInteger(request.id)) ||
    (typeof request.id === "string" && (!request.id || request.id.length > 128))
  )
    return { ok: false, code: "approval_invalid_id" };
  const params = request.params;
  if (app) {
    const schema = params.requestedSchema;
    const message = boundedOptionalText(params.message, MAX_REASON_LENGTH);
    const server = boundedOptionalText(params.serverName, 128);
    if (
      !expected.allowOnce ||
      params.threadId !== expected.threadId ||
      (params.turnId !== null && params.turnId !== expected.turnId) ||
      !server ||
      !message ||
      /[\p{Cc}\p{Cf}]/u.test(server) ||
      params.mode !== "form" ||
      !isRecord(schema) ||
      schema.type !== "object" ||
      !isRecord(schema.properties) ||
      Object.keys(schema.properties).length !== 0 ||
      (schema.required !== undefined &&
        (!Array.isArray(schema.required) || schema.required.length))
    )
      return { ok: false, code: "approval_invalid_params" };
    const reason = redactSensitiveText(message, MAX_REASON_LENGTH);
    if (reason !== message || redactSensitiveText(server, 128) !== server)
      return { ok: false, code: "approval_invalid_params" };
    const approvalId = createApprovalId();
    return {
      ok: true,
      value: {
        rpcId: request.id,
        approvalId,
        method: request.method,
        kind: "app_access",
        threadId: expected.threadId,
        turnId: expected.turnId,
        itemId: approvalId,
        startedAtMs: now,
        target: server,
        reason,
        canAccept: true,
        availableDecisions: ["accept", "decline"],
        expiresAt: now + APPROVAL_TTL_MS,
      },
    };
  }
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

  const scope = decisionScope(params.availableDecisions, isFileChange);
  if (!scope) return { ok: false, code: "approval_invalid_params" };
  const workspaceMatch =
    typeof cwd === "string" && sameWorkspacePath(cwd, expected.workspace);
  const safeCommand =
    typeof command === "string"
      ? redactSensitiveText(command, MAX_COMMAND_LENGTH)
      : undefined;
  const canAccept =
    expected.allowOnce &&
    scope.includes("accept") &&
    grantRoot === undefined &&
    (params.additionalPermissions === undefined ||
      params.additionalPermissions === null) &&
    (isCommand
      ? !!command?.trim() &&
        safeCommand === command &&
        !/[\p{Cc}\p{Cf}]/u.test(command) &&
        workspaceMatch &&
        params.kind === "command" &&
        (params.environmentId === undefined ||
          params.environmentId === null ||
          (typeof params.environmentId === "string" &&
            params.environmentId.length <= 128))
      : (cwd === undefined || workspaceMatch) && command === undefined);
  const availableDecisions = scope.filter(
    (decision) => decision !== "accept" || canAccept,
  );
  const onlyDecision =
    availableDecisions.length === 1 && availableDecisions[0] !== "accept"
      ? availableDecisions[0]
      : undefined;

  const safeCwd =
    typeof cwd === "string"
      ? workspaceMatch
        ? expected.workspace
        : redactSensitiveText(cwd, MAX_PATH_LENGTH)
      : undefined;
  const safeTarget =
    isFileChange && grantRoot !== undefined
      ? redactSensitiveText(grantRoot, MAX_PATH_LENGTH)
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
      availableDecisions,
      onlyDecision,
      expiresAt: now + APPROVAL_TTL_MS,
    },
  };
}

export function canRespondToApproval(
  approval: DecodedApprovalRequest,
  decision: ApprovalDecision,
): boolean {
  return approval.availableDecisions.includes(decision);
}
