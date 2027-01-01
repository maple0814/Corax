import assert from "node:assert/strict";
import test from "node:test";
import type { AgentProfile, CoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { historySummary } from "../src/app/history-summary.js";
import {
  approvalAvailable,
  approvalLabel,
  offersDecision,
  visibleApprovals,
} from "../src/features/workbench/approval-projection.js";

const now = "2026-12-23T01:00:00Z";
const running: ConversationUiState = {
  ...initialConversationState,
  sessionId: "s",
  threadId: "t",
  turnId: "turn",
  turnStatus: "running",
};
function apply(
  state: ConversationUiState,
  approvalId: string,
  status = "requested",
  overrides: Partial<CoraxEvent> = {},
  kind = "command",
) {
  const seq = state.lastSequence + 1;
  return conversationReducer(state, {
    type: "runner_event",
    event: {
      version: 1,
      eventId: `e${seq}`,
      seq,
      sessionId: "s",
      threadId: "t",
      turnId: "turn",
      itemId: `i${approvalId}`,
      occurredAt: now,
      type: status === "requested" ? "approval.requested" : "approval.resolved",
      payload: {
        approvalId,
        kind,
        status,
        canAccept: false,
        occurredAt: now,
        expiresAt: now,
      },
      ...overrides,
    },
  });
}

test("approval cards and actions require a current connection, capability, turn and item", () => {
  const state = apply(running, "a");
  const item = state.approvals[0];
  const profile: AgentProfile = {
    version: 1,
    runtime: "codex",
    instanceId: "codex:fixture",
    runtimeVersion: "0.177.4",
    capabilities: ["approvals"],
  };
  assert.equal(approvalAvailable(state, item, true, profile), true);
  assert.equal(
    approvalAvailable(
      { ...state, turnStatus: "interrupt_requested" },
      item,
      true,
      profile,
    ),
    false,
  );
  assert(!approvalAvailable(state, item, false, profile));
  assert(!approvalAvailable(state, item, true));
  assert(
    !approvalAvailable(state, item, true, {
      ...profile,
      capabilities: ["readOnly"],
    }),
  );
  for (const patch of [
    { historyReadOnly: true },
    { turnId: "next" },
    { turnStatus: "start_unknown" as const },
    { sessionId: undefined },
  ]) {
    assert(!approvalAvailable({ ...state, ...patch }, item, true, profile));
  }
  for (const patch of [
    { itemId: undefined },
    { status: "expired" as const },
    { responseState: "unknown" as const },
    { responseState: "sending" as const },
  ]) {
    assert(!approvalAvailable(state, { ...item, ...patch }, true, profile));
  }
});

test("approval actions follow the decoded one-time decision scope", () => {
  const state = apply(running, "a");
  const item = state.approvals[0];
  assert.equal(offersDecision(item, "accept"), false);
  assert.equal(offersDecision({ ...item, canAccept: true }, "accept"), true);
  assert.equal(
    offersDecision({ ...item, onlyDecision: "decline" }, "decline"),
    true,
  );
  assert.equal(
    offersDecision({ ...item, onlyDecision: "decline" }, "cancel"),
    false,
  );
  const withCancel = {
    ...item,
    canAccept: true,
    availableDecisions: ["accept" as const, "cancel" as const],
  };
  assert(offersDecision(withCancel, "accept"));
  assert(offersDecision(withCancel, "cancel"));
  assert(!offersDecision(withCancel, "decline"));
  assert(
    !offersDecision(
      { ...withCancel, availableDecisions: ["cancel"] },
      "accept",
    ),
  );
});

test("a lost response remains uncertain until a matching receipt and never exports an inferred decision", () => {
  let state = apply(running, "a");
  state = conversationReducer(state, {
    type: "approval_response_requested",
    approvalId: "a",
    decision: "cancel",
  });
  const lost = {
    type: "approval_response_transport_failed",
    approvalId: "a",
    message: "approvalResponseUnknown",
  } as const;
  state = conversationReducer(state, lost);
  state = apply(state, "a");
  state = apply(state, "a", "expired", { itemId: "other" });
  state = apply(state, "a", "expired", {}, "file_change");
  state = apply(state, "a", "expired", { threadId: undefined });
  assert.equal(state.approvals[0].responseState, "unknown");
  assert(!historySummary(state).includes("cancel"));
  state = apply(state, "a", "unknown");
  assert.equal(state.approvals[0].status, "unknown");
  assert.equal(state.approvals[0].decision, undefined);
  assert.equal(conversationReducer(state, lost), state);
  assert.equal(conversationReducer(running, lost), running);
});

test("an altered decision set cannot close a card, but a reordered set can", () => {
  const payload = {
    approvalId: "a",
    kind: "command",
    status: "requested",
    canAccept: true,
    occurredAt: now,
    expiresAt: now,
    availableDecisions: ["accept", "decline"],
  };
  const state = apply(running, "a", "requested", { payload });
  const resolve = (availableDecisions: string[]) =>
    apply(state, "a", "responded", {
      payload: {
        ...payload,
        status: "responded",
        decision: "accept",
        availableDecisions,
      },
    });
  assert.equal(resolve(["accept", "cancel"]).approvals[0].status, "requested");
  assert.equal(resolve(["decline", "accept"]).approvals[0].status, "responded");
});

test("accepted commands leave the stack only on receipt and stay out of replay", () => {
  const payload = {
    approvalId: "cmd",
    kind: "command",
    status: "requested",
    canAccept: true,
    occurredAt: now,
    expiresAt: now,
  };
  const request = apply(running, "cmd", "requested", { payload });
  const sending = conversationReducer(request, {
    type: "approval_response_requested",
    approvalId: "cmd",
    decision: "accept",
  });
  const uncertain = conversationReducer(sending, {
    type: "approval_response_transport_failed",
    approvalId: "cmd",
    message: "approvalResponseUnknown",
  });
  const resolve = (state: ConversationUiState) =>
    apply(state, "cmd", "responded", {
      payload: { ...payload, status: "responded", decision: "accept" },
    });
  for (const state of [request, sending, uncertain]) {
    assert.equal(visibleApprovals(state).length, 1);
    const done = resolve(state);
    assert.equal(done.approvals[0].decision, "accept");
    assert.equal(done.turnStatus, "running");
    assert.deepEqual(visibleApprovals(done), []);
    assert.deepEqual(
      visibleApprovals({ ...done, historyReadOnly: true, turnId: "next" }),
      [],
    );
  }
  assert.deepEqual(
    visibleApprovals(resolve(apply(sending, "other"))).map((a) => a.approvalId),
    ["other"],
  );
});

test("a cancellation receipt closes only the approval and never fabricates an interrupted turn", () => {
  const state = conversationReducer(apply(running, "a"), {
    type: "approval_response_requested",
    approvalId: "a",
    decision: "cancel",
  });
  assert.equal(approvalLabel(state.approvals[0]), "approvalSending");
  const resolved = apply(state, "a", "cancelled", {
    payload: {
      approvalId: "a",
      kind: "command",
      status: "cancelled",
      decision: "cancel",
      canAccept: false,
      occurredAt: now,
      expiresAt: now,
    },
  });
  assert.equal(approvalLabel(resolved.approvals[0]), "approvalCancelledDetail");
  assert.equal(resolved.activities[0].detail, "approvalCancelledDetail");
  assert.equal(resolved.turnStatus, "running");
  assert.equal(resolved.turnId, "turn");
  const failed = apply(state, "a", "failed");
  assert.equal(approvalLabel(failed.approvals[0]), "approvalClosedFailed");
  assert.equal(failed.activities[0].detail, "approvalClosedFailed");
});

test("recent outcomes never evict the oldest pending request or hide a fifth active card", () => {
  let state = apply(running, "first");
  for (let i = 0; i < 40; i++) {
    state = apply(apply(state, `a${i}`), `a${i}`, "expired");
  }
  assert.equal(state.approvals.length, 32);
  assert.equal(visibleApprovals(state)[0].approvalId, "first");
  const retained = state.approvals;
  state = apply(state, "a0");
  assert.equal(state.approvals === retained, true);
  for (let i = 0; i < 31; i++) state = apply(state, `b${i}`);
  assert.equal(visibleApprovals(state).length, 32);
  assert(visibleApprovals(state).every((a) => a.status === "requested"));
  assert.equal(visibleApprovals(state).at(-1)?.approvalId, "first");
  state = apply(state, "first", "expired");
  assert.equal(visibleApprovals(state).length, 31);
});

test("Codex relay callbacks require their own recorded live turn", () => {
  const state = apply(
    { ...running, relayApproval: { turnId: "turn", runtime: "codex-relay" } },
    "a",
  );
  const item = state.approvals[0];
  assert(approvalAvailable(state, item, true));
  assert(!approvalAvailable(state, item, false));
  assert(
    !approvalAvailable(
      { ...state, relayApproval: { turnId: "prior", runtime: "codex-relay" } },
      item,
      true,
    ),
  );
  assert(!approvalAvailable({ ...state, historyReadOnly: true }, item, true));
  assert(!approvalAvailable(state, { ...item, kind: "app_access" }, true));
});

test("Claude and Gemini approvals follow the active relay, independent of local Codex", () => {
  for (const [runtime, kind] of [
    ["claude", "claude_tool"],
    ["gemini", "native_tool"],
  ] as const) {
    const state = apply(
      { ...running, relayApproval: { turnId: "turn", runtime } },
      "a",
      "requested",
      {},
      kind,
    );
    const card = state.approvals[0];
    assert(approvalAvailable(state, card, true));
    assert(!approvalAvailable(state, { ...card, kind: "command" }, true));
    assert(
      !approvalAvailable({ ...state, relayApproval: undefined }, card, true),
    );
    assert(!approvalAvailable({ ...state, turnId: "other" }, card, true));
  }
});
