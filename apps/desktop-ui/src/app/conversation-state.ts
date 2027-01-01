import type {
  ActivityItem,
  ApprovalDecision,
  ApprovalEventPayload,
  CoraxCommandResultEnvelope,
  CoraxEvent,
  UserInputAnswers,
  UserInputQuestion,
} from "@corax/protocol";
import type { RecordedContext } from "../features/workbench/recorded-context.js";
import type { RecentRun } from "../features/workbench/recent-run.js";
import type { TranslationKey } from "../i18n/index.js";
import type { ConversationTurnUsage } from "../features/conversation/turn-usage.js";

export type TurnUiStatus =
  | "idle"
  | "starting"
  | "running"
  | "interrupt_requested"
  | "start_unknown"
  | "completed"
  | "interrupted"
  | "failed";

export function uncertainSend(code?: string) {
  return (
    code === "turn_start_uncertain" ||
    code === "turn_state_unknown" ||
    code === "command_failed" ||
    code === "turn_active"
  );
}

export type ConversationMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  firstSeq?: number;
  lastSeq?: number;
  readonly imported?: true;
  streaming?: boolean;
  readonly replyTurnId?: string;
  incomplete?: "replyStopped" | "replyFailed" | "replyUnconfirmed";
  delivery?: "failed" | "unknown";
  compaction?: {
    turn: string;
    label: "compactRunning" | "compactDone" | "compactUnknown" | "turnStopped";
  };
};

export type ConversationActivity = {
  id: string;
  label: TranslationKey;
  detail?: TranslationKey;
  occurredAt: string;
  execution?: {
    turnId: string;
    itemId: string;
    firstSeq: number;
    statusSeq: number;
    startedAt?: string;
    endedAt?: string;
    tool: Exclude<ActivityItem, { kind: "output" | "diagnostic" }>;
    output: string;
    truncated: boolean;
  };
};

export type ConversationProgress = {
  id: string;
  turnId: string;
  itemId: string;
  firstSeq: number;
  lastSeq: number;
  text: string;
};

export type ConversationTurnTiming = {
  turnId: string;
  firstSeq: number;
  startedAt: string;
  terminalSeq?: number;
  failure?: TranslationKey;
  nativeThread?: string;
  retry?: { messageId: string; main: string };
  retryMessageId?: string;
  requestMessageId?: string;
  endedAt?: string;
  outcome?: "completed" | "interrupted" | "failed";
};

export type ApprovalResponseState = "idle" | "sending" | "unknown" | "failed";

export type ConversationApproval = ApprovalEventPayload & {
  turnId?: string;
  itemId?: string;
  responseState: ApprovalResponseState;
};

export type ConversationUserInput = {
  inputId: string;
  turnId: string;
  itemId: string;
  questions: UserInputQuestion[];
  status: "pending" | "answered" | "expired" | "failed";
  answers?: UserInputAnswers;
  delivery?: "pending" | "sent" | "unknown";
};

