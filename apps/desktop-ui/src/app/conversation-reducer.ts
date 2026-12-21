import type { CoraxCommandResultEnvelope, CoraxEvent } from "@corax/protocol";
import type { TranslationKey } from "../i18n/index.js";

export type TurnUiStatus =
  | "idle"
  | "starting"
  | "running"
  | "interrupt_requested"
  | "start_unknown"
  | "completed"
  | "interrupted"
  | "failed";

export type ConversationMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  streaming?: boolean;
};

export type ConversationActivity = {
  id: string;
  label: TranslationKey;
  detail: TranslationKey;
  occurredAt: string;
};

export type ConversationUiState = {
  sessionId?: string;
  threadId?: string;
  turnId?: string;
  turnStatus: TurnUiStatus;
  sessionCreationUnknown: boolean;
  messages: ConversationMessage[];
  activities: ConversationActivity[];
  error?: string;
  lastSequence: number;
  seenEventIds: string[];
  retiredSessionIds: string[];
  settledTurnIds: string[];
};

export type RunnerCommandType =
  "session.create" | "turn.send" | "turn.interrupt" | "session.close";

export type ConversationAction =
  | { type: "send_requested"; message: ConversationMessage }
  | { type: "runner_event"; event: CoraxEvent }
  | {
      type: "command_result";
      commandType: RunnerCommandType;
      result: CoraxCommandResultEnvelope;
    }
  | {
      type: "command_transport_failed";
      commandType: RunnerCommandType;
      message: string;
    }
  | { type: "clear_error" }
  | { type: "reset" };

export const initialConversationState: ConversationUiState = {
  turnStatus: "idle",
  sessionCreationUnknown: false,
  messages: [],
  activities: [],
  lastSequence: 0,
  seenEventIds: [],
  retiredSessionIds: [],
  settledTurnIds: [],
};

const ACTIVE_TURN_STATUSES = new Set<TurnUiStatus>([
  "starting",
  "running",
  "interrupt_requested",
  "start_unknown",
]);
const TERMINAL_TURN_STATUSES = new Set<TurnUiStatus>([
  "completed",
  "interrupted",
  "failed",
]);

function withActivity(
  state: ConversationUiState,
  id: string,
  label: TranslationKey,
  detail: TranslationKey,
  occurredAt: string,
): ConversationUiState {
  return {
    ...state,
    activities: [{ id, label, detail, occurredAt }, ...state.activities].slice(
      0,
      8,
    ),
  };
}

function finishStreaming(
  messages: ConversationMessage[],
): ConversationMessage[] {
  return messages.map((message) =>
    message.streaming ? { ...message, streaming: false } : message,
  );
}

function eventError(event: CoraxEvent, fallback: string): string {
  return typeof event.payload.message === "string"
    ? event.payload.message
    : fallback;
}

function remember(
  values: string[],
  value: string | undefined,
  limit: number,
): string[] {
  if (!value || values.includes(value)) return values;
  return [...values, value].slice(-limit);
}

function resetConversation(
  state: ConversationUiState,
  retireSessionId = state.sessionId,
): ConversationUiState {
  return {
    ...initialConversationState,
    lastSequence: state.lastSequence,
    seenEventIds: state.seenEventIds,
    retiredSessionIds: remember(state.retiredSessionIds, retireSessionId, 128),
    settledTurnIds: state.settledTurnIds,
  };
}

function recordEvent(
  state: ConversationUiState,
  event: CoraxEvent,
): ConversationUiState {
  return {
    ...state,
    lastSequence: event.seq,
    seenEventIds: remember(state.seenEventIds, event.eventId, 2_048),
  };
}

