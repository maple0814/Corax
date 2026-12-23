import {
  isWorkflowAssessment,
  isWorkflowGraph,
  isWorkflowIssue,
  isRunFact,
  isPlanView,
  isContextAudit,
  type CoraxEvent,
} from "@corax/protocol";
import { failureKey, type TranslationKey } from "../i18n/index.js";
import {
  closeUnconfirmed,
  prependActivity,
  projectActivity,
} from "../features/activity/projection.js";

import {
  initialConversationState,
  type ConversationAction,
  type ConversationMessage,
  type ConversationUiState,
  type TurnUiStatus,
} from "./conversation-state.js";
export * from "./conversation-state.js";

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
  detail: TranslationKey | undefined,
  occurredAt: string,
): ConversationUiState {
  return {
    ...state,
    activities: prependActivity(state.activities, {
      id,
      label,
      detail,
      occurredAt,
    }),
  };
}

function finishStreaming(
  messages: ConversationMessage[],
): ConversationMessage[] {
  return messages.map((message) =>
    message.streaming ? { ...message, streaming: false } : message,
  );
}

function remember(
  values: string[],
  value: string | undefined,
  limit: number,
): string[] {
  if (!value || values.includes(value)) return values;
  return [...values, value].slice(-limit);
}

function approvalIdFromEvent(event: CoraxEvent): string | undefined {
  return typeof event.payload.approvalId === "string"
    ? event.payload.approvalId
    : undefined;
}

