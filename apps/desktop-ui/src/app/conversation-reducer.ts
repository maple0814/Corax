import { signalFor } from "../features/notifications/projection.js";
import { projectMeter } from "../features/conversation/session-meter.js";
import { projectResume, refreshBinding } from "./binding-projection.js";
import { settledModel } from "../features/workbench/turn-model.js";
import { recentRun } from "../features/workbench/recent-run.js";
import { projectApproval } from "../features/workbench/approval-projection.js";
import {
  closeUserInputs,
  projectUserInput,
} from "../features/conversation/user-input-projection.js";
import { projectAgents } from "../features/workbench/agent-projection.js";
import { projectDiagram } from "../features/workbench/diagram-projection.js";
import { compactReceipt } from "../features/workbench/compact-receipt.js";
import { finishStreaming } from "../features/conversation/reply-outcome.js";
import {
  firstVisibleResponseMilliseconds,
  recordTurnStart,
  recordTurnTerminal,
  terminalTurnMilliseconds,
} from "../features/conversation/turn-timing.js";
import { projectStartDelivery } from "../features/conversation/start-delivery.js";
import {
  importedMessages,
  localSend,
  pendingRow,
  mismatchedStart,
} from "../features/conversation/imported-messages.js";
import { projectRun } from "../features/workbench/run-projection.js";
import { withMonitorNotice } from "../features/workbench/monitor-notice.js";
import { recordedContext } from "../features/workbench/recorded-context.js";
import { projectTurnUsage } from "../features/conversation/turn-usage.js";
import {
  acceptsAssessment,
  projectReporter,
} from "../features/workbench/reporter-projection.js";
import {
  isHandoffToolReceipt,
  isWorkflowAssessment,
  isWorkflowGraph,
  isWorkflowIssue,
  isRunFact,
  isPlanView,
  nextExecutorReturn,
  planWindow,
  isImportedHistory,
  mainRef,
  routePrompt,
  type CoraxEvent,
} from "@corax/protocol";
import { isCodexTurnFailureCode } from "@corax/protocol";
import { failureKey, type TranslationKey } from "../i18n/index.js";
import {
  closeUnconfirmed,
  prependActivity,
  projectActivity,
} from "../features/activity/projection.js";