function applyEvent(
  state: ConversationUiState,
  event: CoraxEvent,
): ConversationUiState {
  if (
    state.seenEventIds.includes(event.eventId) ||
    event.seq <= state.lastSequence
  )
    return state;
  const recorded = recordEvent(state, event);
  if (state.retiredSessionIds.includes(event.sessionId)) return recorded;
  if (state.sessionId && event.sessionId !== state.sessionId) return recorded;

  const isTerminalEvent =
    event.type === "turn.completed" ||
    event.type === "turn.interrupted" ||
    event.type === "turn.failed";
  if (event.turnId && state.settledTurnIds.includes(event.turnId))
    return recorded;
  if (
    event.turnId &&
    state.turnId &&
    event.turnId !== state.turnId &&
    (isTerminalEvent ||
      event.type === "turn.started" ||
      event.type === "turn.interrupt_requested" ||
      event.type === "message.delta")
  )
    return recorded;

  const tracked = {
    ...state,
    sessionId: state.sessionId ?? event.sessionId,
    threadId: event.threadId ?? state.threadId,
    turnId: event.turnId ?? state.turnId,
    lastSequence: recorded.lastSequence,
    seenEventIds: recorded.seenEventIds,
  };

  if (event.type === "session.started") {
    const wasUncertainSessionCreate = tracked.sessionCreationUnknown;
    return withActivity(
      {
        ...tracked,
        turnStatus:
          wasUncertainSessionCreate && tracked.turnStatus === "start_unknown"
            ? "idle"
            : tracked.turnStatus,
        sessionCreationUnknown: false,
      },
      event.eventId,
      "threadOpened",
      "codexReadyForTurn",
      event.occurredAt,
    );
  }
  if (event.type === "turn.started") {
    return withActivity(
      { ...tracked, turnStatus: "running", sessionCreationUnknown: false },
      event.eventId,
      "turnStarted",
      "workingInWorkspace",
      event.occurredAt,
    );
  }
  if (event.type === "message.delta") {
    const delta =
      typeof event.payload.delta === "string" ? event.payload.delta : "";
    const messageId =
      event.itemId ?? `assistant-${event.turnId ?? event.sessionId}`;
    const messageIndex = tracked.messages.findIndex(
      (message) => message.id === messageId && message.role === "assistant",
    );
    const messages =
      messageIndex >= 0
        ? tracked.messages.map((message, index) =>
            index === messageIndex
              ? { ...message, text: message.text + delta, streaming: true }
              : message,
          )
        : [
            ...tracked.messages,
            {
              id: messageId,
              role: "assistant" as const,
              text: delta,
              streaming: true,
            },
          ];
    return {
      ...tracked,
      turnStatus:
        tracked.turnStatus === "start_unknown" ? "running" : tracked.turnStatus,
      messages,
    };
  }
  if (event.type === "turn.interrupt_requested") {
    return withActivity(
      { ...tracked, turnStatus: "interrupt_requested" },
      event.eventId,
      "stopRequested",
      "waitingForCodex",
      event.occurredAt,
    );
  }
  if (event.type === "turn.interrupted") {
    return withActivity(
      {
        ...tracked,
        turnStatus: "interrupted",
        turnId: undefined,
        settledTurnIds: remember(tracked.settledTurnIds, event.turnId, 64),
        messages: finishStreaming(tracked.messages),
      },
      event.eventId,
      "turnStopped",
      "interruptionConfirmed",
      event.occurredAt,
    );
  }
  if (event.type === "turn.completed") {
    return withActivity(
      {
        ...tracked,
        turnStatus: "completed",
        turnId: undefined,
        settledTurnIds: remember(tracked.settledTurnIds, event.turnId, 64),
        messages: finishStreaming(tracked.messages),
      },
      event.eventId,
      "turnComplete",
      "responseReceived",
      event.occurredAt,
    );
  }
  if (event.type === "turn.failed") {
    return withActivity(
      {
        ...tracked,
        turnStatus: "failed",
        turnId: undefined,
        settledTurnIds: remember(tracked.settledTurnIds, event.turnId, 64),
        messages: finishStreaming(tracked.messages),
        error: eventError(event, "Turn failed"),
      },
      event.eventId,
      "executionError",
      "seeMessageForDetails",
      event.occurredAt,
    );
  }
  if (event.type === "runner.error" || event.type === "runner.exited") {
    const active = ACTIVE_TURN_STATUSES.has(tracked.turnStatus);
    return withActivity(
      {
        ...tracked,
        turnStatus: active ? "start_unknown" : tracked.turnStatus,
        turnId: active ? tracked.turnId : undefined,
        messages: active ? tracked.messages : finishStreaming(tracked.messages),
        error: eventError(event, "Codex reported an error"),
      },
      event.eventId,
      "executionError",
      "seeMessageForDetails",
      event.occurredAt,
    );
  }
  if (
    event.type === "item.started" ||
    event.type === "item.completed" ||
    event.type === "codex.notification"
  ) {
    return withActivity(
      tracked,
      event.eventId,
      "codexActivity",
      "codexActivity",
      event.occurredAt,
    );
  }
  return tracked;
}

