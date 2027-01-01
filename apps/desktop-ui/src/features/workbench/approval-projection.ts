import {
  MAX_TURN_APPROVALS,
  isApprovalEventPayload,
  supports,
  type AgentProfile,
  type ApprovalDecision,
  type CoraxEvent,
} from "@corax/protocol";
import type {
  ConversationApproval,
  ConversationUiState,
} from "../../app/conversation-state.js";
import { prependActivity } from "../activity/projection.js";

function current(approval: ConversationApproval, turnId?: string) {
  return (
    !!turnId && approval.turnId === turnId && approval.status === "requested"
  );
}

export function approvalAvailable(
  state: ConversationUiState,
  approval: ConversationApproval,
  ready: boolean,
  profile?: AgentProfile,
) {
  const relay = state.relayApproval;
  const cli = relay?.turnId === approval.turnId ? relay?.runtime : undefined;
  const allowed =
    cli === "claude"
      ? approval.kind === "claude_tool"
      : cli === "gemini" || cli === "grok-build"
        ? approval.kind === "native_tool"
        : cli === "codex-relay"
          ? approval.kind === "command" || approval.kind === "file_change"
          : approval.kind !== "claude_tool" &&
            approval.kind !== "native_tool" &&
            profile?.runtime === "codex" &&
            supports(profile, "approvals");
  return (
    ready &&
    allowed &&
    !!state.sessionId &&
    !!state.threadId &&
    !state.historyReadOnly &&
    state.turnStatus === "running" &&
    current(approval, state.turnId) &&
    !!approval.itemId &&
    (approval.responseState === "idle" || approval.responseState === "failed")
  );
}

export function offersDecision(
  approval: ConversationApproval,
  decision: ApprovalDecision,
) {
  if (approval.availableDecisions)
    return approval.availableDecisions.includes(decision);
  if (decision === "accept") return approval.canAccept;
  return !approval.onlyDecision || approval.onlyDecision === decision;
}

export function approvalLabel({
  status,
  decision,
  responseState,
}: Pick<ConversationApproval, "status" | "decision" | "responseState">) {
  if (status === "unknown") return "approvalResponseUnknown";
  if (status === "failed") return "approvalClosedFailed";
  if (status === "expired") return "approvalExpired";
  if (status === "requested") {
    if (responseState === "sending") return "approvalSending";
    if (responseState === "unknown") return "approvalResponseUnknown";
    if (responseState === "failed") return "approvalResponseFailed";
    return "approvalRequested";
  }
  if (decision === "accept") return "approvalAccepted";
  if (decision === "decline") return "approvalDeclined";
  if (decision === "cancel") return "approvalCancelledDetail";
  return "approvalFinalized";
}

export function visibleApprovals({ approvals, turnId }: ConversationUiState) {
  const pending = approvals.filter((item) => current(item, turnId));
  return pending.concat(
    approvals
      .filter(
        (item) =>
          !current(item, turnId) &&
          !(
            item.kind === "command" &&
            item.status === "responded" &&
            item.decision === "accept"
          ),
      )
      .slice(0, Math.max(0, 4 - pending.length)),
  );
}

// The replay cursor has already advanced. An approval can update its own
// record and activity, never the turn, thread or session being displayed.
export function projectApproval(
  state: ConversationUiState,
  event: CoraxEvent,
): ConversationUiState {
  const { type, payload, turnId, itemId, occurredAt, eventId: id } = event;
  if (
    (type !== "approval.requested" && type !== "approval.resolved") ||
    !isApprovalEventPayload(payload, type) ||
    !turnId ||
    !itemId ||
    !state.threadId ||
    state.threadId !== event.threadId ||
    state.sessionId !== event.sessionId
  )
    return state;
  const existing = state.approvals.find(
    (a) => a.approvalId === payload.approvalId,
  );
  if (type === "approval.requested") {
    const ids =
      state.turnApprovals?.turnId === turnId ? state.turnApprovals.ids : [];
    if (
      existing ||
      ids.includes(payload.approvalId) ||
      turnId !== state.turnId ||
      state.settledTurnIds.includes(turnId)
    )
      return state;
    const approval: ConversationApproval = {
      ...payload,
      turnId,
      itemId,
      decision: undefined,
      responseState: "idle",
    };
    const approvals = [approval, ...state.approvals];
    if (approvals.length > 32) {
      let index = approvals.length - 1;
      while (index >= 0 && current(approvals[index], turnId)) index--;
      if (index < 0) return state;
      approvals.splice(index, 1);
    }
    return {
      ...state,
      approvals,
      turnApprovals: {
        turnId,
        ids: [...ids, payload.approvalId].slice(-MAX_TURN_APPROVALS),
      },
      activities: prependActivity(state.activities, {
        id,
        occurredAt,
        label: "approvalRequested",
        detail: "approvalNeedsDecision",
      }),
    };
  }
  if (
    !existing ||
    existing.status !== "requested" ||
    existing.turnId !== turnId ||
    existing.itemId !== itemId ||
    existing.kind !== payload.kind ||
    existing.canAccept !== payload.canAccept ||
    existing.availableDecisions?.length !==
      payload.availableDecisions?.length ||
    existing.availableDecisions?.some(
      (action) => !payload.availableDecisions?.includes(action),
    ) ||
    existing.onlyDecision !== payload.onlyDecision
  )
    return state;
  const { status, decision } = payload;
  const detail = approvalLabel({ status, decision, responseState: "idle" });
  return {
    ...state,
    approvals: state.approvals.map((a) =>
      a !== existing ? a : { ...a, status, decision, responseState: "idle" },
    ),
    activities: prependActivity(state.activities, {
      id,
      occurredAt,
      label: decision === "cancel" ? "approvalCancelled" : "approvalResolved",
      detail,
    }),
  };
}
