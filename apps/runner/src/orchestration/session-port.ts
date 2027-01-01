import type { AgentBinding } from "@corax/protocol";
import type { CoraxEvent, SessionStatus } from "../protocol/envelope.js";
import type { ContextSnapshot } from "../context/context-snapshot.js";
import type { LiveWorkflows } from "../context/live-workflow.js";

export type Session = {
  historySource?: "corax";
  localCarrier?: AgentBinding;
  // Only an accepted native message proves this generation received its context.
  localStartedGeneration?: number;
  pendingWorkflows?: LiveWorkflows;
  localPreparing?: boolean;
  localUncertain?: boolean;
  localNeedsCarrier?: boolean;
  localContext?: { summary: string; throughSeq: number; truncated: boolean };
  id: string;
  threadId: string;
  title?: string;
  nativeId?: string;
  providerInstance?: string;
  persistent?: boolean;
  // A single API turn owns the group, but has no live native thread.
  detachedBinding?: AgentBinding;
  rebuildSummary?: { summary: string; throughSeq: number };
  reportMode?: import("@corax/protocol").AgentPolicy["report"];
  turnAgent?: {
    stationName?: string;
    main: string;
    model?: string;
    nativeSelection?: import("@corax/protocol").ModelSelection;
    runtime?:
      "claude" | "gemini" | "antigravity" | "grok-build" | "codex-relay";
    chatPermission?: import("@corax/protocol").TurnPermission;
    nativeMode?: "plan" | "compact";
    handoff?: string;
    handoffTool?: typeof import("@corax/protocol").handoffTool;
    throughSeq?: number;
  };
  compactAfter?: string;
  ordinaryNativeTurn?: boolean;
  // In-memory only. An ordinary turn with a read-only skill is not eligible.
  nativeApprovalEligible?: boolean;
  compaction?: {
    item?: string;
    confirmed?: boolean;
    invalid?: boolean;
    fresh?: import("@corax/protocol").Usage;
  };
  workspace: string;
  contextSnapshot: ContextSnapshot;
  status: SessionStatus;
  createdAt?: string;
  updatedAt?: string;
  // Only the current ordinary, tool-free API attempt is eligible, in this Runner.
  retrySource?: {
    messageId: string;
    main: string;
    requestDigest: string;
    selection?: import("@corax/protocol").ModelSelection;
    binding?: AgentBinding;
  };
  pendingMessageId?: string;
  activeTurnId?: string;
  lastTerminalTurnId?: string;
  settledTurnIds?: Set<string>;
};

export type SessionEventContext = Pick<
  Session,
  "id" | "threadId" | "activeTurnId"
>;
export type EventIds = Partial<Pick<CoraxEvent, "turnId" | "itemId">> & {};
export type InitialImport = Pick<Session, "workspace" | "contextSnapshot"> & {
  binding: import("@corax/protocol").AgentBinding;
};
export type SessionEventSink = (
  type: CoraxEvent["type"],
  session: SessionEventContext,
  payload: Record<string, unknown>,
  ids?: EventIds & {
    initialImport?: InitialImport;
    importDigest?: string;
    publicReceipt?: import("../domain/native-sequence.js").NativePublicReceipt;
    resume?: import("@corax/protocol").AgentBinding;
  },
) => void;
