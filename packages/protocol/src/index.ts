import {
  isWorkflowAssessment,
  isWorkflowGraph,
  isWorkflowIssue,
} from "./workflow.js";
export * from "./workflow.js";
import {
  isExtensionCommand,
  isExtensionReport,
  type ExtensionCommand,
  type ExtensionReport,
} from "./extensions.js";
export * from "./extensions.js";
import {
  isMemoryCommand,
  isMemoryRecord,
  type MemoryCommand,
  type MemoryRecord,
} from "./memory.js";
export * from "./memory.js";
import { isRunFact, isRunCommand, type RunCommand } from "./execution.js";
export * from "./execution.js";
import {
  isPlanView,
  isReviewDecision,
  planId,
  digestText,
  type ReviewDecision,
} from "./plan.js";
export * from "./plan.js";
import { isContextAudit } from "./context.js";
import { isActivityItem } from "./activity.js";
export * from "./activity.js";
export * from "./context.js";
import {
  isGitBranch,
  isModelSelection,
  isModelCatalog,
  type ModelOption,
  type ModelSelection,
} from "./composer.js";
export * from "./composer.js";
export const CORAX_VERSION = "0.9.0" as const;
export const CORAX_PROTOCOL_VERSION = 1 as const;
export const MAX_COMMAND_TEXT_BYTES = 64 * 1024;
export const MAX_PROTOCOL_ID_LENGTH = 128;
export const MAX_APPROVAL_TEXT_LENGTH = 8_192;
export const MAX_REPLAY_EVENTS = 256;
export const MAX_REPLAY_BYTES = 512 * 1024;

export type ApprovalKind = "command" | "file_change";
export type ApprovalDecision = "accept" | "decline" | "cancel";
export type ApprovalStatus =
  "requested" | "responded" | "expired" | "cancelled" | "failed" | "unknown";
export type SessionStatus =
  | "idle"
  | "starting"
  | "start_unknown"
  | "running"
  | "interrupt_requested"
  | "interrupted"
  | "failed"
  | "closed";
export type SessionSummary = {
  id: string;
  threadId: string;
  workspace: string;
  status: SessionStatus;
  createdAt: string;
  updatedAt: string;
};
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
  | "workflow.assessed"
  | "workflow.unavailable"
  | "workflow.graph"
  | "run.fact"
  | "plan.revised"
  | "plan.reviewed"
  | "plan.invalid"
  | "runner.ready"
  | "runner.error"
  | "runner.exited"
  | "session.started"
  | "session.status"
  | "turn.starting"
  | "turn.started"
  | "turn.interrupt_requested"
  | "turn.completed"
  | "turn.failed"
  | "turn.interrupted"
  | "message.created"
  | "message.delta"
  | "item.started"
  | "item.completed"
  | "activity.updated"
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
  | { type: "report.export"; sessionId: string; runId: string }
  | ExtensionCommand
  | MemoryCommand
  | RunCommand
  | {
      type: "plan.review";
      sessionId: string;
      revisionId: string;
      hash: string;
      decision: ReviewDecision;
    }
  | { type: "session.create" }
  | { type: "session.list" }
  | { type: "session.open"; sessionId: string }
  | {
      type: "session.replay";
      sessionId: string;
      lastSeq: number;
    }
  | { type: "history.backup" }
  | { type: "workspace.status" }
  | { type: "models.list" }
  | {
      type: "turn.send";
      sessionId: string;
      messageId?: string;
      text: string;
      selection?: ModelSelection;
      executor?: string;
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
  reportName?: string;
  apiEnabled?: boolean;
  extension?: ExtensionReport;
  memories?: MemoryRecord[];
  models?: ModelOption[];
  backupName?: string;
  gitBranch?: string;
  sessionId?: string;
  threadId?: string;
  turnId?: string;
  readOnly?: boolean;
  sessions?: SessionSummary[];
  events?: CoraxEvent[];
  replayComplete?: boolean;
  nextSeq?: number;
  error?: { code: string; message: string };
};

export type CoraxCommandResultEnvelope = CoraxCommandResult & {
  version: typeof CORAX_PROTOCOL_VERSION;
  kind: "result";
  requestId: string;
};

