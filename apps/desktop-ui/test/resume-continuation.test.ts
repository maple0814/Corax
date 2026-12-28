import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import {
  conversationReducer as reduce,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";

const selected = {
  ...initialConversationState,
  sessionId: "group",
  threadId: "logical",
  continuation: "resume",
  nativePersistence: "persistent",
} as const;
const resumed: CoraxEvent = {
  version: 1,
  sessionId: selected.sessionId,
  threadId: selected.threadId,
  type: "session.status",
  seq: 1,
  eventId: "resume",
  occurredAt: "2026-12-25T01:00:00.000Z",
  payload: { status: "idle", reason: "native_resumed", generation: 1 },
};
function project(state: ConversationUiState, event: CoraxEvent, live = true) {
  assert(isCoraxEvent(event));
  return reduce(state, { type: "runner_event", event, live });
}

test("a live native resume survives start, interruption and late send replies", () => {
  const pending = reduce(selected, {
    type: "send_requested",
    message: { role: "user", id: "m", text: "continue" },
  });
  const bound = project(pending, resumed);
  assert.equal(bound.continuation, "live");
  assert.equal(bound.turnStatus, "starting");
  const turn = { ...resumed, turnId: "turn" };
  const running = project(bound, {
    ...turn,
    seq: 2,
    eventId: "start",
    type: "turn.started",
    payload: { status: "running", messageId: "m", source: "native" },
  });
  assert.equal(running.confirmedMessageId, "m");
  const stopping = project(running, {
    ...turn,
    seq: 3,
    eventId: "stop",
    type: "turn.interrupt_requested",
    payload: {},
  });
  const done = project(stopping, {
    ...turn,
    seq: 4,
    eventId: "done",
    type: "turn.interrupted",
    payload: {},
  });
  for (const state of [running, stopping, done]) {
    assert.equal(state.continuation, "live");
    assert.equal(state.nativePersistence, "persistent");
    assert.equal(
      reduce(state, {
        type: "command_result",
        commandType: "turn.send",
        result: {
          version: 1,
          kind: "result",
          requestId: "late",
          ok: true,
          sessionId: "group",
          threadId: "logical",
          turnId: "wrong",
        },
      }),
      state,
    );
    assert.equal(
      reduce(state, {
        type: "command_transport_failed",
        commandType: "turn.send",
        message: "sendUnknown",
      }),
      state,
    );
  }
});

test("replay, stale receipts, other groups and restricted selections cannot activate a thread", () => {
  const replay = project(selected, resumed, false);
  assert.equal(replay.continuation, "resume");
  assert.equal(project(replay, resumed).continuation, "resume");
  for (const event of [
    { ...resumed, sessionId: "other" },
    { ...resumed, threadId: "other" },
    { ...resumed, payload: { status: "idle" } },
  ])
    assert.equal(project(selected, event).continuation, "resume");
  for (const restricted of [
    { historyReadOnly: true },
    { selectionBlocked: true },
  ])
    assert.equal(
      project({ ...selected, ...restricted }, resumed).continuation,
      "resume",
    );
});

test("gap repair can settle a native binding but a lost send still needs confirmation", () => {
  const pending = reduce(selected, {
    type: "send_requested",
    message: { role: "user", id: "m", text: "continue" },
  });
  const uncertain = reduce(pending, {
    type: "command_transport_failed",
    commandType: "turn.send",
    message: "sendUnknown",
  });
  const repaired = reduce(uncertain, {
    type: "runner_event",
    event: resumed,
    live: true,
    direct: false,
  });
  assert.equal(repaired.turnStatus, "start_unknown");
  assert.equal(repaired.messages[0].delivery, "unknown");
  assert.equal(repaired.error, "sendUnknown");
  assert.equal(repaired.continuation, "live");
  assert.equal(repaired.monitorNotice, undefined);
  assert.equal(repaired.lastSequence, resumed.seq);
});

test("a confirmed resume cannot stand in for a rejected turn", () => {
  const bound = project(
    reduce(selected, {
      type: "send_requested",
      message: { role: "user", id: "m", text: "continue" },
    }),
    resumed,
  );
  const rejected = reduce(bound, {
    type: "command_result",
    commandType: "turn.send",
    result: {
      version: 1,
      kind: "result",
      requestId: "denied",
      ok: false,
      sessionId: selected.sessionId,
      error: { code: "turn_rejected", message: "refused" },
    },
  });
  assert.equal(rejected.continuation, "live");
  assert.equal(rejected.messages[0].delivery, "failed");
  assert.equal(rejected.turnStatus, "idle");
  assert.equal(rejected.runs.length, 0);
});
