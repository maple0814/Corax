import type { CoraxEvent } from "@corax/protocol";
import type {
  ConversationMessage,
  ConversationUiState,
} from "../../app/conversation-state.js";

function outcome(
  state: ConversationUiState,
  event: CoraxEvent,
): ConversationMessage["incomplete"] {
  if (
    !state.turnId ||
    !state.threadId ||
    state.threadId !== event.threadId ||
    state.sessionId !== event.sessionId
  )
    return;
  // A restart settles the local attempt, not the native turn. It is a
  // session-level fact without a turn or item identity of its own.
  if (
    event.type === "session.status" &&
    event.payload.status === "interrupted" &&
    event.payload.reason === "runner_restart" &&
    !event.turnId &&
    !event.itemId
  )
    return "replyUnconfirmed";
  if (event.turnId !== state.turnId) return;
  if (event.type === "turn.interrupted") return "replyStopped";
  if (event.type === "turn.failed") return "replyFailed";
}

export function finishStreaming(
  messages: ConversationMessage[],
  state?: ConversationUiState,
  event?: CoraxEvent,
): ConversationMessage[] {
  const incomplete = state && event && outcome(state, event);
  return messages.map((message) => {
    if (!message.streaming) return message;
    const partial =
      incomplete &&
      message.role === "assistant" &&
      !message.imported &&
      message.text &&
      message.replyTurnId === state?.turnId;
    return { ...message, streaming: false, ...(partial ? { incomplete } : {}) };
  });
}
