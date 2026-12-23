import type {
  ActivityItem,
  ApprovalDecision,
  ApprovalKind,
  ApprovalStatus,
  CoraxCommandResultEnvelope,
  CoraxEvent,
  ContextAudit,
} from "@corax/protocol";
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
  delivery?: "failed" | "unknown";
};

export type ConversationActivity = {
  id: string;
  label: TranslationKey;
  detail?: TranslationKey;
  occurredAt: string;
  execution?: {
    turnId: string;
    itemId: string;
    tool: Extract<ActivityItem, { kind: "command" | "file" }>;
    output: string;
    truncated: boolean;
  };
};

export type ApprovalResponseState = "idle" | "sending" | "unknown" | "failed";

export type ConversationApproval = {
  approvalId: string;
  kind: ApprovalKind;
  status: ApprovalStatus;
  canAccept: boolean;
  occurredAt: string;
  expiresAt: string;
  decision?: ApprovalDecision;
  command?: string;
  cwd?: string;
  target?: string;
  reason?: string;
  responseState: ApprovalResponseState;
};

export type ConversationUiState = {
  assessments?: import("@corax/protocol").WorkflowAssessment[];
  workflowIssues?: import("@corax/protocol").WorkflowIssue[];
  workflows?: import("@corax/protocol").WorkflowGraph[];
  facts?: import("@corax/protocol").RunFact[];
  plans?: import("@corax/protocol").PlanView[];
  invalidPlan?: boolean;
  sessionId?: string;
  threadId?: string;
  historyReadOnly: boolean;
  context?: ContextAudit;
  activeContext?: ContextAudit;
  runs: {
    status: "completed" | "interrupted" | "failed";
    sequence: number;
    occurredAt: string;
    context?: ContextAudit;
  }[];
  turnId?: string;
  turnStatus: TurnUiStatus;
  sessionCreationUnknown: boolean;
  messages: ConversationMessage[];
  activities: ConversationActivity[];
  approvals: ConversationApproval[];
  error?: TranslationKey;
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
  | "session.close"
  | "session.open";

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
  | { type: "runner_changed" }
  | { type: "clear_error" }
  | { type: "reset" };

export const initialConversationState: ConversationUiState = {
  historyReadOnly: false,
  runs: [],
  turnStatus: "idle",
  sessionCreationUnknown: false,
  messages: [],
  activities: [],
  approvals: [],
  lastSequence: 0,
  seenEventIds: [],
  retiredSessionIds: [],
  settledTurnIds: [],
};