function upsertApproval(
  approvals: ConversationUiState["approvals"],
  approval: ConversationUiState["approvals"][number],
): ConversationUiState["approvals"] {
  const index = approvals.findIndex(
    (candidate) => candidate.approvalId === approval.approvalId,
  );
  if (index < 0) return [approval, ...approvals].slice(0, 32);
  return approvals.map((candidate, candidateIndex) =>
    candidateIndex === index ? approval : candidate,
  );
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
  if (state.seenEventIds.includes(event.eventId)) return state;
  if (state.retiredSessionIds.includes(event.sessionId)) return state;
  if (state.sessionId && event.sessionId !== state.sessionId) return state;
  if (state.threadId && event.threadId && event.threadId !== state.threadId)
    return state;
  if (event.seq <= state.lastSequence) return state;
  const recorded = recordEvent(state, event);
  if (event.type === "workflow.assessed" && isWorkflowAssessment(event.payload))
    return {
      ...recorded,
      assessments: [...(state.assessments ?? []), event.payload].slice(-16),
    };
  if (event.type === "workflow.unavailable" && isWorkflowIssue(event.payload))
    return {
      ...recorded,
      workflowIssues: [...(state.workflowIssues ?? []), event.payload].slice(
        -16,
      ),
    };
  if (event.type === "workflow.graph" && isWorkflowGraph(event.payload))
    return {
      ...recorded,
      workflows: [...(state.workflows ?? []), event.payload].slice(-16),
    };
  if (event.type === "run.fact" && isRunFact(event.payload))
    return {
      ...recorded,
      facts: [...(state.facts ?? []), event.payload].slice(-4096),
    };
  if (event.type === "plan.invalid") return { ...recorded, invalidPlan: true };
  if (
    (event.type === "plan.revised" || event.type === "plan.reviewed") &&
    isPlanView(event.payload)
  ) {
    const view = event.payload;
    return {
      ...recorded,
      invalidPlan: false,
      plans: [
        ...(state.plans ?? []).filter(
          (p) => p.revision.revisionId !== view.revision.revisionId,
        ),
        view,
      ].slice(-16),
    };
  }
  if (event.type === "activity.updated")
    return { ...recorded, activities: projectActivity(state, event) };

  const isTerminalEvent =
    event.type === "turn.completed" ||
    event.type === "turn.interrupted" ||
    event.type === "turn.failed";
  const isApprovalEvent =
    event.type === "approval.requested" || event.type === "approval.resolved";
  const approvalId = isApprovalEvent ? approvalIdFromEvent(event) : undefined;
  const knownApproval = approvalId
    ? state.approvals.some((approval) => approval.approvalId === approvalId)
    : false;
  if (
    event.turnId &&
    state.settledTurnIds.includes(event.turnId) &&
    !(isApprovalEvent && knownApproval)
  )
    return recorded;
  if (
    isApprovalEvent &&
    !knownApproval &&
    event.type === "approval.requested" &&
    event.turnId !== state.turnId
  )
    return recorded;
  if (
    event.turnId &&
    state.turnId &&
    event.turnId !== state.turnId &&
    (!isApprovalEvent || !knownApproval || isTerminalEvent) &&
    (isTerminalEvent ||
      event.type === "turn.started" ||
      event.type === "turn.starting" ||
      event.type === "turn.interrupt_requested" ||
      event.type === "message.delta" ||
      isApprovalEvent)
  )
    return recorded;

  const tracked: ConversationUiState = {
    ...state,
    sessionId: state.sessionId ?? event.sessionId,
    threadId: event.threadId ?? state.threadId,
    turnId:
      event.type === "approval.resolved"
        ? state.turnId
        : (event.turnId ?? state.turnId),
    lastSequence: recorded.lastSequence,
    seenEventIds: recorded.seenEventIds,
  };

  if (
    isTerminalEvent ||
    (event.type === "session.status" &&
      event.payload.status === "interrupted" &&
      event.payload.reason === "runner_restart")
  ) {
    tracked.activities = closeUnconfirmed(tracked.activities);
    tracked.activeContext = undefined;
    tracked.context = state.activeContext;
    tracked.runs = [
      {
        sequence: event.seq,
        occurredAt: event.occurredAt,
        context: state.activeContext,
        status:
          event.type === "turn.completed"
            ? ("completed" as const)
            : event.type === "turn.failed"
              ? ("failed" as const)
              : ("interrupted" as const),
      },
      ...state.runs,
    ].slice(0, 32);
  }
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
  if (event.type === "session.status") {
    const status = event.payload.status;
    if (status === "interrupted")
      return withActivity(
        {
          ...tracked,
          turnStatus: "interrupted",
          turnId: undefined,
          messages: finishStreaming(tracked.messages),
        },
        event.eventId,
        "sessionRecovered",
        "turnWasNotResumed",
        event.occurredAt,
      );
    if (status === "failed" || status === "closed")
      return {
        ...tracked,
        activeContext: undefined,
        historyReadOnly: status === "closed" || state.historyReadOnly,
        turnStatus: status === "failed" ? "failed" : "idle",
        turnId: undefined,
        messages: finishStreaming(tracked.messages),
      };
    if (
      status === "idle" ||
      status === "starting" ||
      status === "start_unknown" ||
      status === "running" ||
      status === "interrupt_requested"
    )
      return {
        ...tracked,
        turnStatus: status,
        ...(status === "idle"
          ? { turnId: undefined, activeContext: undefined }
          : {}),
      };
  }
  if (event.type === "turn.starting") {
    const context = isContextAudit(event.payload.context)
      ? event.payload.context
      : undefined;
    return withActivity(
      {
        ...tracked,
        context,
        activeContext: context,
        turnStatus: "starting",
        sessionCreationUnknown: false,
      },
      event.eventId,
      "turnStarting",
      "workingInWorkspace",
      event.occurredAt,
    );
  }
  if (event.type === "turn.started") {
    return withActivity(
      {
        ...tracked,
        context: state.activeContext,
        turnStatus: "running",
        sessionCreationUnknown: false,
      },
      event.eventId,
      "turnStarted",
      "workingInWorkspace",
      event.occurredAt,
    );
  }
  if (event.type === "message.created") {
    const messageId = String(event.payload.messageId);
    const messageText = String(event.payload.text);
    const existing = tracked.messages.findIndex(
      (message) => message.id === messageId && message.role === "user",
    );
    const message: ConversationMessage = {
      id: messageId,
      role: "user",
      text: messageText,
    };
    return {
      ...tracked,
      context: undefined,
      activeContext: undefined,
      messages:
        existing < 0
          ? [...tracked.messages, message]
          : tracked.messages.map((current, index) =>
              index === existing ? message : current,
            ),
    };
  }
  if (event.type === "message.delta") {
    const delta =
      typeof event.payload.delta === "string" ? event.payload.delta : "";
    const messageId = JSON.stringify(["assistant", event.turnId, event.itemId]);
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
        error: state.historyReadOnly
          ? undefined
          : failureKey(event.payload.code),
      },
      event.eventId,
      "executionError",
      "seeMessageForDetails",
      event.occurredAt,
    );
  }
  if (event.type === "approval.requested") {
    const payload = event.payload;
    const approval = {
      approvalId: String(payload.approvalId),
      kind: payload.kind as ConversationUiState["approvals"][number]["kind"],
      status: "requested" as const,
      canAccept: payload.canAccept === true,
      occurredAt: String(payload.occurredAt),
      expiresAt: String(payload.expiresAt),
      ...(typeof payload.command === "string"
        ? { command: payload.command }
        : {}),
      ...(typeof payload.cwd === "string" ? { cwd: payload.cwd } : {}),
      ...(typeof payload.target === "string" ? { target: payload.target } : {}),
      ...(typeof payload.reason === "string" ? { reason: payload.reason } : {}),
      responseState: "idle" as const,
    };
    return withActivity(
      {
        ...tracked,
        approvals: upsertApproval(tracked.approvals, approval),
      },
      event.eventId,
      "approvalRequested",
      "approvalNeedsDecision",
      event.occurredAt,
    );
  }
  if (event.type === "approval.resolved") {
    if (!approvalId || !knownApproval) return recorded;
    const existing = tracked.approvals.find(
      (candidate) => candidate.approvalId === approvalId,
    );
    if (!existing) return recorded;
    const decision =
      payloadDecision(event.payload.decision) ?? existing.decision;
    const status = event.payload
      .status as ConversationUiState["approvals"][number]["status"];
    const label =
      decision === "cancel" ? "approvalCancelled" : "approvalResolved";
    const detail =
      status === "unknown"
        ? "approvalResponseUnknown"
        : status === "failed"
          ? "approvalResponseFailed"
          : status === "expired"
            ? "approvalExpired"
            : decision === "accept"
              ? "approvalAccepted"
              : decision === "decline"
                ? "approvalDeclined"
                : decision === "cancel"
                  ? "approvalCancelledDetail"
                  : "approvalFinalized";
    return withActivity(
      {
        ...tracked,
        approvals: upsertApproval(tracked.approvals, {
          ...existing,
          status,
          ...(decision ? { decision } : {}),
          responseState: "idle",
        }),
      },
      event.eventId,
      label,
      detail,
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
        error: state.historyReadOnly
          ? undefined
          : failureKey(event.payload.code),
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
    const label = {
      "item.started": "itemStarted",
      "item.completed": "itemCompleted",
      "codex.notification": "codexNotification",
    } as const;
    return withActivity(
      tracked,
      event.eventId,
      label[event.type],
      undefined,
      event.occurredAt,
    );
  }
  return tracked;
}

