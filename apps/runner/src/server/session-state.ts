import type { CoraxEvent } from "../protocol/envelope.js";

export type Session = {
  id: string;
  threadId: string;
  workspace: string;
  status:
    | "idle"
    | "starting"
    | "start_unknown"
    | "running"
    | "interrupt_requested"
    | "interrupted"
    | "failed"
    | "closed";
  activeTurnId?: string;
  lastTerminalTurnId?: string;
};

export type SessionEventContext = Pick<
  Session,
  "id" | "threadId" | "activeTurnId"
>;
export type EventIds = Partial<Pick<CoraxEvent, "turnId" | "itemId">>;
export type SessionEventSink = (
  type: CoraxEvent["type"],
  session: SessionEventContext,
  payload: Record<string, unknown>,
  ids?: EventIds,
) => void;
