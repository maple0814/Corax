import type { CoraxEvent, SessionSummary } from "@corax/protocol";

export type PersistedSession = SessionSummary & {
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

export type RecentHistory = {
  throughSeq: number;
  truncated: boolean;
  // Oldest first. Boundaries are recorded by the reader, never parsed from user text.
  rounds: { question: string; answers: string[] }[];
};

export type PersistenceStore = {
  readonly path: string;
  workflow?(
    session: string,
    run: string,
  ): import("@corax/protocol").WorkflowGraph;
  exportReport?(session: string, run: string): string;
  backup?(): string;
  recentRunEvents?(
    sessionId: string,
  ): Pick<CoraxEvent, "eventId" | "payload">[];
  hasRun?(sessionId: string, revisionId: string): boolean;
  latestPlan?(
    sessionId: string,
  ): import("@corax/protocol").PlanView | undefined;
  latestSequence(): number;
  recentHistory(sessionId: string, threadId: string): RecentHistory;
  appendEvent(event: CoraxEvent, projection?: EventProjection): void;
  listEvents(sessionId: string, lastSeq: number): PersistedEventPage;
  saveSession(session: PersistedSession): void;
  listSessions(workspace: string): SessionSummary[];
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