function reduceConversation(
  state: ConversationUiState,
  action: ConversationAction,
): ConversationUiState {
  if (action.type === "runner_changed") return initialConversationState;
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
  if (action.type === "approval_response_requested") {
    return {
      ...state,
      approvals: state.approvals.map((approval) =>
        approval.approvalId === action.approvalId &&
        approval.status === "requested"
          ? { ...approval, responseState: "sending", decision: action.decision }
          : approval,
      ),
    };
  }
  if (action.type === "approval_response_result") {
    if (action.result.ok) return state;
    return {
      ...state,
      approvals: state.approvals.map((approval) =>
        approval.approvalId === action.approvalId &&
        approval.status === "requested"
          ? { ...approval, responseState: "failed" }
          : approval,
      ),
      error: failureKey(action.result.error?.code),
    };
  }
  if (action.type === "approval_response_transport_failed") {
    return {
      ...state,
      approvals: state.approvals.map((approval) =>
        approval.approvalId === action.approvalId &&
        approval.status === "requested"
          ? { ...approval, responseState: "unknown" }
          : approval,
      ),
      error: action.message,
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
        error: failureKey(result.error?.code),
      };
    const code = result.error?.code;
    const uncertain =
      code === "session_create_uncertain" || code === "command_failed";
    return {
      ...state,
      turnStatus: uncertain ? "start_unknown" : "idle",
      sessionCreationUnknown: uncertain,
      error: failureKey(result.error?.code),
    };
  }

  if (commandType === "session.open") {
    if (!result.ok || !result.sessionId || !result.threadId)
      return { ...state, error: failureKey(result.error?.code) };
    return {
      ...initialConversationState,
      sessionId: result.sessionId,
      threadId: result.threadId,
      historyReadOnly: result.readOnly === true,
      retiredSessionIds: remember(
        state.retiredSessionIds,
        state.sessionId,
        128,
      ).filter((id) => id !== result.sessionId),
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
      return { ...state, error: failureKey(result.error?.code) };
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
      error: failureKey(result.error?.code),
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
      return { ...state, error: failureKey(result.error?.code) };
    if (result.error?.code === "interrupt_failed")
      return {
        ...state,
        turnStatus: "running",
        error: failureKey(result.error.code),
      };
    if (result.error?.code === "no_active_turn")
      return {
        ...state,
        turnStatus: "idle",
        turnId: undefined,
        messages: finishStreaming(state.messages),
        error: failureKey(result.error.code),
      };
    return {
      ...state,
      turnStatus:
        state.turnStatus === "running"
          ? "interrupt_requested"
          : state.turnStatus,
      error: failureKey(result.error?.code),
    };
  }

  if (commandType === "approval.respond") return state;

  if (commandType === "session.close" && result.ok)
    return resetConversation(state, result.sessionId ?? state.sessionId);

  if (!result.ok) return { ...state, error: failureKey(result.error?.code) };
  return state;
}

function payloadDecision(
  value: unknown,
): "accept" | "decline" | "cancel" | undefined {
  return value === "accept" || value === "decline" || value === "cancel"
    ? value
    : undefined;
}

export function conversationReducer(
  state: ConversationUiState,
  action: ConversationAction,
): ConversationUiState {
  const next = reduceConversation(state, action);
  const failed =
    (action.type === "command_transport_failed" ||
      (action.type === "command_result" && !action.result.ok)) &&
    (action.commandType === "session.create" ||
      action.commandType === "turn.send");
  const confirmed =
    action.type === "runner_event" &&
    action.event.type === "turn.started" &&
    next.turnStatus === "running";
  if ((!failed && !confirmed) || (failed && state.turnStatus !== "starting"))
    return next;
  const last = next.messages.at(-1);
  if (!last || last.role !== "user") return next;
  const delivery = confirmed
    ? undefined
    : next.turnStatus === "start_unknown"
      ? "unknown"
      : "failed";
  return {
    ...next,
    messages: [...next.messages.slice(0, -1), { ...last, delivery }],
  };
}
