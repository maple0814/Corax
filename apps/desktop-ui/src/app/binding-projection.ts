import type { CoraxEvent } from "@corax/protocol";
import type {
  ConversationAction,
  ConversationUiState,
} from "./conversation-state.js";

// A committed resume binds the native thread. Its idle status describes the
// binding before dispatch, not the outcome of the user's in-flight send.
export function projectResume(
  state: ConversationUiState,
  event: CoraxEvent,
): ConversationUiState {
  const { generation, status } = event.payload;
  if (
    state.historyReadOnly ||
    state.selectionBlocked ||
    state.continuation !== "resume" ||
    state.sessionId !== event.sessionId ||
    !event.threadId ||
    event.threadId !== state.threadId ||
    event.turnId !== undefined ||
    event.itemId !== undefined ||
    status !== "idle" ||
    typeof generation !== "number" ||
    !Number.isSafeInteger(generation) ||
    generation < 1
  )
    return state;
  return { ...state, continuation: "live" };
}

export function refreshBinding(
  state: ConversationUiState,
  action: Extract<ConversationAction, { type: "binding_notice" }>,
): ConversationUiState {
  if (
    state.selectionBlocked ||
    state.sessionId !== action.sessionId ||
    state.threadId !== action.threadId
  )
    return state;
  return {
    ...state,
    nativePersistence: action.nativePersistence,
    ...(!state.historyReadOnly && action.continuation
      ? { continuation: action.continuation }
      : {}),
  };
}