import {
  initialConversationState,
  uncertainSend,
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

function remember(
  values: string[],
  value: string | undefined,
  limit: number,
): string[] {
  if (!value || values.includes(value)) return values;
  return [...values, value].slice(-limit);
}

function mergeTranscriptPage(
  state: ConversationUiState,
  action: Extract<ConversationAction, { type: "transcript_page" }>,
): ConversationUiState {
  const fromPage: ConversationMessage[] = action.page.messages
    .filter(
      (message) =>
        message.role !== "assistant" ||
        !message.replyTurnId ||
        !state.orchestrationTurnIds.includes(message.replyTurnId),
    )
    .map((message) => {
      let incomplete: ConversationMessage["incomplete"];
      if (message.incomplete === "stopped") incomplete = "replyStopped";
      if (message.incomplete === "failed") incomplete = "replyFailed";
      if (message.incomplete === "unconfirmed") incomplete = "replyUnconfirmed";
      return {
        id: message.id,
        role: message.role,
        text: message.text,
        firstSeq: message.firstSeq,
        ...(message.lastSeq === undefined ? {} : { lastSeq: message.lastSeq }),
        ...(message.replyTurnId === undefined
          ? {}
          : { replyTurnId: message.replyTurnId }),
        ...(message.imported ? { imported: true as const } : {}),
        ...(message.streaming ? { streaming: true as const } : {}),
        ...(incomplete ? { incomplete } : {}),
      };
    });
  const filtered =
    action.mode === "prepend"
      ? state.messages
      : state.messages.filter(
          (message) =>
            (message.firstSeq ?? 0) > action.page.throughSeq ||
            (message.lastSeq ?? 0) > action.page.throughSeq,
        );
  const current =
    filtered.length === state.messages.length &&
    filtered.every((message, index) => message === state.messages[index])
      ? state.messages
      : filtered;
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of fromPage) {
    const old = byId.get(message.id);
    byId.set(
      message.id,
      old &&
        (old.lastSeq ?? old.firstSeq ?? 0) >
          (message.lastSeq ?? message.firstSeq ?? 0)
        ? old
        : message,
    );
  }
  const messages = [...byId.values()].sort(
    (a, b) =>
      (a.firstSeq ?? Number.MAX_SAFE_INTEGER) -
        (b.firstSeq ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id),
  );
  const stableMessages =
    messages.length === current.length &&
    messages.every((message, index) => message === current[index])
      ? current
      : messages;
  return {
    ...state,
    messages: stableMessages,
    transcriptBeforeSeq: action.page.beforeSeq,
    transcriptComplete: action.page.complete,
    transcriptPageCount: state.transcriptPageCount + 1,
  };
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
  live = false,
): ConversationUiState {
  if (state.seenEventIds.includes(event.eventId)) return state;
  if (state.retiredSessionIds.includes(event.sessionId)) return state;
  // A live Runner can emit unrelated events before the selected conversation
  // is bound. Only the authoritative session.started event may resolve an
  // uncertain create; never let another session's first event claim the UI.
  if (live && !state.sessionId) {
    const pendingCreate =
      state.turnStatus === "starting" || state.sessionCreationUnknown;
    if (event.type !== "session.started" || !pendingCreate) return state;
  }
  if (state.sessionId && event.sessionId !== state.sessionId) return state;
  if (state.threadId && event.threadId && event.threadId !== state.threadId)
    return state;
  if (event.seq <= state.lastSequence) return state;
  const recorded = recordEvent(state, event);
  if (
    live &&
    event.type === "session.status" &&
    event.payload.reason === "native_resumed"
  )
    return projectResume(recorded, event);
  if (event.type === "diagram.created" || event.type === "diagram.reviewed")
    return projectDiagram(recorded, event);
  if (
    event.type === "attempt.steering" ||
    event.type === "agent.observed" ||
    (event.type === "item.completed" && isHandoffToolReceipt(event.payload))
  ) {
    const instances = projectAgents(state, event);
    const accepted = instances?.some(
      (r) =>
        r.role === "main" &&
        r.turn === event.turnId &&
        (r.observationSeq === event.seq || r.apiReceipt === event.payload),
    );
    return {
      ...recorded,
      instances,
      turnUsages: !accepted
        ? state.turnUsages
        : projectTurnUsage(state.turnUsages, event, state.settledTurnIds),
    };
  }
  if (
    (event.type === "history.imported" || event.type === "history.forked") &&
    isImportedHistory(event.payload)
  )
    return {
      ...recorded,
      importTruncated: state.importTruncated || event.payload.truncated,
      messages: [
        ...recorded.messages,
        ...importedMessages(event.eventId, event.payload).map((message) => ({
          ...message,
          firstSeq: event.seq,
        })),
      ],
    };
  if (
    event.type === "workflow.assessed" &&
    isWorkflowAssessment(event.payload)
  ) {
    if (!acceptsAssessment(state, event.payload)) return recorded;
    return {
      ...recorded,
      instances: projectReporter(state, event.payload, event),
      assessments: [...(state.assessments ?? []), event.payload].slice(-16),
    };
  }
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
    return projectRun(recorded, event, event.payload);
  if (event.type === "plan.invalid")
    return {
      ...recorded,
      invalidPlan: true,
      executorReturn: undefined,
      orchestrationPending: false,
      orchestrationTurnIds: remember(
        state.orchestrationTurnIds,
        event.turnId,
        64,
      ),
      messages: event.turnId
        ? state.messages.filter(
            (message) =>
              message.role !== "assistant" ||
              message.replyTurnId !== event.turnId,
          )
        : state.messages,
    };
  if (
    (event.type === "plan.revised" || event.type === "plan.reviewed") &&
    isPlanView(event.payload)
  ) {
    const view = event.payload;
    return {
      ...recorded,
      invalidPlan: false,
      executorReturn:
        event.type === "plan.revised"
          ? nextExecutorReturn(
              state.invalidPlan ? undefined : state.plans?.at(-1)?.revision,
              view.revision,
              event,
              state.executorReturn,
            )
          : state.executorReturn?.targetHash === view.revision.hash
            ? state.executorReturn
            : undefined,
      plans: [
        ...(state.plans ?? []).filter(
          (p) => p.revision.revisionId !== view.revision.revisionId,
        ),
        view,
      ].slice(-planWindow),
      orchestrationPending:
        event.type === "plan.revised" ? false : state.orchestrationPending,
      orchestrationTurnIds:
        event.type === "plan.revised"
          ? remember(state.orchestrationTurnIds, event.turnId, 64)
          : state.orchestrationTurnIds,
      messages:
        event.type === "plan.revised" && event.turnId
          ? state.messages.filter(
              (message) =>
                message.role !== "assistant" ||
                message.replyTurnId !== event.turnId,
            )
          : state.messages,
    };
  }
  if (event.type === "activity.updated")
    return projectActivity(recorded, event);

  const isTerminalEvent =
    event.type === "turn.completed" ||
    event.type === "turn.interrupted" ||
    event.type === "turn.failed";
  const isRunnerRestartEvent =
    event.type === "session.status" &&
    event.payload.status === "interrupted" &&
    event.payload.reason === "runner_restart";
  if (event.type === "approval.requested" || event.type === "approval.resolved")
    return projectApproval(recorded, event);
  if (
    event.type === "user_input.requested" ||
    event.type === "user_input.resolved" ||
    event.type === "user_input.delivery"
  )
    return projectUserInput(recorded, event);
  if (event.turnId && state.settledTurnIds.includes(event.turnId))
    return recorded;
  if (
    event.turnId &&
    state.turnId &&
    event.turnId !== state.turnId &&
    (isTerminalEvent ||
      event.type === "turn.started" ||
      event.type === "turn.starting" ||
      event.type === "turn.interrupt_requested" ||
      event.type === "message.delta")
  )
    return recorded;

  // An old start and its subsequent terminal must not settle a newer send.
  if (
    event.type === "turn.started" &&
    event.turnId &&
    event.payload.messageId !== undefined &&
    (state.turnStatus === "starting" || state.turnStatus === "start_unknown") &&
    mismatchedStart(state.messages, event.payload.messageId)
  ) {
    return {
      ...recorded,
      settledTurnIds: remember(state.settledTurnIds, event.turnId, 64),
    };
  }
  const tracked: ConversationUiState = {
    ...recorded,
    messages: compactReceipt(state, event),
    ...projectStartDelivery(state, event),
    instances: projectAgents(state, event),
    sessionId: state.sessionId ?? event.sessionId,
    threadId: event.threadId ?? state.threadId,
    turnId: event.turnId ?? state.turnId,
    lastSequence: recorded.lastSequence,
    seenEventIds: recorded.seenEventIds,
    orchestrationPending:
      event.type === "turn.started" && state.orchestrationPending
        ? false
        : state.orchestrationPending,
    orchestrationTurnIds:
      event.type === "turn.started" && state.orchestrationPending
        ? remember(state.orchestrationTurnIds, event.turnId, 64)
        : state.orchestrationTurnIds,
  };
  if (isTerminalEvent || isRunnerRestartEvent) {
    tracked.lastNativeSelection = settledModel(state, event);
    tracked.settledTurnIds = remember(
      state.settledTurnIds,
      isTerminalEvent ? event.turnId : (event.turnId ?? state.turnId),
      64,
    );
    tracked.activities = closeUnconfirmed(tracked.activities);
    tracked.userInputs = closeUserInputs(tracked, event.turnId);
    tracked.activeContext = undefined;
    tracked.context = state.activeContext;
    tracked.runs = [recentRun(state, event), ...state.runs].slice(0, 32);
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
        ...(event.payload.historySource === "corax"
          ? { continuation: "local" as const }
          : {}),
      },
      event.eventId,
      "threadOpened",
      "codexReadyForTurn",
      event.occurredAt,
    );
  }
  if (event.type === "session.status") {
    if (
      event.payload.reason === "claude_supervised" &&
      event.turnId &&
      event.turnId === state.turnId &&
      state.turnStatus === "running"
    )
      return { ...tracked, claudeSupervised: true };
    const status = event.payload.status;
    if (
      status === "interrupted" ||
      status === "failed" ||
      status === "closed"
    ) {
      tracked.userInputs = closeUserInputs(tracked);
      tracked.settledTurnIds = remember(
        state.settledTurnIds,
        event.turnId ?? state.turnId,
        64,
      );
    }
    if (status === "idle" && event.payload.reason === "history_rebuilt") {
      tracked.main = "codex";
      tracked.rebuiltAt = event.occurredAt;
      if (tracked.nativePersistence !== "persistent")
        tracked.nativePersistence = undefined;
    }
    if (status === "interrupted")
      return withActivity(
        {
          ...tracked,
          turnStatus: "interrupted",
          turnElapsedMilliseconds:
            tracked.turnElapsedMilliseconds +
            terminalTurnMilliseconds(
              tracked.turnTimings,
              state.turnId,
              event.occurredAt,
            ),
          turnId: undefined,
          turnTimings: recordTurnTerminal(
            tracked.turnTimings,
            state.turnId,
            event.seq,
            event.occurredAt,
            "interrupted",
          ),
          messages: finishStreaming(tracked.messages, tracked, event),
        },
        event.eventId,
        "sessionRecovered",
        "turnWasNotResumed",
        event.occurredAt,
      );
    if (status === "failed" || status === "closed")
      return {
        ...tracked,
        ...(status === "closed" ? { lastCloseEvent: event.eventId } : {}),
        activeContext: undefined,
        historyReadOnly:
          (status === "closed" && !state.continuation) || state.historyReadOnly,
        turnStatus: status === "failed" ? "failed" : "idle",
        turnElapsedMilliseconds:
          tracked.turnElapsedMilliseconds +
          (status === "failed"
            ? terminalTurnMilliseconds(
                tracked.turnTimings,
                state.turnId,
                event.occurredAt,
              )
            : 0),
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
    const context = recordedContext(event.payload);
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
    const existingTiming = event.turnId
      ? tracked.turnTimings.some((entry) => entry.turnId === event.turnId)
      : true;
    return withActivity(
      {
        ...tracked,
        context: state.activeContext,
        claudeSupervised: false,
        relayApproval:
          event.turnId &&
          (event.payload.runtime === "codex-relay" ||
            event.payload.runtime === "claude" ||
            event.payload.runtime === "antigravity" ||
            event.payload.runtime === "grok-build" ||
            event.payload.runtime === "gemini") &&
          event.payload.chatPermission &&
          event.payload.chatPermission !== "read-only"
            ? { turnId: event.turnId, runtime: event.payload.runtime }
            : undefined,
        turnStatus: "running",
        turnCount: tracked.turnCount + (existingTiming ? 0 : 1),
        turnTimings: event.turnId
          ? recordTurnStart(
              tracked.turnTimings,
              event.turnId,
              event.seq,
              event.occurredAt,
              typeof event.payload.nativeThread === "string"
                ? event.payload.nativeThread
                : undefined,
              typeof event.payload.retryOf === "string" &&
                typeof event.payload.messageId === "string"
                ? event.payload.messageId
                : undefined,
              typeof event.payload.messageId === "string"
                ? event.payload.messageId
                : undefined,
            )
          : tracked.turnTimings,
        sessionCreationUnknown: false,
      },
      event.eventId,
      "turnStarted",
      event.payload.nativeMode === "compact"
        ? "compactRunning"
        : "workingInWorkspace",
      event.occurredAt,
    );
  }
  if (event.type === "message.created") {
    const messageId = String(event.payload.messageId);
    const messageText = String(event.payload.text);
    const existing = tracked.messages.findIndex(
      (message) => message.id === messageId && localSend(message),
    );
    const message: ConversationMessage = {
      id: messageId,
      role: "user",
      text: messageText,
      firstSeq: event.seq,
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
    if (event.turnId && state.orchestrationTurnIds.includes(event.turnId))
      return tracked;
    const delta =
      typeof event.payload.delta === "string" ? event.payload.delta : "";
    const isPublicProgress = event.payload.publicProgress === true;
    const firstResponseMilliseconds =
      delta &&
      !isPublicProgress &&
      event.turnId &&
      !tracked.firstResponseTurnIds.includes(event.turnId)
        ? firstVisibleResponseMilliseconds(
            tracked.turnTimings,
            event.turnId,
            event.occurredAt,
          )
        : undefined;
    const firstResponseTurnIds =
      firstResponseMilliseconds === undefined || !event.turnId
        ? tracked.firstResponseTurnIds
        : [...tracked.firstResponseTurnIds, event.turnId].slice(-256);
    const firstResponseCount =
      tracked.firstResponseCount +
      (firstResponseMilliseconds === undefined ? 0 : 1);
    const firstResponseTotalMilliseconds =
      tracked.firstResponseTotalMilliseconds + (firstResponseMilliseconds ?? 0);
    if (isPublicProgress) {
      if (!event.turnId || !event.itemId || !delta) return tracked;
      const id = JSON.stringify([
        "public-progress",
        event.turnId,
        event.itemId,
      ]);
      const previous = tracked.progress.find((entry) => entry.id === id);
      const progress = previous
        ? tracked.progress.map((entry) =>
            entry.id === id
              ? {
                  ...entry,
                  text: entry.text + delta,
                  lastSeq: event.seq,
                }
              : entry,
          )
        : [
            ...tracked.progress,
            {
              id,
              turnId: event.turnId,
              itemId: event.itemId,
              firstSeq: event.seq,
              lastSeq: event.seq,
              text: delta,
            },
          ];
      return {
        ...tracked,
        firstResponseTurnIds,
        firstResponseCount,
        firstResponseTotalMilliseconds,
        turnStatus:
          tracked.turnStatus === "start_unknown"
            ? "running"
            : tracked.turnStatus,
        progress,
      };
    }
    const messageId = JSON.stringify(["assistant", event.turnId, event.itemId]);
    const messageIndex = tracked.messages.findIndex(
      (message) =>
        !message.imported &&
        message.id === messageId &&
        message.role === "assistant",
    );
    const messages =
      messageIndex >= 0
        ? tracked.messages.map((message, index) =>
            index === messageIndex
              ? {
                  ...message,
                  text: message.text + delta,
                  lastSeq: event.seq,
                  streaming: true,
                }
              : message,
          )
        : [
            ...tracked.messages,
            {
              id: messageId,
              role: "assistant" as const,
              firstSeq: event.seq,
              lastSeq: event.seq,
              replyTurnId: event.turnId,
              text: delta,
              streaming: true,
            },
          ];
    return {
      ...tracked,
      firstResponseTurnIds,
      firstResponseCount,
      firstResponseTotalMilliseconds,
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
        turnElapsedMilliseconds:
          tracked.turnElapsedMilliseconds +
          terminalTurnMilliseconds(
            tracked.turnTimings,
            event.turnId,
            event.occurredAt,
          ),
        turnId: undefined,
        turnTimings: recordTurnTerminal(
          tracked.turnTimings,
          event.turnId,
          event.seq,
          event.occurredAt,
          "interrupted",
        ),
        messages: finishStreaming(tracked.messages, tracked, event),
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
        turnElapsedMilliseconds:
          tracked.turnElapsedMilliseconds +
          terminalTurnMilliseconds(
            tracked.turnTimings,
            event.turnId,
            event.occurredAt,
          ),
        main: mainRef(event.payload.main) ? event.payload.main : tracked.main,
        turnId: undefined,
        turnTimings: recordTurnTerminal(
          tracked.turnTimings,
          event.turnId,
          event.seq,
          event.occurredAt,
          "completed",
        ),
        messages: finishStreaming(tracked.messages),
      },
      event.eventId,
      "turnComplete",
      event.payload.nativeMode === "compact"
        ? "compactDone"
        : "responseReceived",
      event.occurredAt,
    );
  }
  if (event.type === "turn.failed") {
    return withActivity(
      {
        ...tracked,
        turnStatus: "failed",
        turnElapsedMilliseconds:
          tracked.turnElapsedMilliseconds +
          terminalTurnMilliseconds(
            tracked.turnTimings,
            event.turnId,
            event.occurredAt,
          ),
        turnId: undefined,
        turnTimings: recordTurnTerminal(
          tracked.turnTimings,
          event.turnId,
          event.seq,
          event.occurredAt,
          "failed",
          {
            retry: live ? actionRetry(event.payload) : undefined,
            failure:
              event.payload.code === "compact_unconfirmed"
                ? "compactUnknown"
                : failureKey(event.payload.code),
          },
        ),
        messages: finishStreaming(tracked.messages, tracked, event),
        error: state.historyReadOnly
          ? undefined
          : event.payload.code === "compact_unconfirmed"
            ? "compactUnknown"
            : failureKey(event.payload.code),
      },
      event.eventId,
      "executionError",
      event.payload.main === "codex" &&
        isCodexTurnFailureCode(event.payload.code)
        ? failureKey(event.payload.code)
        : "seeMessageForDetails",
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
  if (action.type === "meter_paused")
    return state.meter?.sampling
      ? {
          ...state,
          meter: { ...state.meter, sampling: undefined },
        }
      : state;
  if (action.type === "runner_changed") return initialConversationState;
  if (action.type === "transcript_page")
    return mergeTranscriptPage(state, action);
  if (action.type === "reset") return resetConversation(state);
  if (action.type === "clear_error") return { ...state, error: undefined };
  if (action.type === "binding_notice") return refreshBinding(state, action);
  if (action.type === "readonly_access") {
    if (
      !state.historyReadOnly ||
      state.selectionBlocked ||
      state.sessionId !== action.sessionId ||
      state.threadId !== action.threadId
    )
      return state;
    return {
      ...state,
      continuation: action.continuation,
      rebuildPending: action.rebuildPending,
      ...(action.rebuildPending ? { nativePersistence: undefined } : {}),
      error:
        state.error === "nativeRebuildNeeded" &&
        action.continuation !== "rebuild"
          ? undefined
          : state.error,
    };
  }
  if (action.type === "send_requested") {
    return {
      ...state,
      messages: [
        ...state.messages,
        { ...action.message, firstSeq: state.lastSequence + 1 },
      ],
      pendingLocalSend: undefined,
      confirmedMessageId: undefined,
      turnStatus: "starting",
      orchestrationPending: routePrompt(action.message.text) === "orchestrate",
      error: undefined,
    };
  }
  if (
    action.type === "approval_response_requested" ||
    action.type === "approval_response_result" ||
    action.type === "approval_response_transport_failed"
  ) {
    const approval = state.approvals.find(
      (a) => a.approvalId === action.approvalId,
    );
    if (!approval || approval.status !== "requested") return state;
    if (action.type === "approval_response_requested") {
      if (
        approval.turnId !== state.turnId ||
        approval.responseState === "sending" ||
        approval.responseState === "unknown"
      )
        return state;
      return {
        ...state,
        approvals: state.approvals.map((a) =>
          a !== approval
            ? a
            : { ...a, responseState: "sending", decision: action.decision },
        ),
      };
    }
    if (
      approval.responseState !== "sending" ||
      (action.type === "approval_response_result" && action.result.ok)
    )
      return state;
    const lost = action.type === "approval_response_transport_failed";
    return {
      ...state,
      approvals: state.approvals.map((a) =>
        a !== approval
          ? a
          : { ...a, responseState: lost ? "unknown" : "failed" },
      ),
      error:
        approval.turnId !== state.turnId
          ? state.error
          : lost
            ? action.message
            : failureKey(action.result.error?.code),
    };
  }
  if (action.type === "runner_event") {
    const next = applyEvent(state, action.event, action.live);
    if (next.lastSequence !== state.lastSequence) {
      const meter = projectMeter(
        state,
        next,
        action.event,
        !!action.live && action.direct !== false,
      );
      if (meter) next.meter = meter;
      if (action.live && action.direct === true) {
        const signal = signalFor(state, next, action.event);
        if (signal)
          next.desktopSignals = [...(state.desktopSignals ?? []), signal].slice(
            -32,
          );
      }
    }
    return action.live && action.direct !== false
      ? withMonitorNotice(state, next, action.event)
      : next;
  }
  if (action.type === "command_transport_failed") {
    if (
      action.commandType === "turn.send" &&
      state.confirmedMessageId &&
      (state.turnStatus === "running" ||
        state.turnStatus === "interrupt_requested" ||
        TERMINAL_TURN_STATUSES.has(state.turnStatus))
    )
      return state;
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
        nativePersistence: result.nativePersistence,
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
      return {
        ...state,
        ...(!state.sessionId
          ? { historyReadOnly: true, selectionBlocked: true }
          : {}),
        error: "historyOpenRefused",
      };
    return {
      ...initialConversationState,
      sessionId: result.sessionId,
      threadId: result.threadId,
      historyReadOnly: result.readOnly === true,
      continuation: result.continuation,
      nativePersistence: result.nativePersistence,
      rebuildPending: result.rebuildPending,
      retiredSessionIds: remember(
        state.retiredSessionIds,
        state.sessionId,
        128,
      ).filter((id) => id !== result.sessionId),
    };
  }

  if (commandType === "turn.send") {
    if (result.ok) {
      // The native start event is authoritative. A delayed command result must
      // not replace its turn while a stop is being acknowledged (or after a
      // terminal event has already settled it).
      if (
        state.confirmedMessageId &&
        (state.turnStatus === "running" ||
          state.turnStatus === "interrupt_requested" ||
          TERMINAL_TURN_STATUSES.has(state.turnStatus))
      )
        return state;
      const isTerminal = TERMINAL_TURN_STATUSES.has(state.turnStatus);
      return {
        ...state,
        sessionId: result.sessionId ?? state.sessionId,
        continuation: state.continuation === "local" ? "local" : "live",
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
      state.turnStatus === "interrupt_requested" ||
      TERMINAL_TURN_STATUSES.has(state.turnStatus)
    ) {
      // A matching start is stronger evidence than the delayed command result.
      if (state.confirmedMessageId) return state;
      return { ...state, error: failureKey(result.error?.code) };
    }
    const code = result.error?.code;
    const rebuild =
      state.turnStatus === "starting" &&
      state.sessionId !== undefined &&
      result.sessionId === state.sessionId &&
      (code === "native_invalid" || code === "rebuild_required");
    const uncertain = uncertainSend(code);
    return {
      ...state,
      ...(rebuild
        ? { continuation: "rebuild" as const, historyReadOnly: true }
        : {}),
      turnStatus: uncertain
        ? "start_unknown"
        : state.turnStatus === "starting"
          ? "idle"
          : state.turnStatus,
      ...(code === "session_not_found" &&
      state.sessionId &&
      (!result.sessionId || result.sessionId === state.sessionId)
        ? {
            historyReadOnly: true,
            selectionBlocked: true,
            continuation: undefined,
          }
        : {}),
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
    next !== state &&
    next.turnId === action.event.turnId &&
    next.turnStatus === "running";
  if ((!failed && !confirmed) || (failed && state.turnStatus !== "starting"))
    return next;
  const index = pendingRow(next.messages);
  const last = next.messages[index];
  if (!last) return next;
  if (confirmed && action.event.payload.messageId !== last.id) return next;
  const delivery = confirmed
    ? undefined
    : next.turnStatus === "start_unknown"
      ? "unknown"
      : "failed";
  return {
    ...next,
    ...(confirmed
      ? {
          confirmedMessageId: last.id,
          ...(last.delivery === "unknown" && next.error === "sendUnknown"
            ? { error: undefined }
            : {}),
        }
      : {}),
    messages: next.messages.map((message, i) =>
      i === index ? { ...last, delivery } : message,
    ),
  };
}

function actionRetry(payload: Record<string, unknown>) {
  if (
    typeof payload.retryMessageId === "string" &&
    mainRef(payload.main) &&
    payload.main !== "codex"
  )
    return { messageId: payload.retryMessageId, main: payload.main };
}