export type ConversationUiState = {
  attemptActions?: ReadonlyMap<
    string,
    import("../features/workbench/run-stop.js").StopStatus
  >;
  runStop?: import("../features/workbench/run-stop.js").StopStatus;
  monitorNotice?:
    | { eventId: string; kind: "run" }
    | { eventId: string; kind: "child"; instanceKey: string };
  implementations?: import("@corax/protocol").Implementation[];
  opinions?: import("@corax/protocol").Opinion[];
  meter?: import("../features/conversation/session-meter.js").SessionMeter;
  instances?: import("../features/workbench/agent-projection.js").Instance[];
  assessments?: import("@corax/protocol").WorkflowAssessment[];
  workflowIssues?: import("@corax/protocol").WorkflowIssue[];
  workflows?: import("@corax/protocol").WorkflowGraph[];
  comparisonBases?: {
    runId: string;
    revisionId: string;
    previous: Pick<
      import("@corax/protocol").WorkflowGraph,
      "runId" | "revisionId" | "hash"
    >;
  }[];
  facts?: import("@corax/protocol").RunFact[];
  activeRun?: import("@corax/protocol").RunFact;
  runGaps?: string[];
  plans?: import("@corax/protocol").PlanView[];
  executorReturn?: import("@corax/protocol").ExecutorReturn;
  invalidPlan?: boolean;
  sessionId?: string;
  threadId?: string;
  historyReadOnly: boolean;
  selectionBlocked?: boolean;
  importTruncated?: boolean;
  rebuiltAt?: string;
  rebuildPending?: true;
  lastCloseEvent?: string;
  main?: string;
  lastNativeSelection?: import("@corax/protocol").ModelSelection;
  continuation?: import("@corax/protocol").Continuation;
  nativePersistence?: CoraxCommandResultEnvelope["nativePersistence"];
  context?: RecordedContext;
  activeContext?: RecordedContext;
  runs: RecentRun[];
  orchestrationPending?: boolean;
  orchestrationTurnIds: string[];
  turnId?: string;
  claudeSupervised?: boolean;
  relayApproval?: {
    turnId: string;
    runtime: "codex-relay" | "claude" | "gemini" | "antigravity" | "grok-build";
  };
  turnStatus: TurnUiStatus;
  turnCount: number;
  turnElapsedMilliseconds: number;
  firstResponseCount: number;
  firstResponseTotalMilliseconds: number;
  firstResponseTurnIds: string[];
  toolCallCount: number;
  recordedToolItemKeys: string[];
  toolDurationMilliseconds: number;
  turnTimings: ConversationTurnTiming[];
  turnUsages: ConversationTurnUsage[];
  sessionCreationUnknown: boolean;
  confirmedMessageId?: string;
  pendingLocalSend?: { id: string; starting: boolean };
  messages: ConversationMessage[];
  transcriptBeforeSeq?: number;
  transcriptComplete?: boolean;
  transcriptPageCount: number;
  progress: ConversationProgress[];
  activities: ConversationActivity[];
  approvals: ConversationApproval[];
  userInputs: ConversationUserInput[];
  turnApprovals?: { turnId: string; ids: string[] };
  error?: TranslationKey;
  desktopSignals?: import("../features/notifications/projection.js").Signal[];
  lastSequence: number;
  seenEventIds: string[];
  retiredSessionIds: string[];
  settledTurnIds: string[];
};

export type RunnerCommandType =
  | "session.create"
  | "turn.send"
  | "turn.interrupt"
  | "approval.respond"
  | "user_input.respond"
  | "session.close"
  | "session.open";

export type ConversationAction =
  | { type: "send_requested"; message: ConversationMessage }
  | {
      type: "runner_event";
      event: CoraxEvent;
      live?: boolean;
      direct?: boolean;
    }
  | {
      type: "command_result";
      commandType: RunnerCommandType;
      result: CoraxCommandResultEnvelope;
    }
  | {
      type: "command_transport_failed";
      commandType: RunnerCommandType;
      message: TranslationKey;
    }
  | {
      type: "approval_response_requested";
      approvalId: string;
      decision: ApprovalDecision;
    }
  | {
      type: "approval_response_result";
      approvalId: string;
      result: CoraxCommandResultEnvelope;
    }
  | {
      type: "approval_response_transport_failed";
      approvalId: string;
      message: TranslationKey;
    }
  | {
      type: "binding_notice";
      continuation?: "local" | "resume" | "live";
      sessionId: string;
      threadId: string;
      nativePersistence: CoraxCommandResultEnvelope["nativePersistence"];
    }
  | {
      type: "readonly_access";
      sessionId: string;
      threadId: string;
      continuation: "replay" | "rebuild" | undefined;
      rebuildPending?: true;
    }
  | { type: "meter_paused" }
  | { type: "runner_changed" }
  | {
      type: "transcript_page";
      mode: "replace" | "prepend";
      page: import("@corax/protocol").TranscriptPage;
    }
  | { type: "clear_error" }
  | { type: "reset" };

export const initialConversationState: ConversationUiState = {
  historyReadOnly: false,
  runs: [],
  orchestrationTurnIds: [],
  turnStatus: "idle",
  turnCount: 0,
  turnElapsedMilliseconds: 0,
  firstResponseCount: 0,
  firstResponseTotalMilliseconds: 0,
  firstResponseTurnIds: [],
  toolCallCount: 0,
  recordedToolItemKeys: [],
  toolDurationMilliseconds: 0,
  turnTimings: [],
  turnUsages: [],
  sessionCreationUnknown: false,
  messages: [],
  transcriptComplete: false,
  transcriptPageCount: 0,
  progress: [],
  activities: [],
  approvals: [],
  userInputs: [],
  lastSequence: 0,
  seenEventIds: [],
  retiredSessionIds: [],
  settledTurnIds: [],
};