const EVENT_TYPES = new Set<CoraxEventType>([
  "workflow.assessed",
  "workflow.unavailable",
  "workflow.graph",
  "run.fact",
  "plan.revised",
  "plan.reviewed",
  "plan.invalid",
  "runner.ready",
  "runner.error",
  "runner.exited",
  "session.started",
  "session.status",
  "turn.starting",
  "turn.started",
  "turn.interrupt_requested",
  "turn.completed",
  "turn.failed",
  "turn.interrupted",
  "message.created",
  "message.delta",
  "item.started",
  "item.completed",
  "activity.updated",
  "codex.notification",
  "approval.requested",
  "approval.resolved",
]);

const SESSION_STATUSES = new Set<SessionStatus>([
  "idle",
  "starting",
  "start_unknown",
  "running",
  "interrupt_requested",
  "interrupted",
  "failed",
  "closed",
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
  if (value.type === "report.export")
    return (
      Object.keys(value).length === 3 &&
      planId(value.sessionId) &&
      planId(value.runId)
    );
  if (isExtensionCommand(value)) return true;
  if (isMemoryCommand(value)) return true;
  if (isRunCommand(value)) return true;
  if (value.type === "plan.review")
    return (
      Object.keys(value).length === 5 &&
      planId(value.sessionId) &&
      planId(value.revisionId) &&
      digestText(value.hash) &&
      isReviewDecision(value.decision)
    );
  if (value.type === "session.create" || value.type === "session.list")
    return Object.keys(value).length === 1;
  if (value.type === "session.open")
    return isIdentifier(value.sessionId) && Object.keys(value).length === 2;
  if (value.type === "session.replay") {
    return (
      isIdentifier(value.sessionId) &&
      Number.isSafeInteger(value.lastSeq) &&
      Number(value.lastSeq) >= 0 &&
      Object.keys(value).length === 3
    );
  }
  if (
    value.type === "history.backup" ||
    value.type === "workspace.status" ||
    value.type === "models.list"
  )
    return Object.keys(value).length === 1;
  if (value.type === "turn.send") {
    return (
      isIdentifier(value.sessionId) &&
      (value.messageId === undefined || isIdentifier(value.messageId)) &&
      typeof value.text === "string" &&
      value.text.trim().length > 0 &&
      value.text.trim() !== "/plan" &&
      isWithinTextLimit(value.text) &&
      (value.executor === undefined ||
        (/^\/plan\s/.test(value.text.trim()) &&
          isModelSelection({ id: value.executor }))) &&
      (value.selection === undefined || isModelSelection(value.selection)) &&
      Object.keys(value).every(
        (key) =>
          key === "type" ||
          key === "sessionId" ||
          key === "messageId" ||
          key === "text" ||
          key === "executor" ||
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
  if (value.type === "workflow.assessed")
    return isWorkflowAssessment(value.payload);
  if (value.type === "workflow.unavailable")
    return isWorkflowIssue(value.payload);
  if (value.type === "workflow.graph") return isWorkflowGraph(value.payload);
  if (value.type === "run.fact") return isRunFact(value.payload);
  if (value.type === "plan.revised" || value.type === "plan.reviewed")
    return (
      isPlanView(value.payload) &&
      value.payload.revision.sessionId === value.sessionId &&
      (value.type === "plan.reviewed") === (value.payload.review !== undefined)
    );
  if (value.type === "plan.invalid")
    return value.payload.code === "invalid_plan";
  if (value.type === "activity.updated")
    return (
      !!value.threadId &&
      !!value.turnId &&
      !!value.itemId &&
      isActivityItem(value.payload)
    );
  if (
    value.type === "approval.requested" ||
    value.type === "approval.resolved"
  ) {
    return isApprovalEventPayload(value.payload, value.type);
  }
  if (value.type === "turn.starting" && value.payload.context !== undefined)
    return isContextAudit(value.payload.context);
  if (value.type === "message.created") {
    return (
      isIdentifier(value.payload.messageId) &&
      value.payload.role === "user" &&
      typeof value.payload.text === "string" &&
      value.payload.text.trim().length > 0 &&
      isWithinTextLimit(value.payload.text) &&
      Object.keys(value.payload).every((key) =>
        ["messageId", "role", "text"].includes(key),
      )
    );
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
      value.status !== "unknown" &&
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
      (value.status === "unknown" && value.decision !== undefined) ||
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
  if (
    value.backupName !== undefined &&
    (!value.ok ||
      typeof value.backupName !== "string" ||
      !/^backup-[a-f0-9-]{36}\.sqlite$/.test(value.backupName))
  )
    return false;
  if (value.readOnly !== undefined && typeof value.readOnly !== "boolean")
    return false;
  if (value.gitBranch !== undefined && !isGitBranch(value.gitBranch))
    return false;
  if (
    value.extension !== undefined &&
    (!value.ok || !isExtensionReport(value.extension))
  )
    return false;
  if (
    value.memories !== undefined &&
    (!value.ok ||
      !Array.isArray(value.memories) ||
      value.memories.length > 128 ||
      !value.memories.every(isMemoryRecord))
  )
    return false;
  if (
    value.apiEnabled !== undefined &&
    (!value.ok || typeof value.apiEnabled !== "boolean")
  )
    return false;
  if (
    value.reportName !== undefined &&
    (!value.ok ||
      typeof value.reportName !== "string" ||
      !/^report-[a-f0-9-]{36}\.json$/.test(value.reportName))
  )
    return false;
  if (value.models !== undefined && !isModelCatalog(value.models)) return false;
  if (
    value.sessions !== undefined &&
    (!Array.isArray(value.sessions) ||
      value.sessions.length > 128 ||
      value.sessions.some(
        (session) =>
          !isRecord(session) ||
          !isIdentifier(session.id) ||
          !isIdentifier(session.threadId) ||
          typeof session.workspace !== "string" ||
          session.workspace.trim().length === 0 ||
          session.workspace.length > 4096 ||
          typeof session.createdAt !== "string" ||
          Number.isNaN(Date.parse(session.createdAt)) ||
          typeof session.updatedAt !== "string" ||
          Number.isNaN(Date.parse(session.updatedAt)) ||
          !SESSION_STATUSES.has(session.status as SessionStatus) ||
          Object.keys(session).some(
            (key) =>
              ![
                "id",
                "threadId",
                "workspace",
                "status",
                "createdAt",
                "updatedAt",
              ].includes(key),
          ),
      ))
  )
    return false;
  if (
    value.events !== undefined &&
    (!Array.isArray(value.events) ||
      value.events.length > MAX_REPLAY_EVENTS ||
      value.events.some((event) => !isCoraxEvent(event)) ||
      new TextEncoder().encode(JSON.stringify(value.events)).byteLength >
        MAX_REPLAY_BYTES)
  )
    return false;
  if (
    value.replayComplete !== undefined &&
    typeof value.replayComplete !== "boolean"
  )
    return false;
  if (
    value.nextSeq !== undefined &&
    (!Number.isSafeInteger(value.nextSeq) || Number(value.nextSeq) < 0)
  )
    return false;
  if (
    !value.ok &&
    (value.models !== undefined ||
      value.sessions !== undefined ||
      value.events !== undefined ||
      value.replayComplete !== undefined ||
      value.nextSeq !== undefined ||
      value.gitBranch !== undefined ||
      value.threadId !== undefined ||
      value.turnId !== undefined)
  )
    return false;
  if (
    value.events !== undefined &&
    (value.replayComplete === undefined || value.nextSeq === undefined)
  )
    return false;
  if (value.replayComplete !== undefined && value.events === undefined)
    return false;
  if (
    value.sessions !== undefined &&
    (value.events !== undefined || value.replayComplete !== undefined)
  )
    return false;
  if (value.events !== undefined) {
    const events = value.events as CoraxEvent[];
    if (events.some((event) => event.sessionId !== value.sessionId))
      return false;
    if (
      events.some(
        (event, index) => index > 0 && event.seq <= events[index - 1]!.seq,
      )
    )
      return false;
    if (events.length > 0 && value.nextSeq !== events.at(-1)?.seq) return false;
  }
  if (value.ok) return value.error === undefined;
  return (
    isRecord(value.error) &&
    isIdentifier(value.error.code) &&
    typeof value.error.message === "string" &&
    value.error.message.length <= 4096
  );
}

export function isRunnerReady(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.kind === "ready" &&
    value.version === CORAX_VERSION &&
    value.protocolVersion === CORAX_PROTOCOL_VERSION
  );
}

export type Bootstrap = {
  version: typeof CORAX_VERSION;
  protocolVersion: typeof CORAX_PROTOCOL_VERSION;
  retained?: number;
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
    value.version === CORAX_VERSION &&
    (value.retained === undefined ||
      (Number.isSafeInteger(value.retained) && Number(value.retained) >= 0)) &&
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
