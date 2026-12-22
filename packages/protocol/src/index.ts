import {
  isGitBranch,
  isModelSelection,
  isModelCatalog,
  type ModelOption,
  type ModelSelection,
} from "./composer.js";
export * from "./composer.js";
export const CORAX_PROTOCOL_VERSION = 1 as const;
export const MAX_COMMAND_TEXT_BYTES = 64 * 1024;
export const MAX_PROTOCOL_ID_LENGTH = 128;
export const MAX_APPROVAL_TEXT_LENGTH = 8_192;

export type ApprovalKind = "command" | "file_change";
export type ApprovalDecision = "accept" | "decline" | "cancel";
export type ApprovalStatus =
  "requested" | "responded" | "expired" | "cancelled" | "failed";
export type ApprovalEventPayload = {
  approvalId: string;
  kind: ApprovalKind;
  status: ApprovalStatus;
  canAccept: boolean;
  occurredAt: string;
  expiresAt: string;
  decision?: ApprovalDecision;
  command?: string;
  cwd?: string;
  target?: string;
  reason?: string;
};

export type CoraxEventType =
  | "runner.ready"
  | "runner.error"
  | "runner.exited"
  | "session.started"
  | "session.status"
  | "turn.started"
  | "turn.interrupt_requested"
  | "turn.completed"
  | "turn.failed"
  | "turn.interrupted"
  | "message.delta"
  | "item.started"
  | "item.completed"
  | "codex.notification"
  | "approval.requested"
  | "approval.resolved";

export type CoraxEvent = {
  version: typeof CORAX_PROTOCOL_VERSION;
  eventId: string;
  seq: number;
  type: CoraxEventType;
  sessionId: string;
  threadId?: string;
  turnId?: string;
  itemId?: string;
  occurredAt: string;
  payload: Record<string, unknown>;
};

export type CoraxCommand =
  | { type: "session.create" }
  | { type: "workspace.status" }
  | { type: "models.list" }
  | {
      type: "turn.send";
      sessionId: string;
      text: string;
      selection?: ModelSelection;
    }
  | { type: "turn.interrupt"; sessionId: string }
  | {
      type: "approval.respond";
      sessionId: string;
      approvalId: string;
      decision: ApprovalDecision;
    }
  | { type: "session.status"; sessionId: string }
  | { type: "session.close"; sessionId: string };

export type CoraxRequestEnvelope = {
  version: typeof CORAX_PROTOCOL_VERSION;
  requestId: string;
  command: CoraxCommand;
};

export type CoraxCommandResult = {
  ok: boolean;
  requestId?: string;
  models?: ModelOption[];
  gitBranch?: string;
  sessionId?: string;
  threadId?: string;
  turnId?: string;
  error?: { code: string; message: string };
};

export type CoraxCommandResultEnvelope = CoraxCommandResult & {
  version: typeof CORAX_PROTOCOL_VERSION;
  kind: "result";
  requestId: string;
};

const EVENT_TYPES = new Set<CoraxEventType>([
  "runner.ready",
  "runner.error",
  "runner.exited",
  "session.started",
  "session.status",
  "turn.started",
  "turn.interrupt_requested",
  "turn.completed",
  "turn.failed",
  "turn.interrupted",
  "message.delta",
  "item.started",
  "item.completed",
  "codex.notification",
  "approval.requested",
  "approval.resolved",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.trim() === value &&
    value.length <= MAX_PROTOCOL_ID_LENGTH
  );
}

function isWithinTextLimit(value: string): boolean {
  return new TextEncoder().encode(value).byteLength <= MAX_COMMAND_TEXT_BYTES;
}

export function isCoraxCommand(value: unknown): value is CoraxCommand {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  if (value.type === "session.create") return Object.keys(value).length === 1;
  if (value.type === "workspace.status" || value.type === "models.list")
    return Object.keys(value).length === 1;
  if (value.type === "turn.send") {
    return (
      isIdentifier(value.sessionId) &&
      typeof value.text === "string" &&
      value.text.trim().length > 0 &&
      isWithinTextLimit(value.text) &&
      (value.selection === undefined || isModelSelection(value.selection)) &&
      Object.keys(value).every(
        (key) =>
          key === "type" ||
          key === "sessionId" ||
          key === "text" ||
          key === "selection",
      )
    );
  }
  if (value.type === "approval.respond") {
    return (
      isIdentifier(value.sessionId) &&
      isIdentifier(value.approvalId) &&
      (value.decision === "accept" ||
        value.decision === "decline" ||
        value.decision === "cancel") &&
      Object.keys(value).length === 4
    );
  }
  return (
    (value.type === "turn.interrupt" ||
      value.type === "session.status" ||
      value.type === "session.close") &&
    isIdentifier(value.sessionId) &&
    Object.keys(value).length === 2
  );
}

