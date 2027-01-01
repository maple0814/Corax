export * from "./managed.js";
import {
  isRuntimeResources,
  type RuntimeResource,
  type ResourceControl,
} from "./managed.js";
import { isProviderId as validGeneration } from "./model-ref.js";
import {
  isDeskRequest,
  isDeskResult,
  type DeskCommand,
  type DeskResult,
} from "./desk-actions.js";
export * from "./desk-actions.js";
export * from "./studio.js";
import { isMaterials, type ContextReference } from "./materials.js";
export * from "./materials.js";
import { isIdentifier } from "./identifier.js";
import {
  isSessionMarks,
  isInboxSummary,
  pinLimit,
  type SessionMarks,
  type SessionShelf,
} from "./session-organization.js";
export * from "./session-organization.js";
import { isSessionPage, isSessionCursor } from "./session-page.js";
export * from "./session-page.js";
import {
  isTranscriptCommand,
  isTranscriptPage,
  type TranscriptCommand,
  type TranscriptPage,
} from "./transcript-history.js";
export * from "./transcript-history.js";
import {
  isMessageSearchCommand,
  isMessageSearchPage,
} from "./message-search.js";
export * from "./message-search.js";
export { isIdentifier, MAX_PROTOCOL_ID_LENGTH } from "./identifier.js";
import { isStartOutcome } from "./continuity.js";
import {
  isImplementation,
  isOpinion,
  isDiagramCommand,
  isDiagramSnapshot,
  type DiagramSnapshot,
  type DiagramCommand,
} from "./implementation.js";
export * from "./implementation.js";
import { isSourceDiff, type SourceDiff } from "./source-diff.js";
export * from "./source-diff.js";
import { isInspection, type Inspection } from "./inspection.js";
export * from "./inspection.js";
export * from "./diagram-layout.js";
import { isAdjustment, type Adjustment } from "./adjustment.js";
export * from "./adjustment.js";
import { isObservation } from "./observation.js";
export * from "./observation.js";
import { isApiResponseReceipt } from "./api-observation.js";
export * from "./api-observation.js";
import { isRemoteRef, remoteAgent, remoteModel } from "./model-ref.js";
import {
  routePrompt,
  mainRef,
  isHandoffCommand,
  isHandoff,
  handoffTool,
  validHandoffToolEvent,
  allowsHandoffTool,
  type HandoffCommand,
  type Handoff,
} from "./agent-routing.js";
export * from "./agent-routing.js";
export * from "./codex-turn-failure.js";
import {
  isPolicyCommand,
  isAgentPolicy,
  type AgentPolicy,
  type PolicyCommand,
} from "./policy.js";
export * from "./policy.js";
import {
  isAgentProfile,
  type AgentBinding,
  type AgentProfile,
  type WorkbenchCommand,
} from "./workbench.js";
export * from "./workbench.js";
import {
  isChatPermission,
  isCodexRelayInstance,
  isChatPermissionMode,
  isTurnPermission,
  type ChatPermission,
} from "./chat-permission.js";
export * from "./chat-permission.js";
import {
  isContinuityCommand,
  isImportedHistory,
  isRebuiltHistory,
  validContinuityResult,
  type Continuation,
  type NativePreview,
  type RebuildPreview,
  type ContinuityCommand,
} from "./continuity.js";
export * from "./continuity.js";
export * from "./result-target.js";
import {
  isAgentAuthCommand,
  isAgentAuthStatus,
  type AgentAuthCommand,
  type AgentAuthStatus,
} from "./agent-auth.js";
export * from "./agent-auth.js";
import {
  isProviderName,
  isProviderProbe,
  isProviderDiscovery,
  isProviderCommand,
  isProviderSettings,
  type ProviderDiscovery,
  type ProviderProbe,
  type ProviderCommand,
  type ProviderSettings,
} from "./providers.js";
export * from "./providers.js";
export * from "./model-routing.js";
import {
  isChannelCommand,
  isChannelResult,
  type ChannelCommand,
  type ChannelResult,
} from "./channels.js";
export * from "./channels.js";
export * from "./model-agent.js";
export * from "./model-ref.js";
import {
  isWorkflowAssessment,
  isWorkflowGraph,
  isWorkflowIssue,
} from "./workflow.js";
export * from "./workflow.js";
import {
  isExtensionCommand,
  isExtensionReport,
  type ExtensionCommand,
  type ExtensionReport,
} from "./extensions.js";
export * from "./extensions.js";
import {
  isMemoryCommand,
  isMemoryRecord,
  type MemoryCommand,
  type MemoryRecord,
} from "./memory.js";
export * from "./memory.js";
import { isRunFact, isRunCommand, type RunCommand } from "./execution.js";
export * from "./steering.js";
import {
  isSteerCommand,
  isSteeringReceipt,
  type SteerCommand,
} from "./steering.js";
export * from "./execution.js";
import {
  isPlanView,
  isReviewDecision,
  planId,
  digestText,
  type ReviewDecision,
} from "./plan.js";
export * from "./plan.js";
import { isContextAudit, isContextMemoryScopes } from "./context.js";
import { isActivityItem } from "./activity.js";
export * from "./activity.js";
export * from "./context.js";
import { isStorageInfo, isStorageClearResult } from "./storage.js";
export * from "./storage.js";
import { isUserInputAnswers, isUserInputEventPayload } from "./user-input.js";
export * from "./user-input.js";
import {
  isGitBranch,
  isNativeModel,
  isModelSelection,
  isModelCatalog,
  type ModelOption,
  type ModelSelection,
} from "./composer.js";
export * from "./composer.js";
export const CORAX_VERSION = "0.9.0" as const;
export const CORAX_PROTOCOL_VERSION = 1 as const;
export const MAX_COMMAND_TEXT_BYTES = 64 * 1024;
export const MAX_SESSION_TITLE_LENGTH = 160;

