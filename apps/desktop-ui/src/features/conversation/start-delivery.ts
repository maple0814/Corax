import { isStartOutcome, type CoraxEvent } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { localSend } from "./imported-messages.js";

function localAttempt(state: ConversationUiState, event: CoraxEvent) {
  return (
    state.continuation === "local" &&
    state.sessionId === event.sessionId &&
    !!event.threadId &&
    event.threadId === state.threadId &&
    !event.turnId &&
    !event.itemId
  );
}

export function unconfirmedAtRestart(
  state: ConversationUiState,
  event: CoraxEvent,
) {
  return (
    event.type === "session.status" &&
    event.payload.status === "interrupted" &&
    event.payload.reason === "runner_restart" &&
    localAttempt(state, event) &&
    !!state.pendingLocalSend?.starting &&
    !state.turnId &&
    (state.turnStatus === "starting" || state.turnStatus === "start_unknown")
  );
}

// Only a persisted user message followed by an unacknowledged start can
// acquire an unknown delivery on restart. A draft is not a send receipt.
export function projectStartDelivery(
  state: ConversationUiState,
  event: CoraxEvent,
): Partial<Pick<ConversationUiState, "pendingLocalSend" | "messages">> {
  const { type, payload } = event;
  if (
    type === "turn.started" ||
    type === "turn.failed" ||
    type === "turn.completed" ||
    type === "turn.interrupted"
  )
    return { pendingLocalSend: undefined };
  if (
    type !== "message.created" &&
    type !== "turn.starting" &&
    type !== "session.status"
  )
    return {};
  const { messages, pendingLocalSend: pending } = state;
  const scoped = localAttempt(state, event);
  if (type === "message.created")
    return {
      pendingLocalSend:
        scoped && typeof payload.messageId === "string"
          ? { id: payload.messageId, starting: false }
          : undefined,
    };
  if (type === "turn.starting")
    return {
      pendingLocalSend:
        scoped && pending && payload.status === "starting"
          ? { id: pending.id, starting: true }
          : undefined,
    };
  const outcome = isStartOutcome(payload) ? payload : undefined;
  const lost = unconfirmedAtRestart(state, event);
  const id = outcome?.messageId ?? (lost ? pending?.id : undefined);
  if (id)
    return {
      pendingLocalSend:
        scoped &&
        outcome?.reason === "turn_start_uncertain" &&
        pending?.id === id
          ? pending
          : undefined,
      messages: messages.map((message) =>
        localSend(message) &&
        message.id === id &&
        (outcome || !message.delivery)
          ? {
              ...message,
              delivery:
                outcome?.reason === "turn_rejected" ? "failed" : "unknown",
            }
          : message,
      ),
    };
  if (payload.status === "starting" || payload.status === "start_unknown")
    return {};
  return { pendingLocalSend: undefined };
}
