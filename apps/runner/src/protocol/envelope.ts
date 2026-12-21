export const CORAX_PROTOCOL_VERSION = 1 as const;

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

export type CoraxCommandResult = {
  ok: boolean;
  requestId?: string;
  sessionId?: string;
  threadId?: string;
  turnId?: string;
  error?: { code: string; message: string };
};

export function isCoraxCommand(value: unknown): value is CoraxCommand {
  if (!value || typeof value !== "object") return false;
  const command = value as Record<string, unknown>;
  if (typeof command.type !== "string") return false;
  if (command.type === "session.create") return true;
  if (command.type === "turn.send") return typeof command.sessionId === "string" && typeof command.text === "string";
  return (
    (command.type === "turn.interrupt" || command.type === "session.status" || command.type === "session.close") &&
    typeof command.sessionId === "string"
  );
}