export function decodeCoraxRequestEnvelope(
  value: unknown,
): CoraxRequestEnvelope | undefined {
  if (
    !isRecord(value) ||
    value.version !== CORAX_PROTOCOL_VERSION ||
    !isIdentifier(value.requestId) ||
    !isCoraxCommand(value.command)
  )
    return undefined;
  return {
    version: CORAX_PROTOCOL_VERSION,
    requestId: value.requestId,
    command: value.command,
  };
}

export function isCoraxEvent(value: unknown): value is CoraxEvent {
  if (!isRecord(value) || value.version !== CORAX_PROTOCOL_VERSION)
    return false;
  if (
    !isIdentifier(value.eventId) ||
    !Number.isSafeInteger(value.seq) ||
    Number(value.seq) < 1
  )
    return false;
  if (
    typeof value.type !== "string" ||
    !EVENT_TYPES.has(value.type as CoraxEventType)
  )
    return false;
  if (
    !isIdentifier(value.sessionId) ||
    typeof value.occurredAt !== "string" ||
    Number.isNaN(Date.parse(value.occurredAt))
  )
    return false;
  if (value.threadId !== undefined && !isIdentifier(value.threadId))
    return false;
  if (value.turnId !== undefined && !isIdentifier(value.turnId)) return false;
  if (value.itemId !== undefined && !isIdentifier(value.itemId)) return false;
  if (!isRecord(value.payload)) return false;
  if (
    value.type === "approval.requested" ||
    value.type === "approval.resolved"
  ) {
    return isApprovalEventPayload(value.payload, value.type);
  }
  return true;
}

export function isApprovalEventPayload(
  value: unknown,
  eventType?: "approval.requested" | "approval.resolved",
): value is ApprovalEventPayload {
  if (
    !isRecord(value) ||
    !isIdentifier(value.approvalId) ||
    (value.kind !== "command" && value.kind !== "file_change") ||
    (value.status !== "requested" &&
      value.status !== "responded" &&
      value.status !== "expired" &&
      value.status !== "cancelled" &&
      value.status !== "failed") ||
    typeof value.canAccept !== "boolean" ||
    typeof value.occurredAt !== "string" ||
    Number.isNaN(Date.parse(value.occurredAt)) ||
    typeof value.expiresAt !== "string" ||
    Number.isNaN(Date.parse(value.expiresAt))
  )
    return false;
  if (
    value.decision !== undefined &&
    value.decision !== "accept" &&
    value.decision !== "decline" &&
    value.decision !== "cancel"
  )
    return false;
  for (const field of ["command", "cwd", "target", "reason"]) {
    if (
      value[field] !== undefined &&
      (typeof value[field] !== "string" ||
        value[field].length > MAX_APPROVAL_TEXT_LENGTH)
    )
      return false;
  }
  if (eventType === "approval.requested" && value.status !== "requested")
    return false;
  if (
    eventType === "approval.resolved" &&
    (value.status === "requested" ||
      (value.status === "responded" && value.decision === undefined))
  )
    return false;
  return Object.keys(value).every((key) =>
    [
      "approvalId",
      "kind",
      "status",
      "canAccept",
      "occurredAt",
      "expiresAt",
      "decision",
      "command",
      "cwd",
      "target",
      "reason",
    ].includes(key),
  );
}

export function isCoraxCommandResultEnvelope(
  value: unknown,
): value is CoraxCommandResultEnvelope {
  if (
    !isRecord(value) ||
    value.kind !== "result" ||
    value.version !== CORAX_PROTOCOL_VERSION ||
    !isIdentifier(value.requestId) ||
    typeof value.ok !== "boolean"
  )
    return false;
  for (const key of ["threadId", "sessionId", "turnId"]) {
    if (value[key] !== undefined && !isIdentifier(value[key])) return false;
  }
  if (value.gitBranch !== undefined && !isGitBranch(value.gitBranch))
    return false;
  if (value.models !== undefined && !isModelCatalog(value.models)) return false;
  if (value.ok) return value.error === undefined;
  return (
    isRecord(value.error) &&
    isIdentifier(value.error.code) &&
    typeof value.error.message === "string" &&
    value.error.message.length <= 4096
  );
}

export type Bootstrap = {
  protocolVersion: typeof CORAX_PROTOCOL_VERSION;
  secretBearing: true;
  token: string;
  port: number;
  workspace: string;
  instanceId: string;
  codexVersion: string;
};
export function isBootstrap(value: unknown): value is Bootstrap {
  return (
    isRecord(value) &&
    value.protocolVersion === CORAX_PROTOCOL_VERSION &&
    value.secretBearing === true &&
    typeof value.port === "number" &&
    Number.isInteger(value.port) &&
    value.port > 0 &&
    value.port <= 65535 &&
    typeof value.token === "string" &&
    /^[a-f0-9]{48}$/.test(value.token) &&
    typeof value.workspace === "string" &&
    value.workspace.length > 0 &&
    value.workspace.length <= 4096 &&
    (value.gitBranch === undefined || isGitBranch(value.gitBranch)) &&
    isIdentifier(value.instanceId) &&
    typeof value.codexVersion === "string" &&
    /^(unknown|\d+\.\d+\.\d+)$/.test(value.codexVersion)
  );
}
