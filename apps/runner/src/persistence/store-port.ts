import type { CoraxEvent, SessionSummary } from "@corax/protocol";
import type { AgentBindings } from "./agent-bindings.js";

export type PersistedSession = SessionSummary & {
  binding?: import("@corax/protocol").AgentBinding;
  contextSnapshot: Record<string, unknown>;
  activeTurnId?: string;
  lastTerminalTurnId?: string;
};

export type PersistedTurn = {
  sessionId: string;
  threadId: string;
  turnId: string;
  status: string;
  startedAt: string;
  endedAt?: string;
};

export type PersistedApproval = {
  approvalId: string;
  sessionId: string;
  threadId: string;
  turnId: string;
  itemId: string;
  status: string;
  decision?: string;
  occurredAt: string;
  expiresAt: string;
};

export type EventProjection = {
  importDigest?: string;
  publicReceipt?: import("../domain/native-sequence.js").NativePublicReceipt;
  resume?: import("@corax/protocol").AgentBinding;
  initialImport?: Pick<PersistedSession, "workspace" | "contextSnapshot"> & {
    binding: import("@corax/protocol").AgentBinding;
  };
  approval?: PersistedApproval;
  snapshot?: {
    threadId: string;
    state: Record<string, unknown>;
  };
};

export type PersistedEventPage = {
  events: CoraxEvent[];
  hasMore: boolean;
};

export type PublicHistoryWindow = {
  events: Iterable<CoraxEvent>;
  throughSeq: number;
  truncated: boolean;
};

export type RecentHistory = {
  throughSeq: number;
  truncated: boolean;
  // Oldest first. Boundaries are recorded by the reader, never parsed from user text.
  rounds: {
    question: string;
    answers: string[];
    // Derived from this round's own receipts, never from a message body.
    noReply?: "turn.failed" | "turn.interrupted" | "unfinished response";
  }[];
};

export type PersistenceStore = {
  readonly path: string;
  readonly desk?: import("./desk-records.js").DeskRecords;
  readonly bindings?: Pick<
    AgentBindings,
    | "latest"
    | "add"
    | "transition"
    | "find"
    | "receipt"
    | "hasRebuildIntent"
    | "reserve"
    | "settle"
    | "rejectCarrier"
    | "commitCarrier"
    | "releaseRejectedRebuild"
    | "rebuild"
    | "hasTurn"
    | "hasPlanHead"
    | "importAnchor"
    | "nativeSequence"
    | "lastMain"
  >;
  steeringHistory?(
    session: string,
    run: string,
  ): import("./steering-history.js").SteeringHistory;
  workflow?(
    session: string,
    run: string,
  ): import("@corax/protocol").WorkflowGraph;
  exportReport?(session: string, run: string): string;
  backup?(): string;
  verifyBackup?(name: string): import("./backup.js").VerifiedBackup;
  recentRunEvents?(
    sessionId: string,
  ): Pick<CoraxEvent, "eventId" | "payload">[];
  hasRun?(sessionId: string, revisionId: string): boolean;
  latestPlan?(
    sessionId: string,
  ): import("@corax/protocol").PlanView | undefined;
  executorReturn?(
    sessionId: string,
  ): import("@corax/protocol").ExecutorReturn | undefined;
  latestSequence(sessionId?: string): number;
  recentHistory(sessionId: string, threadId: string): RecentHistory;
  publicHistoryWindow?(
    sessionId: string,
    threadId: string,
    includeWorkflows?: boolean,
  ): PublicHistoryWindow;
  appendEvent(event: CoraxEvent, projection?: EventProjection): void;
  listEvents(sessionId: string, lastSeq: number): PersistedEventPage;
  saveSession(session: PersistedSession): void;
  renameSession?(
    workspace: string,
    sessionId: string,
    threadId: string,
    title: string,
  ): boolean;
  searchMessages?(
    workspace: string,
    command: import("@corax/protocol").MessageSearchCommand,
  ): import("@corax/protocol").MessageSearchPage;
  transcriptPage?(
    workspace: string,
    sessionId: string,
    threadId: string,
    beforeSeq?: number,
  ): import("@corax/protocol").TranscriptPage;
  listSessions(
    workspace: string,
    page?: import("@corax/protocol").SessionPage,
    shelf?: import("@corax/protocol").SessionShelf | "pinned",
    includeRuns?: boolean,
  ): SessionSummary[];
  findSession?(workspace: string, id: string): SessionSummary | undefined;
  saveTurn(turn: PersistedTurn): void;
  beginApprovalResponse(
    binding: Pick<
      PersistedApproval,
      "approvalId" | "sessionId" | "threadId" | "turnId" | "itemId"
    >,
  ): void;
  saveApproval(approval: PersistedApproval): void;
  saveSnapshot(
    sessionId: string,
    threadId: string,
    lastSeq: number,
    state: Record<string, unknown>,
  ): void;
  recordRunnerProcess(
    instanceId: string,
    runnerPid: number,
    identity: Record<string, string | number | null>,
    status: "running" | "exited",
  ): void;
  claimRunnerProcess(instanceId: string, runnerPid: number): number;
  recoverInterrupted(): number;
  close(): void;
};