export function normalizeSessionTitle(input: string): string {
  const cleaned = input
    .replace(/[\p{Cc}\p{Bidi_Control}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  let result = "";
  for (const point of cleaned) {
    if (result.length + point.length > MAX_SESSION_TITLE_LENGTH) break;
    result += point;
  }
  return result;
}

export function isSessionTitle(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_SESSION_TITLE_LENGTH &&
    normalizeSessionTitle(value) === value
  );
}

export const MAX_APPROVAL_TEXT_LENGTH = 8_192;
export const MAX_REPLAY_EVENTS = 256;
export const MAX_REPLAY_BYTES = 512 * 1024;

export type ApprovalKind =
  "command" | "file_change" | "app_access" | "claude_tool" | "native_tool";
export type ApprovalDecision = "accept" | "decline" | "cancel";
export type ApprovalStatus =
  "requested" | "responded" | "expired" | "cancelled" | "failed" | "unknown";
export type SessionStatus =
  | "idle"
  | "starting"
  | "start_unknown"
  | "running"
  | "interrupt_requested"
  | "interrupted"
  | "failed"
  | "closed";
export type BoardRun = {
  version: 1;
  turn: string;
  firstSeq: number;
  main: string;
  model: string | null;
  stationName?: string;
  start: string;
  updated: string;
  state: "completed" | "interrupted" | "failed" | "unknown";
};
export function isBoardRun(x: unknown): x is BoardRun {
  if (
    !isRecord(x) ||
    x.version !== 1 ||
    Object.keys(x).length !== 8 + Number(x.stationName !== undefined) ||
    !isIdentifier(x.turn) ||
    !Number.isSafeInteger(x.firstSeq) ||
    Number(x.firstSeq) < 1 ||
    typeof x.start !== "string" ||
    typeof x.updated !== "string" ||
    ![x.start, x.updated].every(
      (t) => t.length <= 40 && Number.isFinite(Date.parse(t)),
    ) ||
    !(
      x.state === "completed" ||
      x.state === "interrupted" ||
      x.state === "failed" ||
      x.state === "unknown"
    )
  )
    return false;
  return x.main === "codex"
    ? (x.model === null || isNativeModel(x.model)) &&
        x.stationName === undefined
    : isRemoteRef(x.main) &&
        remoteModel(x.main) === x.model &&
        (x.stationName === undefined || isProviderName(x.stationName));
}
export type SessionSummary = {
  boardRun?: BoardRun;
  marks?: SessionMarks;
  inbox?: import("./session-organization.js").InboxSummary;
  hasDraft?: boolean;
  unreadSeq?: number;
  id: string;
  threadId: string;
  workspace: string;
  status: SessionStatus;
  createdAt: string;
  updatedAt: string;
  title?: string;
};
export type ApprovalEventPayload = {
  approvalId: string;
  kind: ApprovalKind;
  status: ApprovalStatus;
  canAccept: boolean;
  /** Exact actions the current native callback offers, intersected with local scope. */
  availableDecisions?: ApprovalDecision[];
  onlyDecision?: "decline" | "cancel";
  occurredAt: string;
  expiresAt: string;
  decision?: ApprovalDecision;
  command?: string;
  cwd?: string;
  target?: string;
  reason?: string;
};

export type CoraxEventType =
  | "diagram.created"
  | "diagram.reviewed"
  | "agent.observed"
  | "history.forked"
  | "history.imported"
  | "workflow.assessed"
  | "workflow.unavailable"
  | "workflow.graph"
  | "attempt.steering"
  | "run.fact"
  | "plan.revised"
  | "plan.reviewed"
  | "plan.invalid"
  | "runner.ready"
  | "runner.error"
  | "runner.exited"
  | "session.started"
  | "session.status"
  | "turn.starting"
  | "turn.started"
  | "turn.interrupt_requested"
  | "turn.completed"
  | "turn.failed"
  | "turn.interrupted"
  | "message.created"
  | "message.delta"
  | "item.started"
  | "item.completed"
  | "activity.updated"
  | "codex.notification"
  | "approval.requested"
  | "approval.resolved"
  | "user_input.requested"
  | "user_input.resolved"
  | "user_input.delivery";

export type CoraxEvent = {
  version: typeof CORAX_PROTOCOL_VERSION;
  eventId: string;
  seq: number;
  /** Global sequence of the previous committed event in this session (0 for the first). */
  previousSessionSeq?: number;
  type: CoraxEventType;
  sessionId: string;
  threadId?: string;
  turnId?: string;
  itemId?: string;
  occurredAt: string;
  payload: Record<string, unknown>;
};

export type CoraxCommand =
  | DiagramCommand
  | Adjustment
  | PolicyCommand
  | HandoffCommand
  | ContinuityCommand
  | WorkbenchCommand
  | ProviderCommand
  | ResourceControl
  | ChannelCommand
  | AgentAuthCommand
  | { type: "report.export"; sessionId: string; runId: string }
  | ExtensionCommand
  | MemoryCommand
  | RunCommand
  | SteerCommand
  | {
      type: "plan.review";
      sessionId: string;
      revisionId: string;
      hash: string;
      decision: ReviewDecision;
    }
  | { type: "session.create"; historySource?: "corax" }
  | import("./message-search.js").MessageSearchCommand
  | {
      type: "session.list";
      page?: import("./session-page.js").SessionPage;
      includeTitles?: true;
      includeRuns?: true;
      shelf?: SessionShelf;
    }
  | { type: "session.rename"; sessionId: string; title: string }
  | {
      type: "session.open";
      sessionId: string;
      historySource?: "corax";
      includeTitle?: true;
    }
  | {
      type: "session.replay";
      historySource?: "corax";
      sessionId: string;
      lastSeq: number;
    }
  | TranscriptCommand
  | { type: "history.backup" }
  | DeskCommand
  | { type: "workspace.status" }
  | { type: "storage.info" }
  | { type: "storage.clear"; scope: import("./storage.js").StorageClearScope }
  | { type: "models.list" }
  | {
      type: "turn.send";
      sessionId: string;
      messageId?: string;
      materials?: ContextReference[];
      retryOf?: string;
      permission?: ChatPermission;
      text: string;
      historySource?: "corax";
      selection?: ModelSelection;
      executor?: string;
      secondExecutor?: string;
      main?: string;
      handoff?: string;
      handoffTool?: typeof handoffTool;
    }
  | { type: "turn.interrupt"; sessionId: string }
  | {
      type: "approval.respond";
      sessionId: string;
      approvalId: string;
      decision: ApprovalDecision;
    }
  | {
      type: "user_input.respond";
      sessionId: string;
      inputId: string;
      answers: import("./user-input.js").UserInputAnswers;
    }
  | { type: "session.status"; sessionId: string }
  | {
      type: "session.close";
      sessionId: string;
      historySource?: never;
      threadId?: never;
    }
  | {
      type: "session.close";
      sessionId: string;
      historySource: "corax";
      threadId: string;
    };

export type CoraxRequestEnvelope = {
  version: typeof CORAX_PROTOCOL_VERSION;
  requestId: string;
  command: CoraxCommand;
};

export type CoraxCommandResult = {
  desk?: DeskResult;
  ok: boolean;
  status?: SessionStatus;
  profile?: AgentProfile;
  claudeProfile?: AgentProfile;
  geminiProfile?: AgentProfile;
  policy?: AgentPolicy;
  handoff?: Handoff;
  handoffToolDigest?: string;
  continuation?: Continuation;
  nativePersistence?: AgentBinding["persistence"];
  rebuildPending?: true;
  nativeHistory?: NativePreview[];
  nativeHistoryTruncated?: boolean;
  rebuild?: RebuildPreview;
  requestId?: string;
  channels?: ChannelResult;
  providers?: ProviderSettings;
  providerProbe?: ProviderProbe;
  providerDiscovery?: ProviderDiscovery;
  agentAuth?: AgentAuthStatus;
  reportName?: string;
  diagramSnapshot?: DiagramSnapshot;
  sourceLine?: string;
  sourceDiff?: SourceDiff;
  inspection?: Inspection;
  apiEnabled?: boolean;
  extension?: ExtensionReport;
  runtime?: SessionRuntimeStatus;
  memories?: MemoryRecord[];
  models?: ModelOption[];
  nativeSelection?: ModelSelection;
  compactReady?: true;
  backupName?: string;
  gitBranch?: string;
  storage?: import("./storage.js").StorageInfo;
  storageClear?: import("./storage.js").StorageClearResult;
  sessionId?: string;
  threadId?: string;
  turnId?: string;
  readOnly?: boolean;
  openedSession?: SessionSummary;
  sessions?: SessionSummary[];
  pinnedSessions?: SessionSummary[];
  sessionTitle?: string;
  messageSearch?: import("./message-search.js").MessageSearchPage;
  transcript?: TranscriptPage;
  nextSessionCursor?: import("./session-page.js").SessionCursor;
  events?: CoraxEvent[];
  replayComplete?: boolean;
  nextSeq?: number;
  error?: { code: string; message: string };
};

export type SessionRuntimeStatus = {
  resources?: RuntimeResource[];
  version: 1;
  nativeSessions?: number;
  backgroundTasks: number;
  mcpSessions: number;
  childAgents: number;
  approvals: number;
  userInputs: number;
  reclaim: "ready" | "deferred" | "blocked";
};
function isSessionRuntimeStatus(value: unknown): value is SessionRuntimeStatus {
  if (!isRecord(value)) return false;
  return (
    Object.keys(value).length ===
      7 +
        Number(value.nativeSessions !== undefined) +
        Number(value.resources !== undefined) &&
    (value.resources === undefined || isRuntimeResources(value.resources)) &&
    value.version === 1 &&
    (value.nativeSessions === undefined ||
      (Number.isSafeInteger(value.nativeSessions) &&
        Number(value.nativeSessions) >= 0 &&
        Number(value.nativeSessions) <= 5)) &&
    [
      "backgroundTasks",
      "mcpSessions",
      "childAgents",
      "approvals",
      "userInputs",
    ].every(
      (key) =>
        Number.isSafeInteger(value[key]) &&
        Number(value[key]) >= 0 &&
        Number(value[key]) <= 256,
    ) &&
    ["ready", "deferred", "blocked"].some((state) => state === value.reclaim)
  );
}

export type CoraxCommandResultEnvelope = CoraxCommandResult & {
  version: typeof CORAX_PROTOCOL_VERSION;
  kind: "result";
  requestId: string;
};

const EVENT_TYPES = new Set<CoraxEventType>([
  "diagram.created",
  "diagram.reviewed",
  "agent.observed",
  "history.forked",
  "history.imported",
  "workflow.assessed",
  "workflow.unavailable",
  "workflow.graph",
  "attempt.steering",
  "run.fact",
  "plan.revised",
  "plan.reviewed",
  "plan.invalid",
  "runner.ready",
  "runner.error",
  "runner.exited",
  "session.started",
  "session.status",
  "turn.starting",
  "turn.started",
  "turn.interrupt_requested",
  "turn.completed",
  "turn.failed",
  "turn.interrupted",
  "message.created",
  "message.delta",
  "item.started",
  "item.completed",
  "activity.updated",
  "codex.notification",
  "approval.requested",
  "approval.resolved",
  "user_input.requested",
  "user_input.resolved",
  "user_input.delivery",
]);

const SESSION_STATUSES = new Set<SessionStatus>([
  "idle",
  "starting",
  "start_unknown",
  "running",
  "interrupt_requested",
  "interrupted",
  "failed",
  "closed",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWithinTextLimit(value: string): boolean {
  return new TextEncoder().encode(value).byteLength <= MAX_COMMAND_TEXT_BYTES;
}

export function isCoraxCommand(value: unknown): value is CoraxCommand {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  if (value.type === "desk.action")
    return Object.keys(value).length === 2 && isDeskRequest(value.request);
  if (isDiagramCommand(value)) return true;
  if (isAdjustment(value)) return true;
  if (isHandoffCommand(value) || isPolicyCommand(value)) return true;
  if (isContinuityCommand(value)) return true;
  if (value.type === "agent.profile") return Object.keys(value).length === 1;
  if (value.type === "report.export")
    return (
      Object.keys(value).length === 3 &&
      planId(value.sessionId) &&
      planId(value.runId)
    );
  if (isChannelCommand(value)) return true;
  if (isProviderCommand(value) || isAgentAuthCommand(value)) return true;
  if (isExtensionCommand(value)) return true;
  if (isMemoryCommand(value)) return true;
  if (isSteerCommand(value)) return true;
  if (isRunCommand(value)) return true;
  if (value.type === "plan.review")
    return (
      Object.keys(value).length === 5 &&
      planId(value.sessionId) &&
      planId(value.revisionId) &&
      digestText(value.hash) &&
      isReviewDecision(value.decision)
    );
  if (value.type === "session.search") return isMessageSearchCommand(value);
  if (value.type === "session.transcript") return isTranscriptCommand(value);
  if (value.type === "session.list")
    return (
      Object.keys(value).length >= 1 &&
      Object.keys(value).length <= 5 &&
      (value.includeRuns === undefined ||
        (value.includeRuns === true && value.shelf === "recent")) &&
      (value.shelf === undefined ||
        (value.includeTitles === true &&
          value.page !== undefined &&
          (value.shelf === "recent" ||
            value.shelf === "favorites" ||
            value.shelf === "reviews" ||
            value.shelf === "outcomes" ||
            value.shelf === "archived"))) &&
      Object.keys(value).every(
        (key) =>
          key === "type" ||
          key === "page" ||
          key === "includeTitles" ||
          key === "includeRuns" ||
          key === "shelf",
      ) &&
      (value.page === undefined || isSessionPage(value.page)) &&
      (value.includeTitles === undefined || value.includeTitles === true)
    );
  if (value.type === "session.rename")
    return (
      isIdentifier(value.sessionId) &&
      isSessionTitle(value.title) &&
      Object.keys(value).length === 3
    );
  if (value.type === "session.create")
    return (
      Object.keys(value).length === 1 ||
      (value.historySource === "corax" && Object.keys(value).length === 2)
    );
  if (value.type === "session.open")
    return (
      isIdentifier(value.sessionId) &&
      (value.historySource === undefined || value.historySource === "corax") &&
      (value.includeTitle === undefined ||
        (value.includeTitle === true && value.historySource === "corax")) &&
      Object.keys(value).every(
        (key) =>
          key === "type" ||
          key === "sessionId" ||
          key === "historySource" ||
          key === "includeTitle",
      ) &&
      Object.keys(value).length >= 2 &&
      Object.keys(value).length <= 4
    );
  if (value.type === "session.replay") {
    return (
      isIdentifier(value.sessionId) &&
      Number.isSafeInteger(value.lastSeq) &&
      Number(value.lastSeq) >= 0 &&
      (Object.keys(value).length === 3 ||
        (Object.keys(value).length === 4 && value.historySource === "corax"))
    );
  }
  if (
    value.type === "history.backup" ||
    value.type === "workspace.status" ||
    value.type === "storage.info" ||
    value.type === "models.list"
  )
    return Object.keys(value).length === 1;
  if (value.type === "storage.clear")
    return Object.keys(value).length === 2 && value.scope === "runtime_cache";
  if (value.type === "turn.send") {
    return (
      isIdentifier(value.sessionId) &&
      (value.messageId === undefined || isIdentifier(value.messageId)) &&
      (value.permission === undefined ||
        (isChatPermission(value.permission) &&
          (value.permission.instanceId.startsWith("codex:")
            ? value.main === "codex"
            : isRemoteRef(value.main) &&
              (value.permission.instanceId.startsWith("antigravity:")
                ? remoteAgent(value.main) === "antigravity" &&
                  value.permission.mode === "approval-required"
                : value.permission.instanceId.startsWith("grok-build:")
                  ? remoteAgent(value.main) === "grok-build" &&
                    value.permission.mode === "approval-required"
                  : isCodexRelayInstance(value.permission.instanceId)
                    ? remoteAgent(value.main) === "codex"
                    : !remoteAgent(value.main) ||
                      (value.permission.instanceId.startsWith("claude:")
                        ? remoteAgent(value.main) === "claude-code"
                        : remoteAgent(value.main) === "gemini" &&
                          value.permission.mode !== "auto")) &&
              !value.handoffTool &&
              !value.retryOf &&
              !value.executor &&
              !value.secondExecutor) &&
          value.historySource === "corax" &&
          isIdentifier(value.messageId) &&
          typeof value.text === "string" &&
          (routePrompt(value.text) === "native" ||
            ((value.permission.instanceId.startsWith("claude:") ||
              value.permission.instanceId.startsWith("gemini:")) &&
              routePrompt(value.text) === "plan")) &&
          !/^\s*\/skill(?:\s|$)/.test(value.text))) &&
      (value.materials === undefined ||
        (isMaterials(value.materials) &&
          value.historySource === "corax" &&
          isIdentifier(value.messageId) &&
          typeof value.text === "string" &&
          routePrompt(value.text) === "native" &&
          !value.text.trimStart().startsWith("/") &&
          value.retryOf === undefined &&
          value.handoffTool === undefined &&
          value.executor === undefined &&
          value.secondExecutor === undefined &&
          new TextEncoder().encode(JSON.stringify(value)).length <=
            120 * 1024)) &&
      (value.retryOf === undefined ||
        (isIdentifier(value.retryOf) &&
          isIdentifier(value.messageId) &&
          value.historySource === "corax" &&
          isRemoteRef(value.main) &&
          value.handoff === undefined &&
          value.handoffTool === undefined &&
          value.executor === undefined &&
          value.secondExecutor === undefined &&
          value.selection === undefined &&
          typeof value.text === "string" &&
          routePrompt(value.text) === "native")) &&
      typeof value.text === "string" &&
      value.text.trim().length > 0 &&
      (value.historySource === undefined || value.historySource === "corax") &&
      routePrompt(value.text) !== "invalid" &&
      (value.main === undefined || mainRef(value.main)) &&
      (value.handoff === undefined ||
        (mainRef(value.main) && digestText(value.handoff))) &&
      (value.handoffTool === undefined ||
        (value.handoffTool === handoffTool &&
          isRemoteRef(value.main) &&
          digestText(value.handoff) &&
          value.executor === undefined &&
          value.selection === undefined &&
          allowsHandoffTool(value.text, { mode: "manual" }))) &&
      isWithinTextLimit(value.text) &&
      (value.executor === undefined ||
        (routePrompt(value.text) === "orchestrate" &&
          (isRemoteRef(value.executor) ||
            isModelSelection({ id: value.executor })))) &&
      (value.secondExecutor === undefined ||
        (isRemoteRef(value.executor) &&
          isRemoteRef(value.secondExecutor) &&
          value.secondExecutor !== value.executor)) &&
      (value.selection === undefined || isModelSelection(value.selection)) &&
      Object.keys(value).every(
        (key) =>
          key === "type" ||
          key === "sessionId" ||
          key === "messageId" ||
          key === "materials" ||
          key === "retryOf" ||
          key === "permission" ||
          key === "text" ||
          key === "historySource" ||
          key === "executor" ||
          key === "secondExecutor" ||
          key === "main" ||
          key === "handoff" ||
          key === "handoffTool" ||
          key === "selection",
      )
    );
  }
  if (value.type === "approval.respond") {
    return (
      isIdentifier(value.sessionId) &&
      isIdentifier(value.approvalId) &&
      (value.decision === "accept" ||
        value.decision === "decline" ||
        value.decision === "cancel") &&
      Object.keys(value).length === 4
    );
  }
  if (value.type === "user_input.respond") {
    return (
      isIdentifier(value.sessionId) &&
      isIdentifier(value.inputId) &&
      isUserInputAnswers(value.answers) &&
      Object.keys(value).length === 4
    );
  }
  if (value.type === "runtime.control")
    return (
      Object.keys(value).length === 5 &&
      isIdentifier(value.sessionId) &&
      isIdentifier(value.threadId) &&
      validGeneration(value.generation) &&
      (value.action === "release" || value.action === "restart")
    );
  if (value.type === "session.close")
    return (
      isIdentifier(value.sessionId) &&
      (Object.keys(value).length === 2 ||
        (value.historySource === "corax" &&
          isIdentifier(value.threadId) &&
          Object.keys(value).length === 4))
    );
  return (
    (value.type === "turn.interrupt" || value.type === "session.status") &&
    isIdentifier(value.sessionId) &&
    Object.keys(value).length === 2
  );
}

export function decodeCoraxRequestEnvelope(
  value: unknown,
): CoraxRequestEnvelope | undefined {
  if (
    !isRecord(value) ||
    value.version !== CORAX_PROTOCOL_VERSION ||
    !isIdentifier(value.requestId) ||
    !isCoraxCommand(value.command)
  )
    return undefined;
  return {
    version: CORAX_PROTOCOL_VERSION,
    requestId: value.requestId,
    command: value.command,
  };
}

export function isCoraxEvent(value: unknown): value is CoraxEvent {
  if (!isRecord(value) || value.version !== CORAX_PROTOCOL_VERSION)
    return false;
  if (
    !isIdentifier(value.eventId) ||
    !Number.isSafeInteger(value.seq) ||
    Number(value.seq) < 1 ||
    (value.previousSessionSeq !== undefined &&
      (!Number.isSafeInteger(value.previousSessionSeq) ||
        Number(value.previousSessionSeq) < 0 ||
        Number(value.previousSessionSeq) >= Number(value.seq)))
  )
    return false;
  if (
    typeof value.type !== "string" ||
    !EVENT_TYPES.has(value.type as CoraxEventType)
  )
    return false;
  if (
    !isIdentifier(value.sessionId) ||
    typeof value.occurredAt !== "string" ||
    Number.isNaN(Date.parse(value.occurredAt))
  )
    return false;
  if (value.threadId !== undefined && !isIdentifier(value.threadId))
    return false;
  if (value.turnId !== undefined && !isIdentifier(value.turnId)) return false;
  if (value.itemId !== undefined && !isIdentifier(value.itemId)) return false;
  if (!isRecord(value.payload)) return false;
  if (
    "stationName" in value.payload &&
    (!isProviderName(value.payload.stationName) ||
      ![
        "turn.started",
        "turn.completed",
        "turn.interrupted",
        "turn.failed",
      ].includes(value.type) ||
      !value.turnId ||
      !value.threadId ||
      value.itemId ||
      !isRemoteRef(value.payload.main) ||
      !remoteAgent(value.payload.main) ||
      remoteModel(value.payload.main) !== value.payload.model ||
      (value.type === "turn.started" && value.payload.source !== "api"))
  )
    return false;
  if ("apiSample" in value.payload) {
    const { apiSample, delta } = value.payload;
    return (
      value.type === "message.delta" &&
      !!value.turnId &&
      !!value.threadId &&
      !!value.itemId &&
      Object.keys(value.payload).length === 2 &&
      typeof delta === "string" &&
      delta.length > 0 &&
      delta.length <= 65536 &&
      isApiResponseReceipt(apiSample) &&
      !!apiSample.usage
    );
  }
  if (!validHandoffToolEvent(value, value.payload)) return false;
  if (value.type === "turn.starting" && value.payload.nativeMode !== undefined)
    return (
      value.payload.nativeMode === "compact" &&
      value.payload.status === "starting" &&
      !!value.threadId &&
      !value.turnId &&
      !value.itemId &&
      Object.keys(value.payload).length === 2
    );
  if ("memoryScopes" in value.payload)
    return (
      value.type === "turn.starting" &&
      !!value.threadId &&
      !value.turnId &&
      !value.itemId &&
      value.payload.status === "starting" &&
      isContextAudit(value.payload.context) &&
      isContextMemoryScopes(value.payload.memoryScopes, value.payload.context)
    );
  if (
    value.payload.chatPermission !== undefined &&
    (![
      "turn.started",
      "turn.completed",
      "turn.failed",
      "turn.interrupted",
    ].includes(value.type) ||
      !isTurnPermission(value.payload.chatPermission) ||
      (value.payload.runtime === "antigravity" &&
        (!isRemoteRef(value.payload.main) ||
          remoteAgent(value.payload.main) !== "antigravity" ||
          value.payload.chatPermission !== "read-only" ||
          value.payload.nativeMode !== undefined)) ||
      (value.payload.runtime === "grok-build" &&
        (!isRemoteRef(value.payload.main) ||
          remoteAgent(value.payload.main) !== "grok-build" ||
          value.payload.chatPermission !== "approval-required" ||
          value.payload.nativeMode !== undefined)) ||
      (value.payload.runtime === "codex-relay" &&
        (!isRemoteRef(value.payload.main) ||
          remoteAgent(value.payload.main) !== "codex" ||
          !isChatPermissionMode(value.payload.chatPermission) ||
          value.payload.nativeMode !== undefined)) ||
      (value.payload.runtime === "antigravity" ||
      value.payload.runtime === "grok-build" ||
      value.payload.runtime === "codex-relay" ||
      value.payload.runtime === "claude" ||
      value.payload.runtime === "gemini"
        ? !isRemoteRef(value.payload.main) ||
          (value.type === "turn.started" && value.payload.source !== "api")
        : value.payload.main !== "codex" ||
          (value.type === "turn.started" &&
            value.payload.source !== "native")) ||
      (value.payload.nativeMode !== undefined &&
        value.payload.chatPermission !== "read-only"))
  )
    return false;
  if (
    value.type === "turn.started" &&
    value.payload.nativeSelection !== undefined &&
    (!isModelSelection(value.payload.nativeSelection) ||
      !isNativeModel(value.payload.nativeSelection.id) ||
      value.payload.source !== "native")
  )
    return false;
  if (
    value.type === "turn.started" &&
    "workspaceDigest" in value.payload &&
    (!value.turnId ||
      !value.threadId ||
      !digestText(value.payload.workspaceDigest))
  )
    return false;
  if (
    (value.type === "turn.started" ||
      value.type === "turn.completed" ||
      value.type === "turn.failed" ||
      value.type === "turn.interrupted") &&
    value.payload.nativeMode !== undefined &&
    ((value.payload.nativeMode !== "plan" &&
      value.payload.nativeMode !== "compact") ||
      (value.payload.nativeMode === "compact" &&
        (!value.threadId ||
          !value.turnId ||
          value.payload.handoff !== undefined ||
          value.payload.throughSeq !== undefined ||
          (value.type === "turn.started" &&
            (!isIdentifier(value.payload.nativeThread) ||
              !isIdentifier(value.payload.messageId))))) ||
      value.payload.main !== "codex" ||
      (value.type === "turn.started" && value.payload.source !== "native"))
  )
    return false;
  if (
    value.type === "session.status" &&
    (value.payload.reason === "turn_rejected" ||
      value.payload.reason === "turn_start_uncertain")
  )
    return (
      !!value.threadId &&
      !value.turnId &&
      !value.itemId &&
      isStartOutcome(value.payload)
    );
  if (
    value.payload.retryOf !== undefined &&
    (value.type !== "turn.started" ||
      !isIdentifier(value.payload.retryOf) ||
      !isIdentifier(value.payload.messageId) ||
      value.payload.source !== "api" ||
      !isRemoteRef(value.payload.main))
  )
    return false;
  if (
    value.payload.retryMessageId !== undefined &&
    (value.type !== "turn.failed" ||
      !value.turnId ||
      !isIdentifier(value.payload.retryMessageId) ||
      !isRemoteRef(value.payload.main))
  )
    return false;
  if (value.type === "turn.started" && value.payload.messageId !== undefined)
    return (
      !!value.threadId &&
      !!value.turnId &&
      isIdentifier(value.payload.messageId) &&
      value.payload.status === "running" &&
      (value.payload.source === "native" || value.payload.source === "api")
    );
  if (value.type === "diagram.created")
    return (
      !value.turnId &&
      isImplementation(value.payload) &&
      value.payload.sessionId === value.sessionId
    );
  if (value.type === "diagram.reviewed")
    return !value.turnId && isOpinion(value.payload);
  if (value.type === "agent.observed")
    return (
      !!value.threadId &&
      isObservation(value.payload) &&
      (value.payload.kind !== "api" || (!!value.turnId && !value.itemId)) &&
      (value.payload.kind !== "reporter" ||
        (value.turnId === undefined &&
          value.itemId === undefined &&
          value.payload.nativeThread !== value.threadId)) &&
      (!value.payload.origin || value.turnId === undefined)
    );
  if (
    value.type === "session.status" &&
    value.payload.reason === "history_rebuilt"
  )
    return (
      !!value.threadId &&
      !value.turnId &&
      !value.itemId &&
      isRebuiltHistory(value.payload)
    );
  if (value.type === "history.imported" || value.type === "history.forked")
    return (
      !!value.threadId && !value.turnId && isImportedHistory(value.payload)
    );
  if (value.type === "workflow.assessed")
    return isWorkflowAssessment(value.payload);
  if (value.type === "workflow.unavailable")
    return isWorkflowIssue(value.payload);
  if (value.type === "workflow.graph") return isWorkflowGraph(value.payload);
  if (value.type === "attempt.steering")
    return !value.turnId && !value.itemId && isSteeringReceipt(value.payload);
  if (value.type === "run.fact") return isRunFact(value.payload);
  if (value.type === "plan.revised" || value.type === "plan.reviewed")
    return (
      isPlanView(value.payload) &&
      value.payload.revision.sessionId === value.sessionId &&
      (value.type === "plan.reviewed") === (value.payload.review !== undefined)
    );
  if (value.type === "plan.invalid")
    return value.payload.code === "invalid_plan";
  if (value.type === "activity.updated")
    return (
      !!value.threadId &&
      !!value.turnId &&
      !!value.itemId &&
      isActivityItem(value.payload)
    );
  if (
    value.type === "approval.requested" ||
    value.type === "approval.resolved"
  ) {
    return isApprovalEventPayload(value.payload, value.type);
  }
  if (
    value.type === "user_input.requested" ||
    value.type === "user_input.resolved" ||
    value.type === "user_input.delivery"
  )
    return (
      !!value.threadId &&
      !!value.turnId &&
      !!value.itemId &&
      isUserInputEventPayload(value.payload, value.type)
    );
  if (value.type === "turn.starting" && value.payload.context !== undefined)
    return isContextAudit(value.payload.context);
  if (value.type === "message.created") {
    return (
      isIdentifier(value.payload.messageId) &&
      value.payload.role === "user" &&
      typeof value.payload.text === "string" &&
      value.payload.text.trim().length > 0 &&
      isWithinTextLimit(value.payload.text) &&
      Object.keys(value.payload).every((key) =>
        ["messageId", "role", "text"].includes(key),
      )
    );
  }
  return true;
}

function validDecisionSet(payload: Record<string, unknown>): boolean {
  const {
    availableDecisions: actions,
    canAccept,
    onlyDecision,
    decision,
  } = payload;
  return (
    Array.isArray(actions) &&
    actions.length >= 1 &&
    actions.length <= 3 &&
    new Set(actions).size === actions.length &&
    actions.every(
      (action) =>
        action === "accept" || action === "decline" || action === "cancel",
    ) &&
    (actions.includes("decline") || actions.includes("cancel")) &&
    canAccept === actions.includes("accept") &&
    (onlyDecision === undefined ||
      (actions.length === 1 && actions[0] === onlyDecision)) &&
    (decision === undefined || actions.includes(decision)) &&
    (payload.status === "responded"
      ? decision === "accept" || decision === "decline"
      : payload.status === "cancelled"
        ? decision === "cancel"
        : payload.status === "expired"
          ? decision === undefined || decision === "decline"
          : decision === undefined)
  );
}

export function isApprovalEventPayload(
  value: unknown,
  eventType?: "approval.requested" | "approval.resolved",
): value is ApprovalEventPayload {
  if (
    !isRecord(value) ||
    !isIdentifier(value.approvalId) ||
    (value.kind !== "command" &&
      value.kind !== "file_change" &&
      value.kind !== "app_access" &&
      value.kind !== "claude_tool" &&
      value.kind !== "native_tool") ||
    (value.status !== "requested" &&
      value.status !== "responded" &&
      value.status !== "unknown" &&
      value.status !== "expired" &&
      value.status !== "cancelled" &&
      value.status !== "failed") ||
    typeof value.canAccept !== "boolean" ||
    (value.availableDecisions !== undefined && !validDecisionSet(value)) ||
    (value.onlyDecision !== undefined &&
      ((value.onlyDecision !== "decline" && value.onlyDecision !== "cancel") ||
        value.canAccept ||
        (value.decision !== undefined &&
          value.decision !== value.onlyDecision))) ||
    typeof value.occurredAt !== "string" ||
    Number.isNaN(Date.parse(value.occurredAt)) ||
    typeof value.expiresAt !== "string" ||
    Number.isNaN(Date.parse(value.expiresAt))
  )
    return false;
  if (
    value.decision !== undefined &&
    value.decision !== "accept" &&
    value.decision !== "decline" &&
    value.decision !== "cancel"
  )
    return false;
  for (const field of ["command", "cwd", "target", "reason"]) {
    if (
      value[field] !== undefined &&
      (typeof value[field] !== "string" ||
        value[field].length > MAX_APPROVAL_TEXT_LENGTH)
    )
      return false;
  }
  if (eventType === "approval.requested" && value.status !== "requested")
    return false;
  if (
    eventType === "approval.resolved" &&
    (value.status === "requested" ||
      (value.status === "unknown" && value.decision !== undefined) ||
      (value.status === "responded" && value.decision === undefined))
  )
    return false;
  return Object.keys(value).every((key) =>
    [
      "approvalId",
      "kind",
      "status",
      "canAccept",
      "availableDecisions",
      "onlyDecision",
      "occurredAt",
      "expiresAt",
      "decision",
      "command",
      "cwd",
      "target",
      "reason",
    ].includes(key),
  );
}

function isSessionSummary(session: unknown): session is SessionSummary {
  return (
    isRecord(session) &&
    isIdentifier(session.id) &&
    isIdentifier(session.threadId) &&
    typeof session.workspace === "string" &&
    session.workspace.trim().length > 0 &&
    session.workspace.length <= 4096 &&
    typeof session.createdAt === "string" &&
    Number.isFinite(Date.parse(session.createdAt)) &&
    typeof session.updatedAt === "string" &&
    Number.isFinite(Date.parse(session.updatedAt)) &&
    (session.hasDraft === undefined || typeof session.hasDraft === "boolean") &&
    (session.unreadSeq === undefined ||
      (Number.isSafeInteger(session.unreadSeq) &&
        Number(session.unreadSeq) > 0)) &&
    (session.boardRun === undefined || isBoardRun(session.boardRun)) &&
    (session.inbox === undefined || isInboxSummary(session.inbox)) &&
    (session.marks === undefined || isSessionMarks(session.marks)) &&
    (session.title === undefined || isSessionTitle(session.title)) &&
    SESSION_STATUSES.has(session.status as SessionStatus) &&
    Object.keys(session).every((key) =>
      [
        "id",
        "threadId",
        "workspace",
        "status",
        "createdAt",
        "updatedAt",
        "title",
        "marks",
        "hasDraft",
        "boardRun",
        "unreadSeq",
        "inbox",
      ].includes(key),
    )
  );
}

export function isCoraxCommandResultEnvelope(
  value: unknown,
): value is CoraxCommandResultEnvelope {
  if (
    !isRecord(value) ||
    value.kind !== "result" ||
    value.version !== CORAX_PROTOCOL_VERSION ||
    !isIdentifier(value.requestId) ||
    typeof value.ok !== "boolean"
  )
    return false;
  if (value.desk !== undefined)
    return (
      value.ok && Object.keys(value).length === 5 && isDeskResult(value.desk)
    );
  if (
    value.claudeProfile !== undefined &&
    (!value.ok ||
      !isAgentProfile(value.claudeProfile) ||
      value.claudeProfile.runtime !== "claude")
  )
    return false;
  if (
    value.geminiProfile !== undefined &&
    (!value.ok ||
      !isAgentProfile(value.geminiProfile) ||
      value.geminiProfile.runtime !== "gemini")
  )
    return false;
  if (
    value.profile !== undefined &&
    (!value.ok || !isAgentProfile(value.profile))
  )
    return false;
  if (
    value.handoff !== undefined &&
    (!value.ok || !isIdentifier(value.sessionId) || !isHandoff(value.handoff))
  )
    return false;
  if (
    value.handoffToolDigest !== undefined &&
    (!isHandoff(value.handoff) ||
      !isRemoteRef(value.handoff.target) ||
      !value.handoff.summary ||
      !value.handoff.throughSeq ||
      !digestText(value.handoffToolDigest) ||
      value.handoffToolDigest === value.handoff.digest)
  )
    return false;
  if (value.policy !== undefined && (!value.ok || !isAgentPolicy(value.policy)))
    return false;
  if (!validContinuityResult(value)) return false;
  if (
    value.status !== undefined &&
    (!value.ok || !SESSION_STATUSES.has(value.status as SessionStatus))
  )
    return false;
  if (
    value.runtime !== undefined &&
    (!value.ok ||
      !isIdentifier(value.sessionId) ||
      !isIdentifier(value.threadId) ||
      value.status === undefined ||
      !isSessionRuntimeStatus(value.runtime))
  )
    return false;
  if (
    value.sessionTitle !== undefined &&
    (!value.ok ||
      !isIdentifier(value.sessionId) ||
      !isSessionTitle(value.sessionTitle))
  )
    return false;
  for (const key of ["threadId", "sessionId", "turnId"]) {
    if (value[key] !== undefined && !isIdentifier(value[key])) return false;
  }
  if (
    value.backupName !== undefined &&
    (!value.ok ||
      typeof value.backupName !== "string" ||
      !/^backup-[a-f0-9-]{36}\.sqlite$/.test(value.backupName))
  )
    return false;
  if (value.storage !== undefined || value.storageClear !== undefined) {
    if (!value.ok || Object.keys(value).length !== 5) return false;
    if (
      value.storage !== undefined
        ? !isStorageInfo(value.storage)
        : !isStorageClearResult(value.storageClear)
    )
      return false;
  }
  if (value.readOnly !== undefined && typeof value.readOnly !== "boolean")
    return false;
  if (value.gitBranch !== undefined && !isGitBranch(value.gitBranch))
    return false;
  if (
    value.extension !== undefined &&
    (!value.ok || !isExtensionReport(value.extension))
  )
    return false;
  if (
    value.memories !== undefined &&
    (!value.ok ||
      !Array.isArray(value.memories) ||
      value.memories.length > 128 ||
      !value.memories.every(isMemoryRecord))
  )
    return false;
  if (
    value.apiEnabled !== undefined &&
    (!value.ok || typeof value.apiEnabled !== "boolean")
  )
    return false;
  if (
    value.inspection !== undefined &&
    (!value.ok || !planId(value.sessionId) || !isInspection(value.inspection))
  )
    return false;
  if (
    value.diagramSnapshot !== undefined &&
    (!value.ok ||
      !planId(value.sessionId) ||
      !isDiagramSnapshot(value.diagramSnapshot) ||
      value.sourceLine !== undefined ||
      value.sourceDiff !== undefined ||
      value.reportName !== undefined)
  )
    return false;
  if (
    value.sourceDiff !== undefined &&
    (!value.ok ||
      !planId(value.sessionId) ||
      !isSourceDiff(value.sourceDiff) ||
      value.sourceLine !== undefined)
  )
    return false;
  if (
    value.sourceLine !== undefined &&
    (!value.ok ||
      typeof value.sourceLine !== "string" ||
      value.sourceLine.length > 512 ||
      !isIdentifier(value.sessionId))
  )
    return false;
  if (
    value.reportName !== undefined &&
    (!value.ok ||
      typeof value.reportName !== "string" ||
      !/^report-[a-f0-9-]{36}\.(?:json|mmd|svg)$/.test(value.reportName))
  )
    return false;
  if (
    value.providers !== undefined &&
    (!value.ok || !isProviderSettings(value.providers))
  )
    return false;
  if (
    value.providerProbe !== undefined &&
    (!value.ok || !isProviderProbe(value.providerProbe))
  )
    return false;
  if (
    value.providerDiscovery !== undefined &&
    (!value.ok || !isProviderDiscovery(value.providerDiscovery))
  )
    return false;
  if (Object.hasOwn(value, "channels"))
    return (
      value.ok &&
      isChannelResult(value.channels) &&
      Object.keys(value).every((key) =>
        ["kind", "version", "requestId", "ok", "channels"].includes(key),
      )
    );
  if (Object.hasOwn(value, "agentAuth"))
    return (
      value.ok &&
      isAgentAuthStatus(value.agentAuth) &&
      Object.keys(value).every((key) =>
        ["kind", "version", "requestId", "ok", "agentAuth"].includes(key),
      )
    );
  if (value.messageSearch !== undefined)
    return (
      value.ok &&
      isMessageSearchPage(value.messageSearch) &&
      Object.keys(value).every((k) =>
        ["kind", "version", "requestId", "ok", "messageSearch"].includes(k),
      )
    );
  if (value.transcript !== undefined)
    return (
      value.ok &&
      isTranscriptPage(value.transcript) &&
      isIdentifier(value.sessionId) &&
      isIdentifier(value.threadId) &&
      Object.keys(value).every((k) =>
        [
          "kind",
          "version",
          "requestId",
          "ok",
          "sessionId",
          "threadId",
          "transcript",
        ].includes(k),
      )
    );
  if (value.models !== undefined && !isModelCatalog(value.models)) return false;
  if (
    value.nextSessionCursor !== undefined &&
    (!value.ok ||
      !Array.isArray(value.sessions) ||
      !value.sessions.length ||
      !isSessionCursor(value.nextSessionCursor) ||
      value.sessions.at(-1)?.id !== value.nextSessionCursor.id ||
      value.sessions.at(-1)?.updatedAt !== value.nextSessionCursor.updatedAt)
  )
    return false;
  if (
    value.compactReady !== undefined &&
    (value.compactReady !== true ||
      value.status !== "idle" ||
      !value.nativeSelection)
  )
    return false;
  if (
    value.nativeSelection !== undefined &&
    (!value.ok ||
      !isIdentifier(value.sessionId) ||
      !isIdentifier(value.threadId) ||
      !isModelSelection(value.nativeSelection) ||
      !isNativeModel(value.nativeSelection.id))
  )
    return false;
  if (
    value.openedSession !== undefined &&
    (value.continuation !== "local" ||
      !isSessionSummary(value.openedSession) ||
      value.openedSession.id !== value.sessionId ||
      value.openedSession.threadId !== value.threadId ||
      value.openedSession.status !== value.status ||
      value.sessions !== undefined ||
      value.events !== undefined ||
      value.turnId !== undefined)
  )
    return false;
  if (
    value.pinnedSessions !== undefined &&
    (!value.ok ||
      !Array.isArray(value.sessions) ||
      !Array.isArray(value.pinnedSessions) ||
      value.pinnedSessions.length > pinLimit ||
      !value.pinnedSessions.every(
        (s) => isSessionSummary(s) && s.marks?.pinned,
      ))
  )
    return false;
  if (
    value.sessions !== undefined &&
    (!Array.isArray(value.sessions) ||
      value.sessions.length > 128 ||
      !value.sessions.every(isSessionSummary))
  )
    return false;
  if (
    value.events !== undefined &&
    (!Array.isArray(value.events) ||
      value.events.length > MAX_REPLAY_EVENTS ||
      value.events.some((event) => !isCoraxEvent(event)) ||
      new TextEncoder().encode(JSON.stringify(value.events)).byteLength >
        MAX_REPLAY_BYTES)
  )
    return false;
  if (
    value.replayComplete !== undefined &&
    typeof value.replayComplete !== "boolean"
  )
    return false;
  if (
    value.nextSeq !== undefined &&
    (!Number.isSafeInteger(value.nextSeq) || Number(value.nextSeq) < 0)
  )
    return false;
  if (
    !value.ok &&
    (value.models !== undefined ||
      value.providerProbe !== undefined ||
      value.providerDiscovery !== undefined ||
      value.sessions !== undefined ||
      value.events !== undefined ||
      value.transcript !== undefined ||
      value.replayComplete !== undefined ||
      value.nextSeq !== undefined ||
      value.gitBranch !== undefined ||
      value.threadId !== undefined ||
      value.turnId !== undefined)
  )
    return false;
  if (
    value.events !== undefined &&
    (value.replayComplete === undefined || value.nextSeq === undefined)
  )
    return false;
  if (
    value.transcript !== undefined &&
    (value.events !== undefined ||
      value.sessions !== undefined ||
      value.messageSearch !== undefined)
  )
    return false;
  if (value.replayComplete !== undefined && value.events === undefined)
    return false;
  if (
    value.sessions !== undefined &&
    (value.events !== undefined || value.replayComplete !== undefined)
  )
    return false;
  if (value.events !== undefined) {
    const events = value.events as CoraxEvent[];
    if (events.some((event) => event.sessionId !== value.sessionId))
      return false;
    if (
      events.some(
        (event, index) => index > 0 && event.seq <= events[index - 1]!.seq,
      )
    )
      return false;
    if (events.length > 0 && value.nextSeq !== events.at(-1)?.seq) return false;
  }
  if (value.ok) return value.error === undefined;
  return (
    isRecord(value.error) &&
    isIdentifier(value.error.code) &&
    typeof value.error.message === "string" &&
    value.error.message.length <= 4096
  );
}

export function isRunnerReady(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.kind === "ready" &&
    value.version === CORAX_VERSION &&
    value.protocolVersion === CORAX_PROTOCOL_VERSION
  );
}

export type Bootstrap = {
  version: typeof CORAX_VERSION;
  protocolVersion: typeof CORAX_PROTOCOL_VERSION;
  retained?: number;
  secretBearing: true;
  token: string;
  port: number;
  workspace: string;
  instanceId: string;
  codexVersion: string;
  scope?: "corax" | "workspace" | "unassociated";
};
export function isBootstrap(value: unknown): value is Bootstrap {
  return (
    isRecord(value) &&
    value.protocolVersion === CORAX_PROTOCOL_VERSION &&
    value.version === CORAX_VERSION &&
    (value.retained === undefined ||
      (Number.isSafeInteger(value.retained) && Number(value.retained) >= 0)) &&
    value.secretBearing === true &&
    typeof value.port === "number" &&
    Number.isInteger(value.port) &&
    value.port > 0 &&
    value.port <= 65535 &&
    typeof value.token === "string" &&
    /^[a-f0-9]{48}$/.test(value.token) &&
    typeof value.workspace === "string" &&
    value.workspace.length > 0 &&
    value.workspace.length <= 4096 &&
    (value.gitBranch === undefined || isGitBranch(value.gitBranch)) &&
    isIdentifier(value.instanceId) &&
    typeof value.codexVersion === "string" &&
    /^(unknown|\d+\.\d+\.\d+)$/.test(value.codexVersion) &&
    (value.scope === undefined ||
      value.scope === "corax" ||
      value.scope === "workspace" ||
      value.scope === "unassociated")
  );
}