export function conversationReducer(
  state: ConversationUiState,
  action: ConversationAction,
): ConversationUiState {
  if (action.type === "reset") return resetConversation(state);
  if (action.type === "clear_error") return { ...state, error: undefined };
  if (action.type === "send_requested") {
    return {
      ...state,
      messages: [...state.messages, action.message],
      turnStatus: "starting",
      error: undefined,
    };
  }
  if (action.type === "runner_event") return applyEvent(state, action.event);
  if (action.type === "command_transport_failed") {
    const nextStatus =
      action.commandType === "session.create" && state.sessionId
        ? state.turnStatus === "starting"
          ? "idle"
          : state.turnStatus
        : action.commandType === "turn.send" &&
            (state.turnStatus === "running" ||
              TERMINAL_TURN_STATUSES.has(state.turnStatus))
          ? state.turnStatus
          : action.commandType === "turn.send" ||
              action.commandType === "session.create"
            ? "start_unknown"
            : action.commandType === "turn.interrupt" &&
                state.turnStatus === "running"
              ? "interrupt_requested"
              : state.turnStatus;
    return {
      ...state,
      turnStatus: nextStatus,
      sessionCreationUnknown:
        action.commandType === "session.create" && !state.sessionId,
      error: action.message,
    };
  }

  const { commandType, result } = action;
  if (commandType === "session.create") {
    if (result.ok) {
      return {
        ...state,
        sessionId: result.sessionId ?? state.sessionId,
        threadId: result.threadId ?? state.threadId,
        sessionCreationUnknown: false,
      };
    }
    if (state.sessionId)
      return {
        ...state,
        turnStatus: state.turnStatus === "starting" ? "idle" : state.turnStatus,
        sessionCreationUnknown: false,
        error: result.error?.message,
      };
    const code = result.error?.code;
    const uncertain =
      code === "session_create_uncertain" || code === "command_failed";
    return {
      ...state,
      turnStatus: uncertain ? "start_unknown" : "idle",
      sessionCreationUnknown: uncertain,
      error: result.error?.message ?? "Codex session creation failed",
    };
  }

  if (commandType === "turn.send") {
    if (result.ok) {
      const isTerminal = TERMINAL_TURN_STATUSES.has(state.turnStatus);
      return {
        ...state,
        sessionId: result.sessionId ?? state.sessionId,
        threadId: result.threadId ?? state.threadId,
        turnId: isTerminal ? undefined : (result.turnId ?? state.turnId),
        turnStatus:
          state.turnStatus === "starting" ||
          state.turnStatus === "start_unknown"
            ? "running"
            : state.turnStatus,
      };
    }
    if (
      state.turnStatus === "running" ||
      TERMINAL_TURN_STATUSES.has(state.turnStatus)
    ) {
      return { ...state, error: result.error?.message ?? state.error };
    }
    const code = result.error?.code;
    const uncertain =
      code === "turn_start_uncertain" ||
      code === "turn_state_unknown" ||
      code === "command_failed" ||
      code === "turn_active";
    return {
      ...state,
      turnStatus: uncertain
        ? "start_unknown"
        : state.turnStatus === "starting"
          ? "idle"
          : state.turnStatus,
      sessionId: code === "session_not_found" ? undefined : state.sessionId,
      threadId: code === "session_not_found" ? undefined : state.threadId,
      turnId: uncertain ? state.turnId : undefined,
      error: result.error?.message ?? "Codex rejected the turn",
    };
  }

  if (commandType === "turn.interrupt") {
    if (result.ok) {
      return {
        ...state,
        turnStatus:
          state.turnStatus === "running"
            ? "interrupt_requested"
            : state.turnStatus,
      };
    }
    if (TERMINAL_TURN_STATUSES.has(state.turnStatus))
      return { ...state, error: result.error?.message ?? state.error };
    if (result.error?.code === "interrupt_failed")
      return { ...state, turnStatus: "running", error: result.error.message };
    if (result.error?.code === "no_active_turn")
      return {
        ...state,
        turnStatus: "idle",
        turnId: undefined,
        messages: finishStreaming(state.messages),
        error: result.error.message,
      };
    return {
      ...state,
      turnStatus:
        state.turnStatus === "running"
          ? "interrupt_requested"
          : state.turnStatus,
      error: result.error?.message,
    };
  }

  if (commandType === "session.close" && result.ok)
    return resetConversation(state, result.sessionId ?? state.sessionId);

  return state;
}
