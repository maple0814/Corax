import type { CoraxEvent } from "../protocol/envelope.js";
import type { ContextSnapshot } from "../context/context-snapshot.js";

export type Session = {
  id: string;
  threadId: string;
  workspace: string;
  contextSnapshot: ContextSnapshot;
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
  settledTurnIds?: Set<string>;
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
