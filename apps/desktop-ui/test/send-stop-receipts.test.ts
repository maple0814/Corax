import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import {
  conversationReducer as reduce,
  initialConversationState,
  type ConversationAction,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";

const binding = { sessionId: "group", threadId: "thread" };
function fact(
  state: ConversationUiState,
  type: CoraxEvent["type"],
  payload: CoraxEvent["payload"],
  turnId = "original",
) {
  const seq = state.lastSequence + 1;
  const event = {
    version: 1,
    ...binding,
    turnId,
    type,
    seq,
    eventId: "event-" + seq,
    occurredAt: new Date().toISOString(),
    payload,
  };
  assert(isCoraxEvent(event), type);
  return reduce(state, { type: "runner_event", event });
}

const sent = reduce(
  { ...initialConversationState, ...binding },
  { type: "send_requested", message: { id: "m", role: "user", text: "first" } },
);
const running = fact(sent, "turn.started", {
  messageId: "m",
  status: "running",
  source: "native",
});
const stopping = fact(running, "turn.interrupt_requested", {});
const receipt = {
  version: 1,
  kind: "result",
  requestId: "send",
  ...binding,
} as const;
const replies: Record<string, ConversationAction> = {
  rejected: {
    type: "command_result",
    commandType: "turn.send",
    result: {
      ...receipt,
      ok: false,
      error: { code: "session_not_found", message: "fixture" },
    },
  },
  uncertain: {
    type: "command_result",
    commandType: "turn.send",
    result: {
      ...receipt,
      ok: false,
      error: { code: "turn_start_uncertain", message: "fixture" },
    },
  },
  disconnected: {
    type: "command_transport_failed",
    commandType: "turn.send",
    message: "sendUnknown",
  },
  mismatched: {
    type: "command_result",
    commandType: "turn.send",
    result: { ...receipt, ok: true, turnId: "other" },
  },
  accepted: {
    type: "command_result",
    commandType: "turn.send",
    result: { ...receipt, ok: true, turnId: "original" },
  },
};

for (const [kind, action] of Object.entries(replies)) {
  test(`a late ${kind} send receipt cannot detach a pending interruption`, () => {
    assert.equal(stopping.confirmedMessageId, "m");
    const next = reduce(stopping, action);
    assert.equal(next.turnId, "original");
    assert.equal(next.turnStatus, "interrupt_requested");
    assert.equal(next.error, undefined);
    assert.equal(next.selectionBlocked, undefined);
    assert.equal(next.historyReadOnly, false);
    assert.equal(next.messages[0]?.id, sent.messages[0]?.id);
    assert.equal(next.messages[0]?.text, sent.messages[0]?.text);
    assert.equal(next.messages[0]?.delivery, undefined);
    assert.equal(next.sessionId, binding.sessionId);
    assert.equal(next.threadId, binding.threadId);
    const foreign = fact(next, "turn.completed", { main: "codex" }, "other");
    assert.equal(foreign.turnStatus, "interrupt_requested");
    assert.equal(foreign.runs.length, 0);
    const settled = fact(foreign, "turn.interrupted", {}, "original");
    assert.equal(settled.turnStatus, "interrupted");
    assert.deepEqual(settled.settledTurnIds, ["original"]);
    const followup = reduce(settled, {
      type: "send_requested",
      message: { id: "m2", role: "user", text: "follow up" },
    });
    assert.equal(followup.confirmedMessageId, undefined);
    const resumed = fact(
      followup,
      "turn.started",
      { messageId: "m2", status: "running", source: "native" },
      "next",
    );
    assert.equal(resumed.sessionId, binding.sessionId);
    assert.equal(resumed.turnId, "next");
    assert.equal(resumed.confirmedMessageId, "m2");
  });
}

test("ordinary rejection before start still blocks a missing group", () => {
  const denied = reduce(sent, replies.rejected);
  assert.equal(denied.selectionBlocked, true);
  assert.equal(denied.messages[0].delivery, "failed");
  assert.equal(denied.turnStatus, "idle");
});
