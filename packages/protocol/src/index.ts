export const CORAX_PROTOCOL_VERSION = 1 as const;
export const MAX_COMMAND_TEXT_BYTES = 64 * 1024;
export const MAX_PROTOCOL_ID_LENGTH = 128;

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
  | "codex.notification";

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
  | { type: "turn.send"; sessionId: string; text: string }
  | { type: "turn.interrupt"; sessionId: string }
  | { type: "session.status"; sessionId: string }
  | { type: "session.close"; sessionId: string };

export type CoraxRequestEnvelope = {
  requestId: string;
  command: CoraxCommand;
};

export type CoraxCommandResult = {
  ok: boolean;
  requestId?: string;
  sessionId?: string;
  threadId?: string;
  turnId?: string;
  error?: { code: string; message: string };
};

export type CoraxCommandResultEnvelope = CoraxCommandResult & {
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
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIdentifier(value: unknown): value is string {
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
  if (value.type === "session.create") return true;
  if (value.type === "turn.send") {
    return (
      isIdentifier(value.sessionId) &&
      typeof value.text === "string" &&
      value.text.trim().length > 0 &&
      isWithinTextLimit(value.text)
    );
  }
  return (
    (value.type === "turn.interrupt" ||
      value.type === "session.status" ||
      value.type === "session.close") &&
    isIdentifier(value.sessionId)
  );
}

export function decodeCoraxRequestEnvelope(
  value: unknown,
): CoraxRequestEnvelope | undefined {
  if (
    !isRecord(value) ||
    !isIdentifier(value.requestId) ||
    !isCoraxCommand(value.command)
  )
    return undefined;
  return { requestId: value.requestId, command: value.command };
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
  return isRecord(value.payload);
}

export function isCoraxCommandResultEnvelope(
  value: unknown,
): value is CoraxCommandResultEnvelope {
  if (
    !isRecord(value) ||
    value.kind !== "result" ||
    !isIdentifier(value.requestId) ||
    typeof value.ok !== "boolean"
  )
    return false;
  if (value.ok) return value.error === undefined;
  return (
    isRecord(value.error) &&
    typeof value.error.code === "string" &&
    typeof value.error.message === "string"
  );
}
